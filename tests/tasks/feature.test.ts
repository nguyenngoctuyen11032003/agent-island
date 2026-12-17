import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_TASKS_SETTINGS, TASK_CHANNELS, type TaskItem, type TasksSettings } from "../../src/core/m8-types";
import { configureTasks, parseLink, registerTasks } from "../../src/main/features/task";
import type { FeatureContext } from "../../src/main/ipc-registry";
import type { Settings } from "../../src/main/settings";
import type { TaskService } from "../../src/main/tasks/service";

let dir = "";
let svc: TaskService | null = null;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-tfeat-")); });
afterEach(() => { svc?.dispose(); svc = null; rmSync(dir, { recursive: true, force: true }); });

type Fn = (e: unknown, ...a: unknown[]) => unknown;
function setup(over: Partial<TasksSettings> = {}) {
  let cfg: TasksSettings = { ...DEFAULT_TASKS_SETTINGS, ...over };
  const handlers = new Map<string, Fn>();
  const events: Array<[string, unknown]> = [];
  let onSettings: ((n: Settings, p: Settings) => void) | null = null;
  const settings = () => ({ features: { tasks: cfg } }) as unknown as Settings;
  const ctx = {
    id: "task", settings, host: {} as never,
    handle: (c: string, fn: Fn) => { if (handlers.has(c)) throw new Error("trùng " + c); handlers.set(c, fn); },
    send: () => {}, broadcast: (c: string, d?: unknown) => events.push([c, d]), log: () => {},
    onSettings: (cb: (n: Settings, p: Settings) => void) => { onSettings = cb; return () => {}; },
  } as unknown as FeatureContext;
  svc = registerTasks(ctx, { path: join(dir, "tasks.json"), now: () => new Date(2026, 11, 17, 10).getTime() });
  const call = (ch: string, ...a: unknown[]) => handlers.get(`task:${ch}`)!({}, ...a);
  return { call, handlers, events, setCfg: (c: Partial<TasksSettings>) => { const prev = settings(); cfg = { ...cfg, ...c }; onSettings?.(settings(), prev); }, cfg: () => cfg };
}

describe("task:* IPC", () => {
  it("đăng ký đủ mọi kênh trong TASK_CHANNELS, không kênh thừa", () => {
    const { handlers } = setup();
    expect([...handlers.keys()].sort()).toEqual(TASK_CHANNELS.map((c) => `task:${c}`).sort());
  });

  it("add (chuỗi = thêm nhanh / object), list đã sắp, toggle, edit, link, remove; phát task:changed", async () => {
    const { call, events } = setup();
    const a = call("add", "gửi báo cáo 17h") as { ok: true; task: TaskItem };
    expect(a).toMatchObject({ ok: true, task: { title: "gửi báo cáo", due: new Date(2026, 11, 17, 17).getTime() } });
    const b = call("add", { title: "mua sữa ngày mai" }) as { ok: true; task: TaskItem };
    expect(b.task.title).toBe("mua sữa ngày mai");
    const c = call("add", { title: "mua sữa ngày mai", quick: true }) as { ok: true; task: TaskItem };
    expect(c.task).toMatchObject({ title: "mua sữa", due: new Date(2026, 11, 18).getTime() });
    expect((call("list") as TaskItem[]).map((t) => t.title)).toEqual(["gửi báo cáo", "mua sữa", "mua sữa ngày mai"]);
    expect(call("toggle", a.task.id)).toMatchObject({ ok: true, task: { done: true } });
    expect(call("toggle", a.task.id, false)).toMatchObject({ ok: true, task: { done: false } });
    expect(call("edit", a.task.id, { title: "Gửi", due: null })).toMatchObject({ ok: true, task: { title: "Gửi" } });
    expect(call("link", a.task.id, { kind: "event", id: "EV1" })).toMatchObject({ ok: true, task: { calendarEventId: "EV1" } });
    expect(call("link", a.task.id, null)).toMatchObject({ ok: true });
    expect(call("remove", a.task.id)).toEqual({ ok: true });
    expect(await call("list")).toHaveLength(2);
    expect(events.length).toBeGreaterThan(5);
    expect(events.every(([ch, d]) => ch === "task:changed" && typeof (d as { count: number }).count === "number")).toBe(true);
  });

  it("kiểm chặt tham số unknown", () => {
    const { call } = setup();
    const bad = { ok: false, error: "invalid" };
    for (const x of [undefined, null, 5, [], {}, { title: 5 }, { title: "x".repeat(1001) }, { title: "x", due: "mai" }, { title: "x", due: Number.NaN }, { title: "x", quick: "yes" }, "x".repeat(1001)]) expect(call("add", x)).toEqual(bad);
    expect(call("add", "   ")).toEqual(bad);
    const t = (call("add", { title: "ok" }) as { task: TaskItem }).task;
    for (const id of [undefined, null, 5, "", "x".repeat(301), {}, []]) {
      expect(call("toggle", id)).toEqual(bad);
      expect(call("edit", id, { title: "x" })).toEqual(bad);
      expect(call("link", id, null)).toEqual(bad);
      expect(call("remove", id)).toEqual({ ok: false });
    }
    expect(call("toggle", t.id, "true")).toEqual(bad);
    expect(call("edit", t.id, undefined)).toEqual(bad);
    expect(call("edit", t.id, {})).toEqual(bad);
    expect(call("edit", t.id, { title: 5 })).toEqual(bad);
    expect(call("edit", t.id, { due: "x" })).toEqual(bad);
    expect(call("link", t.id, undefined)).toEqual(bad);
    expect(call("link", t.id, { kind: "evil", id: "x" })).toEqual(bad);
    expect(call("link", t.id, { kind: "event", id: "" })).toEqual(bad);
    expect(call("link", t.id, { kind: "event", id: "x".repeat(701) })).toEqual(bad);
    expect(call("link", t.id, { kind: "event", id: "focus:1" })).toEqual(bad);
    expect(call("toggle", "khong-co")).toEqual({ ok: false, error: "not-found" });
  });

  it("parseLink", () => {
    expect(parseLink(null)).toBeNull();
    expect(parseLink({ kind: "focus", id: "s" })).toEqual({ kind: "focus", id: "s" });
    expect(parseLink({ kind: "focus", id: "s", extra: 1 })).toEqual({ kind: "focus", id: "s" });
    expect(parseLink("x")).toBeUndefined();
    expect(parseLink(undefined)).toBeUndefined();
  });

  it("tính năng tắt → không thêm được, vẫn xem được", () => {
    const h = setup();
    h.call("add", "a");
    h.setCfg({ enabled: false });
    expect(h.call("add", "b")).toEqual({ ok: false, error: "disabled" });
    expect(h.call("list")).toHaveLength(1);
  });

  it("sources: mặc định cả hai tắt; sync không nguồn lạ; bật nguồn mà chưa cấu hình token → cần đăng nhập, KHÔNG gọi mạng", async () => {
    let fetched = 0;
    configureTasks({ getTokenFor: async () => null, fetch: async () => { fetched++; throw new Error("không được gọi"); } });
    const h = setup();
    expect((h.call("sources") as Array<{ source: string; state: string }>).map((s) => [s.source, s.state])).toEqual([["google", "off"], ["microsoft", "off"]]);
    expect(await h.call("sync", "hacker")).toHaveLength(2);
    h.setCfg({ google: true });
    await new Promise((r) => setTimeout(r, 10));
    const st = (await h.call("sync", "google")) as Array<{ source: string; state: string; enabled: boolean }>;
    expect(st.find((s) => s.source === "google")).toMatchObject({ enabled: true, state: "needs-login" });
    expect(fetched).toBe(0);
    expect(h.events.some(([, d]) => (d as { reason?: string }).reason === "settings")).toBe(true);
  });

  it("getTokenFor do người tích hợp cấp được dùng cho đúng nguồn; token không xuất hiện trong kết quả IPC", async () => {
    const seen: string[] = [];
    const reqs: Array<{ url: string; auth: string }> = [];
    configureTasks({
      getTokenFor: async (s) => { seen.push(s); return s === "google" ? "SECRET-TOKEN-123" : null; },
      fetch: async (url, init) => { reqs.push({ url, auth: init.headers.Authorization ?? "" }); return { status: 200, headers: { get: () => null }, text: async () => (url.includes("/users/@me/lists") ? JSON.stringify({ items: [{ id: "L", title: "x" }] }) : JSON.stringify({ items: [{ id: "t1", title: "Việc từ Google", status: "needsAction", updated: "2026-12-10T00:00:00.000Z" }] })) }; },
    });
    const h = setup({ google: true });
    const st = await h.call("sync");
    expect(seen.every((s) => s === "google")).toBe(true);
    expect(reqs[0]!.url.startsWith("https://tasks.googleapis.com/tasks/v1/")).toBe(true);
    expect(reqs[0]!.auth).toBe("Bearer SECRET-TOKEN-123");
    expect(JSON.stringify(st) + JSON.stringify(h.call("list")) + JSON.stringify(h.events)).not.toContain("SECRET-TOKEN-123");
    expect(h.call("list")).toMatchObject([{ title: "Việc từ Google", source: "google" }]);
    configureTasks({ getTokenFor: async () => null });
  });
});
