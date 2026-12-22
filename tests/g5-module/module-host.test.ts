import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModuleHost, type MainModule, type ModuleContext } from "../../src/main/modules/host";

// B5: ModuleHost.activities phải hết hạn/có trần; ModuleHost.sync tuần tự (không start chồng); start 2 lần không sinh tài nguyên mồ côi.
const settingsOf = () => ({}) as never;
const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

describe("B5: activities có hạn và có trần", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); });
  afterEach(() => { vi.useRealTimers(); });

  function hostWith() {
    const host = new ModuleHost(settingsOf);
    let ctx!: ModuleContext;
    host.register({ id: "m", requiredPermissions: [], start: (c) => { ctx = c; }, stop: () => {} });
    return { host, get ctx() { return ctx; } };
  }
  const emit = (ctx: ModuleContext, key: string, o: { priority?: number; persistent?: boolean; expiresAt?: number } = {}) =>
    ctx.emit({ key, priority: (o.priority ?? 2) as 2, persistent: o.persistent ?? false, ...(o.expiresAt !== undefined ? { expiresAt: o.expiresAt } : {}), summary: { icon: "bell", text: key, tone: "info" } });

  it("mục không giữ lại đã quá hạn bị dọn; mục giữ lại và còn hạn thì ở lại", async () => {
    const h = hostWith();
    await h.host.startModule("m");
    emit(h.ctx, "ngan", { expiresAt: Date.now() + 5_000 });
    emit(h.ctx, "giu", { persistent: true });
    emit(h.ctx, "dai", { expiresAt: Date.now() + 3_600_000 });
    expect(h.host.allActivities().map((a) => a.key).sort()).toEqual(["dai", "giu", "ngan"]);
    vi.setSystemTime(Date.now() + 10_000);
    expect(h.host.allActivities().map((a) => a.key).sort()).toEqual(["dai", "giu"]);
  });

  it("24 giờ giả lập, mỗi phút phát một thông báo ngắn hạn: không bao giờ vượt 100 mục sống", async () => {
    const h = hostWith();
    await h.host.startModule("m");
    let peak = 0;
    for (let i = 0; i < 24 * 60; i++) {
      emit(h.ctx, `n${i}`, { expiresAt: Date.now() + 12_000 });
      emit(h.ctx, `p${i % 150}`, { persistent: true }); // nhóm "giữ lại" cũng chỉ 150 khóa quay vòng
      peak = Math.max(peak, h.host.allActivities().length);
      vi.setSystemTime(Date.now() + 60_000);
    }
    expect(peak).toBeLessThanOrEqual(100);
    expect(h.host.allActivities().length).toBeLessThanOrEqual(100);
  });

  it("khi vượt trần: bỏ mục ưu tiên thấp và cũ nhất trước; không bao giờ bỏ mức 4 hay mục vừa phát", async () => {
    const h = hostWith();
    await h.host.startModule("m");
    emit(h.ctx, "khan", { priority: 4, persistent: true });
    for (let i = 0; i < 150; i++) emit(h.ctx, `p${i}`, { persistent: true });
    emit(h.ctx, "moi", { priority: 1, persistent: true });
    const keys = h.host.allActivities().map((a) => a.key);
    expect(keys.length).toBeLessThanOrEqual(100);
    expect(keys).toContain("khan");
    expect(keys).toContain("moi");
    expect(keys).not.toContain("p0");
  });
});

describe("B5: sync tuần tự, start không chồng", () => {
  it("hai sync() gọi liên tiếp: module chỉ start MỘT lần, không chồng", async () => {
    const host = new ModuleHost(settingsOf);
    let running = 0, maxRunning = 0, starts = 0;
    const mod: MainModule = {
      id: "slow", requiredPermissions: [],
      async start() { starts++; running++; maxRunning = Math.max(maxRunning, running); await tick(30); },
      async stop() { running--; },
    };
    host.register(mod);
    await Promise.all([host.sync({ slow: true }), host.sync({ slow: true }), host.sync({ slow: true })]);
    expect(starts).toBe(1);
    expect(maxRunning).toBe(1);
  });
  it("bật rồi tắt rồi bật liên tiếp: cuối cùng đúng một bản đang chạy, mọi start đều có stop tương ứng", async () => {
    const host = new ModuleHost(settingsOf);
    let live = 0, starts = 0, stops = 0;
    host.register({ id: "x", requiredPermissions: [], async start() { starts++; live++; await tick(20); }, async stop() { stops++; live--; await tick(5); } });
    const ps = [host.sync({ x: true }), host.sync({ x: false }), host.sync({ x: true })];
    await Promise.all(ps);
    expect(live).toBe(1);
    expect(starts - stops).toBe(1);
    await host.stopAll();
    expect(live).toBe(0);
  });
  it("startModule gọi lặp trong lúc đang start: bỏ qua lần sau", async () => {
    const host = new ModuleHost(settingsOf);
    let starts = 0;
    host.register({ id: "y", requiredPermissions: [], async start() { starts++; await tick(20); }, stop() {} });
    await Promise.all([host.startModule("y"), host.startModule("y"), host.startModule("y")]);
    expect(starts).toBe(1);
  });
});

// media.ts: start 2 lần không được để lại tiến trình PowerShell mồ côi; exit của bản cũ không được làm "fail" bản mới.
vi.mock("../../src/main/modules/ps", () => {
  const procs: Array<EventEmitter & { stdin: { destroyed: boolean; write(s: string): void }; exitCode: number | null; kill(): void }> = [];
  (globalThis as unknown as { __g5procs: typeof procs }).__g5procs = procs;
  return {
    writeScript: () => "x.ps1",
    spawnPs: () => {
      const p = Object.assign(new EventEmitter(), { stdin: { destroyed: false, write() {} }, exitCode: null as number | null, kill() { this.exitCode = 0; this.emit("exit"); } });
      procs.push(p);
      return p;
    },
  };
});
vi.mock("../../src/main/power", () => ({ isPowerSaving: () => false, onPowerSaving: () => () => {} }));

describe("B5: media.ts start hai lần", () => {
  it("bản cũ bị giết trước khi spawn bản mới; exit của bản cũ không làm hỏng bản mới", async () => {
    const { createMedia } = await import("../../src/main/modules/media");
    const procs = (globalThis as unknown as { __g5procs: Array<{ exitCode: number | null }> }).__g5procs;
    const host = new ModuleHost(settingsOf);
    const failed = vi.spyOn(host, "fail");
    const media = createMedia(host);
    const ctx = { settings: settingsOf, emit() {}, remove() {}, setData() {}, setDnd() {}, chime() {}, isExpanded: () => false, log() {} } satisfies ModuleContext;
    media.start(ctx);
    media.start(ctx);
    expect(procs.length).toBe(2);
    expect(procs[0]!.exitCode).not.toBeNull(); // bản đầu đã bị giết
    expect(procs[1]!.exitCode).toBeNull();      // bản hai vẫn sống
    expect(failed).not.toHaveBeenCalled();
    media.stop();
    expect(procs[1]!.exitCode).not.toBeNull();
  });
});

describe("B5: inbox.ts start hai lần", () => {
  it("start() dọn bản cũ (stop) trước khi dựng timer mới", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/main/modules/inbox.ts", "utf8");
    const startAt = src.indexOf("async start(mctx");
    const guardAt = src.indexOf("await mainModule.stop()", startAt);
    const timerAt = src.indexOf("timer = setInterval", startAt);
    expect(guardAt).toBeGreaterThan(startAt);
    expect(guardAt).toBeLessThan(timerAt);
  });
});
