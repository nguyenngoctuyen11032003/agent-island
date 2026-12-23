// Chế độ an toàn đổ oan và kẹt nhiều ngày (main.log thật 19-23/12/2026: 40+ dòng "CHẾ ĐỘ AN TOÀN", power/schedule tắt suốt 4 ngày; không có
// một lần crash thật nào trong Event Log). Yêu cầu: bị giết bởi bên ngoài không tắt tính năng; crash-loop thật vẫn bị chặn; an toàn tự hết.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SAFE_POLICY as P, restoreDelayMs, type RunState } from "../../src/core/startup-safe";
import { createSafeRestorer } from "../../src/main/startup/auto-restore";
import { createLifecycle, runGate } from "../../src/main/startup/gate";
import { createRunStateStore } from "../../src/main/startup/run-state";

const MIN = 60_000, H = 60 * MIN;
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-autoexit-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** Máy giả có đồng hồ + hẹn giờ thật sự chạy; `launch()` = mở app, `kill()` = bị giết (không dọn), `quit()` = thoát êm. */
function machine() {
  const store = createRunStateStore(join(dir, "run-state.json"));
  let now = 1_000_000, n = 0;
  const disk = { agents: true, media: true, power: true, updater: true, notes: false } as Record<string, boolean>;
  let mem = { ...disk };
  let timers: Array<{ at: number; fn: () => void }> = [];
  const setTimer = (fn: () => void, ms: number) => { const t = { at: now + ms, fn }; timers.push(t); return t; };
  const clearTimer = (t: unknown) => { timers = timers.filter((x) => x !== t); };
  let life: ReturnType<typeof createLifecycle> | undefined;
  const m = {
    alivePids: new Set<number>(), logs: [] as string[],
    state: (): RunState => store.load(),
    modules: () => mem,
    async launch(version = "1.0.0") {
      timers = []; mem = { ...disk };
      const r = await runGate({ store, now: () => now, version, pid: 100 + n, newRunId: () => `r${++n}`, argv: [], delaySec: () => 0, sleep: async () => {},
        modules: { all: () => Object.keys(disk), get: () => ({ ...mem }), set: (x) => { mem = { ...x }; } }, guardEnabled: true, alive: (p) => m.alivePids.has(p), log: (s) => m.logs.push(s) });
      life = createLifecycle({ store, runId: r.runId, now: () => now, healthyMs: P.healthyMs, setTimer, clearTimer, log: () => {} });
      life.start();
      createSafeRestorer({ store, runId: r.runId, now: () => now, policy: P, setTimer, log: (s) => m.logs.push(s), modules: () => ({ ...mem }), apply: async (x) => { mem = { ...x }; }, onChange: () => {} }).start();
      return r;
    },
    async run(ms: number) {
      const end = now + ms;
      for (;;) { const t = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]; if (!t) break; now = t.at; timers = timers.filter((x) => x !== t); t.fn(); await Promise.resolve(); await Promise.resolve(); }
      now = end;
    },
    /** App tắt, thời gian vẫn trôi (dt âm = đồng hồ bị chỉnh lùi). */
    off(dt: number) { timers = []; now += dt; },
    kill() { timers = []; }, quit() { life!.clean(); timers = []; },
  };
  return m;
}

describe("không đổ oan", () => {
  it("một lần bị giết ngay lúc mở (trình cài, Task Manager) → mở lại bình thường, không tắt module nào", async () => {
    const m = machine(); await m.launch(); await m.run(20_000); m.kill();
    const r = await m.launch();
    expect(r.verdict.mode).toBe("normal"); expect(m.modules().media).toBe(true);
  });
  it("cài đè nhiều lần khi app đang chạy ổn (đúng log 23/12: 4 lần trong 11 phút) → vẫn bình thường", async () => {
    const m = machine();
    for (let i = 0; i < 4; i++) { expect((await m.launch()).verdict.mode).toBe("normal"); await m.run(2.5 * MIN); m.kill(); }
    expect((await m.launch()).verdict.mode).toBe("normal");
  });
  it("lần chạy khỏe cắt chuỗi chết sớm", async () => {
    const m = machine();
    for (let i = 0; i < 2; i++) { await m.launch(); await m.run(5000); m.kill(); }
    await m.launch(); await m.run(2 * MIN); m.kill();
    await m.launch(); await m.run(5000); m.kill();
    expect((await m.launch()).verdict.mode).toBe("normal");
  });
  it("bản kia vẫn đang chạy (hai hồ sơ dùng chung thư mục dữ liệu) → không phải crash", async () => {
    const m = machine();
    for (let i = 0; i < 5; i++) { m.alivePids.add(100 + i); expect((await m.launch()).verdict).toMatchObject({ mode: "normal", crashes: 0 }); await m.run(1000); }
  });
});

describe("crash-loop thật vẫn bị chặn", () => {
  it("chết sớm 3 lần liên tiếp → an toàn", async () => {
    const m = machine();
    for (let i = 0; i < 3; i++) { expect((await m.launch()).verdict.mode).toBe("normal"); await m.run(5000); m.kill(); }
    const r = await m.launch();
    expect(r.verdict).toMatchObject({ mode: "safe", reason: "crash-loop" }); expect(m.modules()).toMatchObject({ media: false, power: false, agents: true });
  });
  it("chết sau khi đã khỏe nhưng dồn dập (5 lần trong 30 phút) → an toàn", async () => {
    const m = machine();
    for (let i = 0; i < 5; i++) { expect((await m.launch()).verdict.mode).toBe("normal"); await m.run(3 * MIN); m.kill(); }
    expect((await m.launch()).verdict).toMatchObject({ mode: "safe", reason: "crash-loop" });
  });
});

describe("chế độ an toàn tự kết thúc", () => {
  const intoSafe = async () => { const m = machine(); for (let i = 0; i < 3; i++) { await m.launch(); await m.run(5000); m.kill(); } await m.launch(); return m; };
  it("chạy ổn → tự bật lại đúng như cũ, module vốn tắt vẫn tắt; lần sau bình thường", async () => {
    const m = await intoSafe();
    await m.run(2 * MIN);
    expect(m.modules()).toEqual({ agents: true, media: true, power: true, updater: true, notes: false });
    await m.run(2 * MIN); m.quit();
    expect((await m.launch()).safe).toBeUndefined(); expect(m.modules().media).toBe(true);
  });
  it("trạng thái kẹt của bản cũ (safe từ 4 ngày trước, chỉ power + schedule) cũng tự hết", async () => {
    const m = machine(); const s = createRunStateStore(join(dir, "run-state.json"));
    s.save({ v: 1, crashes: [], safe: { since: 1, reason: "crash-loop", disabled: ["power"], restore: { power: true } } });
    await m.launch(); expect(m.modules().power).toBe(false);
    await m.run(2 * MIN); expect(m.modules().power).toBe(true); expect(m.state().safe).toBeUndefined();
  });
  it("vừa bật lại đã chết → về an toàn NGAY ở lần mở kế, lần thử sau chờ lâu hơn (90 s → 10 phút → 1 giờ → 6 giờ) nhưng không bao giờ bỏ hẳn", async () => {
    const m = await intoSafe();
    let elapsed = P.healthyMs + 6000;
    for (const next of [10 * MIN, H, 6 * H, 6 * H]) {
      await m.run(elapsed); expect(m.modules().media).toBe(true); m.kill();
      const r = await m.launch(); expect(r.verdict.mode).toBe("safe"); expect(m.modules().media).toBe(false);
      await m.run(next - 1000); expect(m.modules().media).toBe(false);
      elapsed = 1000 + 6000;
    }
    expect([0, 1, 2, 3, 9].map((t) => restoreDelayMs(t, P))).toEqual([P.healthyMs, 10 * MIN, H, 6 * H, 6 * H]);
  });
  it("bị đóng êm giữa lúc thử bật lại → lần sau module vẫn bật (không mất tính năng trong im lặng)", async () => {
    const m = await intoSafe(); await m.run(P.healthyMs + 6000); expect(m.modules().media).toBe(true); m.quit();
    const r = await m.launch(); expect(r.safe).toBeUndefined(); expect(m.modules().media).toBe(true);
    await m.run(2 * MIN); expect(m.state().trial?.done).toBe(true);
  });
  // Thời gian chờ từng tính lại TỪ ĐẦU mỗi lần mở app: sau vài lần thử hỏng (chờ 1–6 giờ), ai mở app vài giờ mỗi buổi thì không bao giờ tới hạn.
  const stuck = (tries: number) => {
    const m = machine(); const s = createRunStateStore(join(dir, "run-state.json"));
    s.save({ v: 1, crashes: [], safe: { since: 1_000_000, reason: "crash-loop", disabled: ["power"], restore: { power: true }, tries } });
    return m;
  };
  it("mỗi buổi chỉ mở app 2 giờ, đang phải chờ 6 giờ → hết hạn thì bật lại, không kẹt nhiều ngày", async () => {
    const m = stuck(3);
    for (let i = 0; i < 2; i++) { await m.launch(); await m.run(2 * H); expect(m.modules().power).toBe(false); m.quit(); m.off(30 * MIN); }
    await m.launch(); await m.run(2 * H); // tổng cộng đã 7 giờ kể từ lúc vào chế độ an toàn
    expect(m.modules().power).toBe(true); expect(m.state().safe).toBeUndefined();
  });
  it("đã quá hạn từ lâu → vẫn phải chạy ổn healthyMs rồi mới bật lại (không bật ngay lúc khởi động)", async () => {
    const m = stuck(3); m.off(3 * 24 * H);
    await m.launch(); await m.run(P.healthyMs - 1000); expect(m.modules().power).toBe(false);
    await m.run(10_000); expect(m.modules().power).toBe(true);
  });
  it("cài bản mới → thử lại ngay từ mức chờ ngắn nhất (bản mới có thể đã sửa nguyên nhân)", async () => {
    const m = stuck(5);
    await m.launch(); await m.run(5 * MIN); m.quit(); expect(m.modules().power).toBe(false);
    await m.launch("1.0.1"); await m.run(2 * MIN); expect(m.modules().power).toBe(true);
  });
  it("đồng hồ máy bị chỉnh lùi → không chờ vô tận: tính lại từ lúc này", async () => {
    const m = stuck(2); m.off(-900_000);
    await m.launch(); await m.run(H + 10_000); expect(m.modules().power).toBe(true);
  });
});
