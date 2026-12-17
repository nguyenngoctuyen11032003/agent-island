import { afterEach, describe, expect, it } from "vitest";
import type { TaskItem } from "../../src/core/m8-types";
import { createMicrosoftTodoSource } from "../../src/main/tasks/microsoft";
import type { SourceOptions } from "../../src/main/tasks/types";
import { startFake, type FakeServer } from "./fake-server";

let srv: FakeServer | null = null;
let other: FakeServer | null = null;
afterEach(async () => { await srv?.close(); await other?.close(); srv = other = null; });

const at = (y: number, mo: number, d: number) => new Date(y, mo - 1, d).getTime();
const opts = (base: string, over: Partial<SourceOptions> = {}): SourceOptions & { sleeps: number[] } => {
  const sleeps: number[] = [];
  return { fetch: (u, i) => fetch(u, i), getToken: async () => "MS", baseUrl: base, sleep: async (ms) => { sleeps.push(ms); }, now: () => 1_800_000_000_000, sleeps, ...over };
};
// Phản hồi theo tài liệu Microsoft Graph v1.0 (todoTaskList / todoTask).
const LISTS = { "@odata.context": "https://graph.microsoft.com/v1.0/$metadata#users('x')/todo/lists", value: [{ id: "AQMkAD=L1", displayName: "Tasks", wellknownListName: "defaultList" }, { id: "L2", displayName: "Work" }] };
const MT = (id: string, o: Record<string, unknown> = {}) => ({ id, title: `todo ${id}`, status: "notStarted", importance: "normal", createdDateTime: "2026-12-01T00:00:00Z", lastModifiedDateTime: "2026-12-10T08:00:00.1234567Z", ...o });

describe("MicrosoftTodoSource.pull", () => {
  it("liệt kê danh sách + việc (theo @odata.nextLink cùng origin), ánh xạ hạn/xong/mốc, id có ký tự '=' được mã hóa", async () => {
    let base = "";
    srv = await startFake((r) => {
      if (r.path === "/me/todo/lists") return { json: LISTS };
      if (r.path === "/me/todo/lists/AQMkAD=L1/tasks") {
        return r.query.get("page") === "2"
          ? { json: { value: [MT("c", { status: "completed" })] } }
          : { json: { value: [MT("a", { dueDateTime: { dateTime: "2026-12-18T00:00:00.0000000", timeZone: "UTC" } }), { nope: 1 }], "@odata.nextLink": `${base}/me/todo/lists/AQMkAD%3DL1/tasks?page=2` } };
      }
      if (r.path === "/me/todo/lists/L2/tasks") return { json: { value: [MT("z")] } };
      return { status: 404, json: {} };
    });
    base = srv.url;
    const r = await createMicrosoftTodoSource(opts(srv.url)).pull();
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.complete).toBe(true);
    const by = Object.fromEntries(r.tasks.map((t) => [t.remoteId, t])) as Record<string, TaskItem>;
    expect(Object.keys(by).sort()).toEqual(["AQMkAD=L1|a", "AQMkAD=L1|c", "L2|z"]);
    expect(by["AQMkAD=L1|a"]).toMatchObject({ id: "microsoft:AQMkAD=L1|a", source: "microsoft", title: "todo a", done: false, due: at(2026, 12, 18), createdAt: Date.parse("2026-12-01T00:00:00Z") });
    expect(by["AQMkAD=L1|c"]!.done).toBe(true);
    for (const q of srv.requests) expect(q.headers.authorization).toBe("Bearer MS");
  });
  it("nextLink sang origin khác bị từ chối: KHÔNG gửi token tới host lạ", async () => {
    other = await startFake(() => ({ json: { value: [] } }));
    srv = await startFake((r) => (r.path === "/me/todo/lists" ? { json: { ...LISTS, "@odata.nextLink": `${other!.url}/steal` } } : { json: { value: [] } }));
    expect(await createMicrosoftTodoSource(opts(srv.url)).pull()).toEqual({ kind: "error", detail: "foreign-link" });
    expect(other.requests).toHaveLength(0);
  });
  it("không token → needs-login, không mạng", async () => {
    srv = await startFake(() => ({ json: LISTS }));
    expect(await createMicrosoftTodoSource(opts(srv.url, { getToken: async () => null })).pull()).toEqual({ kind: "needs-login" });
    expect(srv.requests).toHaveLength(0);
  });
  it("401 → thử lại một lần → needs-login; 403 → forbidden", async () => {
    srv = await startFake(() => ({ status: 401, json: { error: { code: "InvalidAuthenticationToken" } } }));
    expect(await createMicrosoftTodoSource(opts(srv.url)).pull()).toEqual({ kind: "needs-login" });
    expect(srv.requests).toHaveLength(2);
    srv.setHandler(() => ({ status: 403, json: { error: { code: "ErrorAccessDenied" } } }));
    expect(await createMicrosoftTodoSource(opts(srv.url)).pull()).toEqual({ kind: "forbidden" });
  });
  it("429 Retry-After → chờ rồi thành công; 504 → lùi rồi error", async () => {
    srv = await startFake((_r, n) => (n === 1 ? { status: 429, headers: { "Retry-After": "7" }, json: {} } : { json: { value: [] } }));
    const o = opts(srv.url);
    expect((await createMicrosoftTodoSource(o).pull()).kind).toBe("ok");
    expect(o.sleeps).toEqual([7000]);
    srv.setHandler(() => ({ status: 504, json: {} }));
    const o2 = opts(srv.url);
    expect(await createMicrosoftTodoSource(o2).pull()).toEqual({ kind: "error", detail: "http-504", status: 504 });
    expect(o2.sleeps).toEqual([500, 1000]);
  });
});

describe("MicrosoftTodoSource.push", () => {
  const task = (o: Partial<TaskItem> = {}): TaskItem => ({ id: "microsoft:L1|a", source: "microsoft", remoteId: "L1|a", title: "Việc", done: true, createdAt: 1, updatedAt: 2, due: at(2026, 12, 18), ...o });
  it("PATCH /me/todo/lists/{l}/tasks/{t} với status completed + hạn; trả lastModifiedDateTime", async () => {
    srv = await startFake(() => ({ json: MT("a", { status: "completed", lastModifiedDateTime: "2026-12-17T01:02:03Z" }) }));
    const r = await createMicrosoftTodoSource(opts(srv.url)).push(task());
    expect(r).toEqual({ kind: "ok", updatedAt: Date.parse("2026-12-17T01:02:03Z") });
    const q = srv.requests[0]!;
    expect(q.method).toBe("PATCH");
    expect(q.path).toBe("/me/todo/lists/L1/tasks/a");
    expect(JSON.parse(q.body)).toEqual({ title: "Việc", status: "completed", dueDateTime: { dateTime: "2026-12-18T00:00:00.0000000", timeZone: "UTC" } });
  });
  it("mở lại + bỏ hạn; 404 → gone; 403 → forbidden", async () => {
    srv = await startFake(() => ({ json: MT("a") }));
    await createMicrosoftTodoSource(opts(srv.url)).push(task({ done: false, due: undefined }));
    expect(JSON.parse(srv.requests[0]!.body)).toEqual({ title: "Việc", status: "notStarted", dueDateTime: null });
    srv.setHandler(() => ({ status: 404, json: {} }));
    expect(await createMicrosoftTodoSource(opts(srv.url)).push(task())).toEqual({ kind: "gone" });
    srv.setHandler(() => ({ status: 403, json: {} }));
    expect(await createMicrosoftTodoSource(opts(srv.url)).push(task())).toEqual({ kind: "forbidden" });
  });
});
