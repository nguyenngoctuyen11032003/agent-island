import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLifecycle, runGate, settleDown, type GateDeps } from "../../src/main/startup/gate";
import { createRunStateStore } from "../../src/main/startup/run-state";
import { DEFAULT_SAFE_POLICY } from "../../src/core/startup-safe";

const MIN = 60_000;
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-startup-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

/** Một "máy" giả: đồng hồ, cài đặt module trong bộ nhớ, tệp run-state THẬT trong thư mục tạm. */
function machine(opts: { version?: string; argv?: string[]; delaySec?: unknown; guard?: boolean; strict?: boolean } = {}) {
  const file = join(dir, "run-state.json");
  const store = createRunStateStore(file);
  const state = { now: 1_000_000, modules: { agents: true, media: true, calendar: true, updater: true, notes: false } as Record<string, boolean>, slept: [] as number[], logs: [] as string[], n: 0 };
  const deps = (o: Partial<GateDeps> = {}): GateDeps => ({
    store, now: () => state.now, version: opts.version ?? "1.0.0", pid: 4242, newRunId: () => `run${++state.n}`,
    argv: opts.argv ?? ["app.exe"], delaySec: () => opts.delaySec, sleep: async (ms) => { state.slept.push(ms); state.now += ms; },
    policy: () => ({ ...DEFAULT_SAFE_POLICY, strict: !!opts.strict }),
    modules: { all: () => ["agents", "media", "calendar", "updater", "notes", "power"], get: () => ({ ...state.modules }), set: (m) => { state.modules = { ...m }; } },
    guardEnabled: opts.guard ?? true, log: (m) => state.logs.push(m), ...o,
  });
  const life = (runId: string, healthyMs = DEFAULT_SAFE_POLICY.healthyMs) => {
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const l = createLifecycle({ store, runId, now: () => state.now, healthyMs, setTimer: (fn, ms) => { timers.push({ fn, ms }); return {}; }, clearTimer: () => { timers.length = 0; }, log: (m) => state.logs.push(m) });
    return { l, timers };
  };
  return { file, store, state, deps, life };
}

describe("cổng khởi động: dấu vết thật trên đĩa", () => {
  it("lần đầu: ghi bản ghi 'đang chạy', không an toàn, module nguyên vẹn", async () => {
    const m = machine();
    const r = await runGate(m.deps());
    expect(r).toMatchObject({ guard: true, enteredSafe: false, verdict: { mode: "normal", reason: "first-run" } });
    expect(m.state.modules.media).toBe(true);
    const disk = JSON.parse(readFileSync(m.file, "utf8"));
    expect(disk.current).toMatchObject({ runId: "run1", version: "1.0.0", pid: 4242, clean: false, healthy: false });
  });

  it("thoát êm rồi mở lại → bình thường", async () => {
    const m = machine();
    const a = await runGate(m.deps());
    m.life(a.runId).l.clean();
    m.state.now += 5 * MIN;
    const b = await runGate(m.deps());
    expect(b.verdict).toMatchObject({ mode: "normal", reason: "clean-exit" });
    expect(b.safe).toBeUndefined();
  });

  /** Hai lần chết sớm trước đó; lần chết thứ ba do ca kiểm tự dựng. */
  const diedTwice = async (m: ReturnType<typeof machine>) => { for (let i = 0; i < 2; i++) { await runGate(m.deps()); m.state.now += 1000; } };

  it("chết lúc khởi động ba lần liên tiếp (cờ còn sót, chưa khỏe) → lần sau vào chế độ an toàn; cài đặt module trên đĩa KHÔNG bị đụng, danh sách gốc được ghi lại", async () => {
    const m = machine(); await diedTwice(m);
    await runGate(m.deps());                  // lần 3 bắt đầu, rồi bị giết (không gọi clean)
    m.state.now += 20_000;
    const b = await runGate(m.deps());
    expect(b.verdict).toMatchObject({ mode: "safe", reason: "crash-loop" });
    expect(b.enteredSafe).toBe(true);
    expect(b.safe?.disabled).toEqual(["calendar", "media", "power"]);
    expect(m.state.modules).toEqual({ agents: true, updater: true, media: false, calendar: false, notes: false, power: false });
    const disk = JSON.parse(readFileSync(m.file, "utf8"));
    expect(disk.safe).toMatchObject({ reason: "crash-loop", disabled: ["calendar", "media", "power"], restore: { media: true, calendar: true, power: true } });
  });

  it("chế độ an toàn BỀN: thoát êm rồi mở lại vẫn an toàn; module mới tắt lại", async () => {
    const m = machine(); await diedTwice(m);
    await runGate(m.deps()); m.state.now += 10_000;
    const b = await runGate(m.deps());              // vào an toàn
    m.life(b.runId).l.clean();                      // người dùng đóng app êm
    m.state.modules = { agents: true, media: true, calendar: true, updater: true, notes: false }; // config trên đĩa vẫn nguyên → nạp lại
    m.state.now += 10 * MIN;
    const c = await runGate(m.deps());
    expect(c.verdict.mode).toBe("normal");
    expect(c.safe?.disabled).toEqual(["calendar", "media", "power"]);
    expect(c.enteredSafe).toBe(false);              // còn bền, không phải mới vào
    expect(m.state.modules.media).toBe(false);
  });

  it("crash-loop: chết dồn dập dù mỗi lần đã khỏe → bốn lần còn bình thường, lần năm mới an toàn", async () => {
    const m = machine(); const modes: string[] = [];
    for (let i = 0; i < 6; i++) { const r = await runGate(m.deps()); modes.push(r.verdict.mode); m.life(r.runId).l.healthyNow(); m.state.now += 5 * MIN; }
    expect(modes).toEqual(["normal", "normal", "normal", "normal", "normal", "safe"]);
  });

  it("đổi phiên bản sau khi bị trình cài giết → KHÔNG vào chế độ an toàn", async () => {
    const m = machine({ version: "1.0.0" });
    await runGate(m.deps());
    const b = await runGate(machine({ version: "1.1.0" }).deps({ store: m.store, now: () => m.state.now + 1000, version: "1.1.0" }));
    expect(b.verdict).toMatchObject({ mode: "normal", reason: "updated" });
  });

  it("tự bật lại từng module → run-state theo dõi qua lifecycle/ghi; hết danh sách thì xóa safe (qua store)", async () => {
    const m = machine(); await diedTwice(m);
    await runGate(m.deps()); m.state.now += 1000;
    const b = await runGate(m.deps());
    expect(b.safe).toBeDefined();
    // mô phỏng việc feature ghi lại sau khi người dùng bật lại hết
    const s = m.store.load(); delete s.safe; m.store.save(s);
    m.life(b.runId).l.clean();
    m.state.now += MIN;
    const c = await runGate(m.deps());
    expect(c.safe).toBeUndefined();
    expect(c.verdict).toMatchObject({ mode: "normal", reason: "clean-exit" });
  });

  it("bản dev (guard tắt): không ghi dấu vết, không an toàn", async () => {
    const m = machine({ guard: false });
    const r = await runGate(m.deps());
    expect(r.guard).toBe(false);
    expect(existsSync(m.file)).toBe(false);
    await runGate(m.deps());
    expect((await runGate(m.deps())).safe).toBeUndefined();
  });

  it("run-state hỏng (JSON cụt) → coi như lần đầu, không ném", async () => {
    const m = machine();
    writeFileSync(m.file, '{"v":1,"current":{"runId":"x","versi');
    const r = await runGate(m.deps());
    expect(r.verdict.mode).toBe("normal");
    expect(JSON.parse(readFileSync(m.file, "utf8")).current.runId).toBe("run1");
  });
});

describe("khởi động trễ", () => {
  it("có cờ --autostart: chờ đúng delaySec TRƯỚC khi ghi dấu vết", async () => {
    const m = machine({ argv: ["app.exe", "--autostart"], delaySec: 8 });
    let seenDuringSleep: boolean | undefined;
    const r = await runGate(m.deps({ sleep: async (ms) => { m.state.slept.push(ms); seenDuringSleep = existsSync(m.file); m.state.now += ms; } }));
    expect(m.state.slept).toEqual([8000]);
    expect(seenDuringSleep).toBe(false);            // bị đóng giữa lúc chờ thì không bị tính là chết đột ngột
    expect(r.delayedMs).toBe(8000);
    expect(existsSync(m.file)).toBe(true);
  });
  it("deferToQueue (cách index.ts dùng): KHÔNG chờ ở cổng, island hiện ngay; vẫn ghi dấu vết; độ trễ do hàng đợi khởi động áp", async () => {
    const m = machine({ argv: ["app.exe", "--autostart"], delaySec: 8 });
    const r = await runGate(m.deps({ deferToQueue: true }));
    expect(m.state.slept).toEqual([]); expect(r.delayedMs).toBe(0); expect(existsSync(m.file)).toBe(true);
  });
  it("mở bằng tay (không cờ) hoặc delaySec=0 hoặc chạy muộn → không chờ", async () => {
    for (const o of [{ argv: ["app.exe"], delaySec: 8 }, { argv: ["app.exe", "--autostart"], delaySec: 0 }]) {
      const m = machine(o); const r = await runGate(m.deps());
      expect(m.state.slept).toEqual([]); expect(r.delayedMs).toBe(0);
    }
    const m = machine({ argv: ["app.exe", "--autostart"], delaySec: 8 });
    const r = await runGate(m.deps({ late: true }));
    expect(m.state.slept).toEqual([]); expect(r.late).toBe(true);
  });
  it("mặc định 8 s khi cài đặt chưa có", async () => {
    const m = machine({ argv: ["app.exe", "--autostart"] });
    await runGate(m.deps());
    expect(m.state.slept).toEqual([8000]);
  });
  it("settleDown hạ ưu tiên rồi trả lại sau ms; lỗi không ném", () => {
    const calls: Array<[number, number]> = []; let fire: (() => void) | undefined;
    settleDown({ pid: 7, setPriority: (p, l) => { calls.push([p, l]); }, low: 10, normal: 0, ms: 60_000, setTimer: (fn) => { fire = fn; return {}; }, log: () => {} });
    expect(calls).toEqual([[7, 10]]);
    fire!();
    expect(calls).toEqual([[7, 10], [7, 0]]);
    expect(() => settleDown({ pid: 1, setPriority: () => { throw new Error("không có quyền"); }, low: 1, normal: 0, ms: 1, setTimer: () => ({}), log: () => {} })).not.toThrow();
  });
});

describe("vòng đời một lần chạy", () => {
  it("hẹn healthy sau healthyMs; clean() hủy hẹn và đánh dấu êm một lần", async () => {
    const m = machine();
    const r = await runGate(m.deps());
    const { l, timers } = m.life(r.runId);
    l.start();
    expect(timers).toHaveLength(1);
    expect(timers[0]!.ms).toBe(DEFAULT_SAFE_POLICY.healthyMs);
    timers[0]!.fn();
    expect(JSON.parse(readFileSync(m.file, "utf8")).current).toMatchObject({ healthy: true, clean: false });
    l.clean(); l.clean();
    expect(JSON.parse(readFileSync(m.file, "utf8")).current).toMatchObject({ healthy: true, clean: true });
  });
  it("lần chạy khác đã ghi đè dấu vết thì clean() của lần cũ KHÔNG đụng vào", async () => {
    const m = machine();
    const a = await runGate(m.deps());
    const old = m.life(a.runId).l;
    await runGate(m.deps());                        // lần chạy mới (runId khác)
    old.clean();
    expect(JSON.parse(readFileSync(m.file, "utf8")).current).toMatchObject({ runId: "run2", clean: false });
  });
});
