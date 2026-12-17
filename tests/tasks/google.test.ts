import { afterEach, describe, expect, it } from "vitest";
import type { TaskItem } from "../../src/core/m8-types";
import { createGoogleTasksSource, MAX_PAGES_PER_LIST } from "../../src/main/tasks/google";
import { backoffMs, parseRetryAfter } from "../../src/main/tasks/http";
import type { SourceOptions } from "../../src/main/tasks/types";
import { startFake, type FakeServer, type Recorded } from "./fake-server";

let srv: FakeServer | null = null;
afterEach(async () => { await srv?.close(); srv = null; });

const at = (y: number, mo: number, d: number) => new Date(y, mo - 1, d).getTime();
const opts = (base: string, over: Partial<SourceOptions> = {}): SourceOptions & { sleeps: number[]; tokens: number } => {
  const sleeps: number[] = [];
  const o = { fetch: (u: string, i: Parameters<SourceOptions["fetch"]>[1]) => fetch(u, i), getToken: async () => { o.tokens++; return "TOK"; }, baseUrl: base, sleep: async (ms: number) => { sleeps.push(ms); }, now: () => 1_800_000_000_000, sleeps, tokens: 0, ...over };
  return o;
};

// Phản hồi theo tài liệu Google Tasks API v1 (tasklists.list / tasks.list).
const LISTS = { kind: "tasks#taskLists", items: [{ kind: "tasks#taskList", id: "L1", title: "Việc nhà", updated: "2026-12-01T00:00:00.000Z" }, { id: "L2", title: "Công ty" }] };
const T = (id: string, o: Record<string, unknown> = {}) => ({ kind: "tasks#task", id, title: `việc ${id}`, status: "needsAction", updated: "2026-12-10T08:00:00.000Z", ...o });
const route = (p: Record<string, (r: Recorded) => unknown>) => (r: Recorded) => { const f = p[r.path]; return f ? { json: f(r) } : { status: 404, json: { error: { code: 404 } } }; };

describe("GoogleTasksSource.pull", () => {
  it("liệt kê danh sách + việc (có việc đã xong), ánh xạ hạn/trạng thái/cập nhật, bỏ việc đã xóa, gắn Bearer", async () => {
    srv = await startFake(route({
      "/users/@me/lists": () => LISTS,
      "/lists/L1/tasks": (r) => (r.query.get("pageToken") === "P2"
        ? { items: [T("c", { status: "completed", completed: "2026-12-11T00:00:00.000Z" })] }
        : { items: [T("a", { due: "2026-12-18T00:00:00.000Z" }), T("b", { deleted: true }), { kind: "x" }], nextPageToken: "P2" }),
      "/lists/L2/tasks": () => ({ items: [T("z", { title: "" })] }),
    }));
    const o = opts(srv.url);
    const r = await createGoogleTasksSource(o).pull();
    expect(r.kind).toBe("ok");
    if (r.kind !== "ok") return;
    expect(r.complete).toBe(true);
    const by = Object.fromEntries(r.tasks.map((t) => [t.remoteId, t])) as Record<string, TaskItem>;
    expect(Object.keys(by).sort()).toEqual(["L1|a", "L1|c", "L2|z"]);
    expect(by["L1|a"]).toMatchObject({ id: "google:L1|a", source: "google", title: "việc a", done: false, due: at(2026, 12, 18), updatedAt: Date.parse("2026-12-10T08:00:00.000Z") });
    expect(by["L1|c"]!.done).toBe(true);
    expect(by["L2|z"]!.title).toBe("");
    for (const q of srv.requests) { expect(q.headers.authorization).toBe("Bearer TOK"); expect(q.method).toBe("GET"); }
    const tasksReq = srv.requests.find((q) => q.path === "/lists/L1/tasks")!;
    expect(tasksReq.query.get("showCompleted")).toBe("true");
    expect(tasksReq.query.get("showDeleted")).toBe("false");
  });

  it("không có token → needs-login và KHÔNG gọi mạng; getToken ném lỗi cũng vậy", async () => {
    srv = await startFake(() => ({ json: LISTS }));
    expect(await createGoogleTasksSource(opts(srv.url, { getToken: async () => null })).pull()).toEqual({ kind: "needs-login" });
    expect(await createGoogleTasksSource(opts(srv.url, { getToken: async () => "" })).pull()).toEqual({ kind: "needs-login" });
    expect(await createGoogleTasksSource(opts(srv.url, { getToken: async () => { throw new Error("boom"); } })).pull()).toEqual({ kind: "needs-login" });
    expect(srv.requests).toHaveLength(0);
  });

  it("401: hỏi lại token đúng một lần; token mới thì thành công", async () => {
    srv = await startFake((r) => (r.headers.authorization === "Bearer NEW" ? { json: { items: [] } } : { status: 401, json: { error: { status: "UNAUTHENTICATED" } } }));
    let n = 0;
    const o = opts(srv.url, { getToken: async () => (++n === 1 ? "OLD" : "NEW") });
    const r = await createGoogleTasksSource(o).pull();
    expect(r).toEqual({ kind: "ok", tasks: [], complete: true });
    expect(srv.requests.map((q) => q.headers.authorization)).toEqual(["Bearer OLD", "Bearer NEW"]);
  });
  it("401 hai lần → needs-login, đúng 2 request", async () => {
    srv = await startFake(() => ({ status: 401, json: {} }));
    expect(await createGoogleTasksSource(opts(srv.url)).pull()).toEqual({ kind: "needs-login" });
    expect(srv.requests).toHaveLength(2);
  });

  it("403 thiếu scope → forbidden, không thử lại", async () => {
    srv = await startFake(() => ({ status: 403, json: { error: { code: 403, errors: [{ reason: "insufficientPermissions" }] } } }));
    const o = opts(srv.url);
    expect(await createGoogleTasksSource(o).pull()).toEqual({ kind: "forbidden" });
    expect(srv.requests).toHaveLength(1);
    expect(o.sleeps).toEqual([]);
  });
  it("403 rateLimitExceeded coi như hạn mức: chờ rồi thử lại", async () => {
    srv = await startFake((_r, n) => (n === 1 ? { status: 403, headers: { "Retry-After": "2" }, json: { error: { errors: [{ reason: "rateLimitExceeded" }] } } } : { json: { items: [] } }));
    const o = opts(srv.url);
    expect((await createGoogleTasksSource(o).pull()).kind).toBe("ok");
    expect(o.sleeps).toEqual([2000]);
  });

  it("429 + Retry-After ngắn: chờ đúng số giây rồi thành công", async () => {
    srv = await startFake((_r, n) => (n === 1 ? { status: 429, headers: { "Retry-After": "3" }, json: {} } : { json: { items: [] } }));
    const o = opts(srv.url);
    expect((await createGoogleTasksSource(o).pull()).kind).toBe("ok");
    expect(o.sleeps).toEqual([3000]);
  });
  it("429 + Retry-After dài (120 s) → rate-limited ngay, không ngủ", async () => {
    srv = await startFake(() => ({ status: 429, headers: { "Retry-After": "120" }, json: {} }));
    const o = opts(srv.url);
    expect(await createGoogleTasksSource(o).pull()).toEqual({ kind: "rate-limited", retryAfterMs: 120_000 });
    expect(o.sleeps).toEqual([]);
    expect(srv.requests).toHaveLength(1);
  });
  it("429 liên tục không Retry-After: lùi mũ có giới hạn (2 lần) rồi rate-limited mặc định 60 s", async () => {
    srv = await startFake(() => ({ status: 429, json: {} }));
    const o = opts(srv.url);
    expect(await createGoogleTasksSource(o).pull()).toEqual({ kind: "rate-limited", retryAfterMs: 60_000 });
    expect(o.sleeps).toEqual([500, 1000]);
    expect(srv.requests).toHaveLength(3);
  });
  it("5xx: thử lại với lùi mũ rồi thành công; liên tục thì error http-500", async () => {
    srv = await startFake((_r, n) => (n <= 2 ? { status: 503, json: {} } : { json: { items: [] } }));
    const o = opts(srv.url);
    expect((await createGoogleTasksSource(o).pull()).kind).toBe("ok");
    expect(o.sleeps).toEqual([500, 1000]);
    srv.setHandler(() => ({ status: 500, json: {} }));
    const o2 = opts(srv.url);
    expect(await createGoogleTasksSource(o2).pull()).toEqual({ kind: "error", detail: "http-500", status: 500 });
    expect(o2.sleeps).toEqual([500, 1000]);
  });
  it("lỗi mạng (đóng kết nối) → error network sau khi thử lại", async () => {
    srv = await startFake(() => ({ destroy: true }));
    const o = opts(srv.url, { maxRetries: 1 });
    expect(await createGoogleTasksSource(o).pull()).toEqual({ kind: "error", detail: "network" });
    expect(srv.requests).toHaveLength(2);
    expect(o.sleeps).toEqual([500]);
  });
  it("4xx khác (400) → error, không thử lại; JSON hỏng → invalid-response", async () => {
    srv = await startFake(() => ({ status: 400, json: {} }));
    expect(await createGoogleTasksSource(opts(srv.url)).pull()).toEqual({ kind: "error", detail: "http-400", status: 400 });
    expect(srv.requests).toHaveLength(1);
    srv.setHandler(() => ({ text: "<html>" }));
    expect(await createGoogleTasksSource(opts(srv.url)).pull()).toEqual({ kind: "error", detail: "invalid-response" });
  });
  it("thân phản hồi quá lớn bị từ chối", async () => {
    srv = await startFake(() => ({ text: JSON.stringify({ items: [], pad: "x".repeat(2 * 1024 * 1024 + 10) }) }));
    expect(await createGoogleTasksSource(opts(srv.url)).pull()).toEqual({ kind: "error", detail: "too-large" });
  });
  it("trần số trang mỗi danh sách → complete=false (không mất dữ liệu đã đọc)", async () => {
    srv = await startFake(route({ "/users/@me/lists": () => ({ items: [{ id: "L1", title: "x" }] }), "/lists/L1/tasks": (r) => ({ items: [T("p" + (r.query.get("pageToken") ?? "0"))], nextPageToken: String(Number(r.query.get("pageToken") ?? "0") + 1) }) }));
    const r = await createGoogleTasksSource(opts(srv.url)).pull();
    expect(r.kind).toBe("ok");
    if (r.kind === "ok") { expect(r.complete).toBe(false); expect(r.tasks).toHaveLength(MAX_PAGES_PER_LIST); }
  });
  it("danh sách bị xóa giữa chừng (404) → bỏ qua, complete=false", async () => {
    srv = await startFake(route({ "/users/@me/lists": () => LISTS, "/lists/L1/tasks": () => ({ items: [T("a")] }) }));
    const r = await createGoogleTasksSource(opts(srv.url)).pull();
    expect(r).toMatchObject({ kind: "ok", complete: false });
  });
  it("lỗi giữa chừng (403 ở danh sách thứ hai) → trả lỗi, không trả dữ liệu dở dang", async () => {
    srv = await startFake((r) => (r.path === "/users/@me/lists" ? { json: LISTS } : r.path === "/lists/L1/tasks" ? { json: { items: [T("a")] } } : { status: 403, json: {} }));
    expect(await createGoogleTasksSource(opts(srv.url)).pull()).toEqual({ kind: "forbidden" });
  });
});

describe("GoogleTasksSource.push", () => {
  const task = (o: Partial<TaskItem> = {}): TaskItem => ({ id: "google:L1|a", source: "google", remoteId: "L1|a", title: "Tiêu đề", done: true, createdAt: 1, updatedAt: 2, due: at(2026, 12, 18), ...o });
  it("PATCH đúng đường dẫn, thân (completed + hạn dạng ngày), trả mốc updated của nguồn", async () => {
    srv = await startFake(() => ({ json: T("a", { status: "completed", updated: "2026-12-17T01:02:03.000Z" }) }));
    const r = await createGoogleTasksSource(opts(srv.url)).push(task());
    expect(r).toEqual({ kind: "ok", updatedAt: Date.parse("2026-12-17T01:02:03.000Z") });
    const q = srv.requests[0]!;
    expect(q.method).toBe("PATCH");
    expect(q.path).toBe("/lists/L1/tasks/a");
    expect(q.headers["content-type"]).toBe("application/json");
    expect(JSON.parse(q.body)).toEqual({ title: "Tiêu đề", status: "completed", due: "2026-12-18T00:00:00.000Z" });
  });
  it("mở lại việc: status needsAction + completed null; xóa hạn: due null", async () => {
    srv = await startFake(() => ({ json: T("a") }));
    await createGoogleTasksSource(opts(srv.url)).push(task({ done: false, due: undefined }));
    expect(JSON.parse(srv.requests[0]!.body)).toEqual({ title: "Tiêu đề", status: "needsAction", completed: null, due: null });
  });
  it("404 → gone; 403 → forbidden; id sai → error; không token → needs-login (không gọi mạng)", async () => {
    srv = await startFake(() => ({ status: 404, json: {} }));
    expect(await createGoogleTasksSource(opts(srv.url)).push(task())).toEqual({ kind: "gone" });
    srv.setHandler(() => ({ status: 403, json: {} }));
    expect(await createGoogleTasksSource(opts(srv.url)).push(task())).toEqual({ kind: "forbidden" });
    expect(await createGoogleTasksSource(opts(srv.url)).push(task({ remoteId: "khongco" }))).toEqual({ kind: "error", detail: "bad-remote-id" });
    const n = srv.requests.length;
    expect(await createGoogleTasksSource(opts(srv.url, { getToken: async () => null })).push(task())).toEqual({ kind: "needs-login" });
    expect(srv.requests).toHaveLength(n);
  });
  it("id có ký tự đặc biệt được mã hóa trong URL", async () => {
    srv = await startFake(() => ({ json: T("x") }));
    await createGoogleTasksSource(opts(srv.url)).push(task({ remoteId: "L 1/x|a?b#c" }));
    expect(srv.requests[0]!.url).toBe("/lists/L%201%2Fx/tasks/a%3Fb%23c");
  });
});

describe("tiện ích http", () => {
  it("parseRetryAfter: giây, ngày HTTP, rác, số âm", () => {
    expect(parseRetryAfter("5", 0)).toBe(5000);
    expect(parseRetryAfter(new Date(10_000).toUTCString(), 4000)).toBe(6000);
    expect(parseRetryAfter("-5", 0)).toBeUndefined();
    expect(parseRetryAfter("abc", 0)).toBeUndefined();
    expect(parseRetryAfter(null, 0)).toBeUndefined();
  });
  it("backoff mũ có trần", () => {
    expect([1, 2, 3, 4, 5, 6, 9].map(backoffMs)).toEqual([500, 1000, 2000, 4000, 8000, 8000, 8000]);
  });
});
