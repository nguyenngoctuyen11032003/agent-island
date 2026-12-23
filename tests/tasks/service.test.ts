import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_TASKS_SETTINGS, type TaskItem, type TasksSettings } from "../../src/core/m8-types";
import { createTaskService, MIN_SYNC_INTERVAL_MS, type Scheduler, type TaskService } from "../../src/main/tasks/service";
import type { PullResult, PushResult, RemoteTaskSource } from "../../src/main/tasks/types";
import { startFake, type FakeServer } from "./fake-server";

let dir = "";
let path = "";
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-tsvc-")); path = join(dir, "tasks.json"); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const NOW = new Date(2026, 11, 17, 10, 0).getTime();
const G = (rid: string, o: Partial<TaskItem> = {}): TaskItem => ({ id: `google:${rid}`, source: "google", remoteId: rid, title: rid, done: false, createdAt: 100, updatedAt: 100, ...o });

class FakeSched implements Scheduler {
  timers = new Map<number, { fn: () => void; ms: number }>();
  sets: number[] = [];
  private n = 0;
  set(fn: () => void, ms: number): number { const id = ++this.n; this.timers.set(id, { fn, ms }); this.sets.push(ms); return id; }
  clear(h: unknown): void { this.timers.delete(h as number); }
  get active(): number { return this.timers.size; }
  fireAll(): void { for (const [id, t] of [...this.timers]) { this.timers.delete(id); t.fn(); } }
}

interface Harness { svc: TaskService; cfg: TasksSettings; sched: FakeSched; google: FakeRemote; ms: FakeRemote; changes: Array<{ reason: string; count: number }>; clock: { now: number } }
class FakeRemote implements RemoteTaskSource {
  pulls = 0; pushes: TaskItem[] = []; running = 0; maxRunning = 0;
  pullResult: PullResult = { kind: "ok", tasks: [], complete: true };
  pushResult: PushResult = { kind: "ok" };
  gate: Promise<void> | null = null;
  constructor(public id: "google" | "microsoft") {}
  async pull(): Promise<PullResult> {
    this.pulls++; this.running++; this.maxRunning = Math.max(this.maxRunning, this.running);
    try { if (this.gate) await this.gate; return this.pullResult; } finally { this.running--; }
  }
  /** Giống nguồn thật: sau khi đẩy thành công, lần kéo sau phản ánh thay đổi (kèm mốc `updated` do nguồn đặt). */
  async push(t: TaskItem): Promise<PushResult> {
    this.pushes.push(t);
    const r = this.pushResult;
    if (r.kind === "ok" && this.pullResult.kind === "ok") this.pullResult = { ...this.pullResult, tasks: this.pullResult.tasks.map((x) => (x.remoteId === t.remoteId ? { ...t, updatedAt: r.updatedAt ?? t.updatedAt } : x)) };
    return r;
  }
}
function make(over: Partial<TasksSettings> = {}, svcOver: Partial<Parameters<typeof createTaskService>[0]> = {}): Harness {
  const cfg: TasksSettings = { ...DEFAULT_TASKS_SETTINGS, ...over };
  const sched = new FakeSched(), google = new FakeRemote("google"), ms = new FakeRemote("microsoft");
  const changes: Array<{ reason: string; count: number }> = [];
  const clock = { now: NOW };
  const svc = createTaskService({ path, settings: () => cfg, getTokenFor: async () => "T", now: () => clock.now, rnd: () => 0.25, scheduler: sched, sources: { google, microsoft: ms }, onChange: (i) => changes.push(i), ...svcOver });
  return { svc, cfg, sched, google, ms, changes, clock };
}
const settle = () => new Promise<void>((r) => setTimeout(r, 5));

describe("thao tác cục bộ", () => {
  it("thêm/sửa/xong/xóa/liên kết, lưu bền qua khởi động lại, phát onChange", () => {
    const h = make();
    const a = h.svc.add({ title: "  Mua sữa " });
    expect(a).toMatchObject({ ok: true, task: { title: "Mua sữa", source: "local", done: false, createdAt: NOW } });
    if (!a.ok) return;
    expect(h.svc.edit(a.task.id, { title: "Mua sữa tươi", due: NOW + 1000 })).toMatchObject({ ok: true, task: { title: "Mua sữa tươi", due: NOW + 1000 } });
    expect(h.svc.toggle(a.task.id)).toMatchObject({ ok: true, task: { done: true } });
    expect(h.svc.link(a.task.id, { kind: "focus", id: "S1" })).toMatchObject({ ok: true, task: { calendarEventId: "focus:S1" } });
    expect(h.changes.map((c) => c.reason)).toEqual(["local", "local", "local", "local"]);
    const again = make();
    expect(again.svc.list()).toHaveLength(1);
    expect(again.svc.list()[0]).toMatchObject({ title: "Mua sữa tươi", done: true, calendarEventId: "focus:S1" });
    expect(again.svc.remove(a.task.id)).toEqual({ ok: true });
    expect(make().svc.list()).toEqual([]);
  });
  it("thêm nhanh phân tích hạn từ câu", () => {
    const h = make();
    const r = h.svc.add({ title: "gửi báo cáo 17h", quick: true });
    expect(r).toMatchObject({ ok: true, task: { title: "gửi báo cáo", due: new Date(2026, 11, 17, 17).getTime() } });
    expect(h.svc.add({ title: "gửi báo cáo 17h" })).toMatchObject({ ok: true, task: { title: "gửi báo cáo 17h" } });
  });
  it("lỗi: rỗng, không thấy id, tính năng tắt", () => {
    const h = make();
    expect(h.svc.add({ title: "   " })).toEqual({ ok: false, error: "invalid" });
    expect(h.svc.toggle("nope")).toEqual({ ok: false, error: "not-found" });
    expect(h.svc.edit("nope", { title: "x" })).toEqual({ ok: false, error: "not-found" });
    expect(h.svc.link("nope", null)).toEqual({ ok: false, error: "not-found" });
    expect(h.svc.remove("nope")).toEqual({ ok: false });
    h.cfg.enabled = false;
    expect(h.svc.add({ title: "x" })).toEqual({ ok: false, error: "disabled" });
  });
  it("list đã sắp: quá hạn trước, xong ở cuối", () => {
    const h = make();
    const late = h.svc.add({ title: "trễ", due: NOW - 86_400_000 });
    const none = h.svc.add({ title: "không hạn" });
    const done = h.svc.add({ title: "xong" });
    if (done.ok) h.svc.toggle(done.task.id, true);
    void late; void none;
    expect(h.svc.list().map((t) => t.title)).toEqual(["trễ", "không hạn", "xong"]);
  });
});

describe("không tốn tài nguyên khi tắt", () => {
  it("mặc định (không nguồn nào bật): không timer, không gọi nguồn, dù start/applySettings/sync", async () => {
    const h = make();
    h.svc.start(); h.svc.applySettings();
    await h.svc.sync(); await h.svc.sync("google");
    expect(h.sched.sets).toEqual([]);
    expect(h.google.pulls + h.ms.pulls).toBe(0);
    expect(h.svc.sources().map((s) => [s.source, s.enabled, s.state])).toEqual([["google", false, "off"], ["microsoft", false, "off"]]);
  });
  it("bật nguồn → đồng bộ ngay + có đúng MỘT timer; tắt → timer biến mất", async () => {
    const h = make();
    h.cfg.google = true;
    h.svc.applySettings();
    await settle();
    expect(h.google.pulls).toBe(1);
    expect(h.ms.pulls).toBe(0);
    expect(h.sched.active).toBe(1);
    h.cfg.google = false;
    h.svc.applySettings();
    expect(h.sched.active).toBe(0);
    h.cfg.google = true; h.cfg.enabled = true; h.svc.applySettings();
    h.cfg.enabled = false; h.svc.applySettings();
    expect(h.sched.active).toBe(0);
    h.svc.dispose();
  });
  it("khởi động với nguồn đã bật: hẹn lần đầu sau vài giây (không đồng bộ ngay)", () => {
    const h = make({ google: true });
    h.svc.start();
    expect(h.google.pulls).toBe(0);
    expect(h.sched.sets).toEqual([3000]);
  });
  it("chu kỳ ≥ 5 phút dù cấu hình thấp hơn; mỗi vòng tự hẹn vòng sau, chỉ nguồn đang bật được đồng bộ", async () => {
    const h = make({ google: true }, { syncIntervalMs: 1000 });
    h.svc.start();
    h.sched.fireAll();
    await settle();
    expect(h.google.pulls).toBe(1);
    expect(h.ms.pulls).toBe(0);
    expect(h.sched.sets[1]).toBe(MIN_SYNC_INTERVAL_MS);
    expect(h.sched.active).toBe(1);
    h.sched.fireAll(); await settle();
    expect(h.google.pulls).toBe(2);
    h.svc.dispose();
    expect(h.sched.active).toBe(0);
  });
  it("đổi cài đặt khác (không liên quan nguồn) không tạo thêm timer", () => {
    const h = make({ google: true });
    h.svc.start();
    h.svc.applySettings(); h.svc.applySettings();
    expect(h.sched.active).toBe(1);
  });
});

describe("đồng bộ", () => {
  it("kéo việc về, hiển thị trạng thái ok + số lượng + lần cuối; sync() đồng bộ ngay không đợi timer", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a"), G("L|b")], complete: true };
    const st = await h.svc.sync();
    expect(st.find((s) => s.source === "google")).toMatchObject({ enabled: true, state: "ok", count: 2, lastSyncAt: NOW, syncing: false });
    expect(st.find((s) => s.source === "microsoft")).toMatchObject({ enabled: false, state: "off", count: 0 });
    expect(h.svc.list().map((t) => t.id).sort()).toEqual(["google:L|a", "google:L|b"]);
    expect(h.changes.some((c) => c.reason === "sync")).toBe(true);
    expect(make({ google: true }).svc.sources()[0]!.lastSyncAt).toBe(NOW); // lần cuối được nhớ qua khởi động lại
  });
  it("trạng thái lỗi: needs-login, forbidden, rate-limited (kèm thời gian), error (mã ngắn); không ném", async () => {
    const h = make({ google: true });
    for (const [res, want] of [
      [{ kind: "needs-login" }, { state: "needs-login" }],
      [{ kind: "forbidden" }, { state: "forbidden", detail: "forbidden" }],
      [{ kind: "rate-limited", retryAfterMs: 90_000 }, { state: "rate-limited", retryAfterMs: 90_000 }],
      [{ kind: "error", detail: "http-500" }, { state: "error", detail: "http-500" }],
    ] as const) {
      h.google.pullResult = res as PullResult;
      const g = (await h.svc.sync("google")).find((s) => s.source === "google")!;
      expect(g).toMatchObject(want);
    }
    h.google.pullResult = { kind: "ok", tasks: [], complete: true };
    const g = (await h.svc.sync("google"))[0]!;
    expect(g.state).toBe("ok");
    expect(g.detail).toBeUndefined();
  });
  it("lỗi đồng bộ không xóa việc đã có", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a")], complete: true };
    await h.svc.sync();
    h.google.pullResult = { kind: "error", detail: "network" };
    await h.svc.sync();
    expect(h.svc.list()).toHaveLength(1);
  });
  it("nguồn ném lỗi bất ngờ → state error, dịch vụ vẫn sống", async () => {
    const h = make({ google: true });
    h.google.pull = async () => { throw new Error("boom"); };
    expect((await h.svc.sync())[0]).toMatchObject({ state: "error", detail: "unexpected", syncing: false });
  });
  it("đánh dấu xong việc nguồn ngoài → đẩy lên (PATCH) ngay và ghi nhận mốc; lần sau không đẩy lại", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a")], complete: true };
    await h.svc.sync();
    h.clock.now = NOW + 5000;
    h.google.pushResult = { kind: "ok", updatedAt: NOW + 9000 };
    h.svc.toggle("google:L|a", true);
    await settle();
    expect(h.google.pushes.map((t) => [t.id, t.done])).toEqual([["google:L|a", true]]);
    // nguồn phản ánh bản đã xong
    h.google.pullResult = { kind: "ok", tasks: [G("L|a", { done: true, updatedAt: NOW + 9000 })], complete: true };
    await h.svc.sync();
    expect(h.google.pushes).toHaveLength(1);
    expect(h.svc.list()[0]).toMatchObject({ done: true });
  });
  it("việc cục bộ (source local) không bao giờ bị đẩy", async () => {
    const h = make({ google: true });
    h.svc.add({ title: "riêng" });
    await h.svc.sync();
    expect(h.google.pushes).toEqual([]);
  });
  it("đẩy bị 403 → state read-only (kèm hướng dẫn trong UI), việc vẫn giữ trạng thái xong cục bộ và còn chờ đẩy", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a")], complete: true };
    await h.svc.sync();
    h.clock.now = NOW + 1;
    h.google.pushResult = { kind: "forbidden" };
    h.svc.toggle("google:L|a", true);
    await settle();
    expect(h.svc.sources()[0]).toMatchObject({ state: "read-only" });
    expect(h.svc.list()[0]!.done).toBe(true);
    // Lần đồng bộ sau (xa vẫn chưa xong, cũ hơn) → vẫn giữ bản cục bộ mới hơn và thử đẩy lại.
    h.google.pushResult = { kind: "ok" };
    await h.svc.sync();
    expect(h.google.pushes.length).toBeGreaterThanOrEqual(2);
    expect(h.svc.sources()[0]!.state).toBe("ok");
  });
  it("đẩy gặp 404 (đã xóa phía xa) → việc thành việc cục bộ, không mất", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a")], complete: true };
    await h.svc.sync();
    h.clock.now = NOW + 1;
    h.google.pushResult = { kind: "gone" };
    h.svc.toggle("google:L|a", true);
    await settle();
    expect(h.svc.list()[0]).toMatchObject({ id: "google:L|a", source: "local", done: true });
    expect("remoteId" in h.svc.list()[0]!).toBe(false);
  });
  it("xa xóa việc: bản sạch bị xóa theo, bản có thay đổi chưa đẩy được giữ lại thành việc cục bộ", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a"), G("L|b")], complete: true };
    await h.svc.sync();
    h.clock.now = NOW + 1;
    h.google.pushResult = { kind: "forbidden" };
    h.svc.toggle("google:L|b", true); await settle();
    h.google.pullResult = { kind: "ok", tasks: [], complete: true };
    await h.svc.sync();
    expect(h.svc.list().map((t) => [t.id, t.source])).toEqual([["google:L|b", "local"]]);
  });
  it("xóa việc nguồn ngoài chỉ xóa trên máy này và không nhập lại ở lần kéo sau; không PATCH/DELETE gì lên nguồn", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a"), G("L|b")], complete: true };
    await h.svc.sync();
    expect(h.svc.remove("google:L|a")).toEqual({ ok: true });
    await h.svc.sync();
    expect(h.svc.list().map((t) => t.id)).toEqual(["google:L|b"]);
    expect(h.google.pushes).toEqual([]);
    expect(make({ google: true }).svc.list().map((t) => t.id)).toEqual(["google:L|b"]); // bền
  });
  it("liên kết (calendarEventId) sống sót qua đồng bộ và KHÔNG gây đẩy", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a")], complete: true };
    await h.svc.sync();
    h.svc.link("google:L|a", { kind: "event", id: "EV" });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a", { title: "đổi", updatedAt: 200 })], complete: true };
    await h.svc.sync();
    expect(h.svc.list()[0]).toMatchObject({ title: "đổi", calendarEventId: "EV" });
    expect(h.google.pushes).toEqual([]);
  });
  it("hai lần đồng bộ cùng nguồn không chạy song song (single-flight), lần đến sau chạy lại đúng một lần", async () => {
    const h = make({ google: true });
    let open!: () => void;
    h.google.gate = new Promise<void>((r) => { open = r; });
    const a = h.svc.sync("google"), b = h.svc.sync("google"), c = h.svc.sync("google");
    await settle();
    expect(h.google.pulls).toBe(1);
    h.google.gate = null; open();
    await Promise.all([a, b, c]);
    expect(h.google.maxRunning).toBe(1);
    expect(h.google.pulls).toBe(2);
  });
  it("người dùng sửa trong lúc đang kéo: thay đổi không bị ghi đè", async () => {
    const h = make({ google: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a")], complete: true };
    await h.svc.sync();
    let open!: () => void;
    h.google.gate = new Promise<void>((r) => { open = r; });
    const p = h.svc.sync("google");
    await settle();
    h.clock.now = NOW + 50;
    h.google.pushResult = { kind: "ok" };
    h.svc.toggle("google:L|a", true);
    h.google.gate = null; open();
    await p;
    expect(h.svc.list()[0]!.done).toBe(true);
    expect(h.google.pushes.some((t) => t.done)).toBe(true);
  });
  it("hai nguồn độc lập: Microsoft lỗi không ảnh hưởng Google", async () => {
    const h = make({ google: true, microsoft: true });
    h.google.pullResult = { kind: "ok", tasks: [G("L|a")], complete: true };
    h.ms.pullResult = { kind: "needs-login" };
    const st = await h.svc.sync();
    expect(st.map((s) => [s.source, s.state])).toEqual([["google", "ok"], ["microsoft", "needs-login"]]);
  });
});

describe("tích hợp với adapter thật + máy chủ giả", () => {
  let srv: FakeServer | null = null;
  afterEach(async () => { await srv?.close(); srv = null; });
  it("kéo từ Google Tasks giả, tích xong → PATCH đúng; không token → needs-login mà KHÔNG có request", async () => {
    srv = await startFake((r) => {
      if (r.path === "/users/@me/lists") return { json: { items: [{ id: "L1", title: "x" }] } };
      if (r.path === "/lists/L1/tasks" && r.method === "GET") return { json: { items: [{ id: "a", title: "Việc a", status: "needsAction", updated: "2026-12-10T00:00:00.000Z" }] } };
      if (r.path === "/lists/L1/tasks/a" && r.method === "PATCH") return { json: { id: "a", status: "completed", updated: "2099-01-01T00:00:00.000Z" } };
      return { status: 404, json: {} };
    });
    let token: string | null = null;
    const cfg: TasksSettings = { ...DEFAULT_TASKS_SETTINGS, google: true };
    const svc = createTaskService({ path, settings: () => cfg, getTokenFor: async () => token, baseUrls: { google: srv.url }, sleep: async () => {}, now: () => NOW, scheduler: new FakeSched() });
    expect((await svc.sync("google"))[0]!.state).toBe("needs-login");
    expect(srv.requests).toHaveLength(0);
    token = "TOK";
    expect((await svc.sync("google"))[0]).toMatchObject({ state: "ok", count: 1 });
    const id = svc.list()[0]!.id;
    expect(id).toBe("google:L1|a");
    svc.toggle(id, true);
    await vi.waitFor(() => expect(srv!.requests.some((r) => r.method === "PATCH")).toBe(true));
    const patch = srv.requests.find((r) => r.method === "PATCH")!;
    expect(JSON.parse(patch.body)).toMatchObject({ status: "completed", title: "Việc a" });
    expect(patch.headers.authorization).toBe("Bearer TOK");
    await vi.waitFor(() => expect(svc.sources()[0]!.syncing).toBe(false));
  });
});

describe("không ghi được đĩa", () => {
  it("báo đúng lỗi 'disk' (không phải 'đủ số việc'), danh sách giữ nguyên như trên đĩa", () => {
    const h = make();
    expect(h.svc.add({ title: "Việc cũ" }).ok).toBe(true);
    mkdirSync(`${path}.tmp`);
    expect(h.svc.add({ title: "Việc mới" })).toEqual({ ok: false, error: "disk" });
    expect(h.svc.toggle(h.svc.list()[0]!.id)).toEqual({ ok: false, error: "disk" });
    expect(h.svc.list().map((t) => [t.title, t.done])).toEqual([["Việc cũ", false]]);
    rmSync(`${path}.tmp`, { recursive: true });
    expect(h.svc.add({ title: "Việc mới" }).ok).toBe(true);
  });
});
