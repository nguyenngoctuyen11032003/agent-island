// attachRendererRecovery + CrashLoopGuard (M11 / 15.4): đồng hồ giả, webContents giả. Số đo thật trong Electron: tests/qa/recover/e2e-renderer.mjs.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachRendererRecovery, CrashLoopGuard, RotatingLog, type RendererRecoveryState, type WebContentsLike } from "../../../src/main/crash-recovery";
import { DEFAULT_RENDERER_POLICY, planRendererCrash } from "../../../src/core/recovery-renderer";
import { forAll, g } from "../_pbt";

const SEED = Number(process.env.QA_SEED ?? 1106);

class FakeWc implements WebContentsLike {
  private h = new Map<string, Array<(...a: never[]) => void>>();
  reloads = 0; forced = 0; destroyed = false;
  /** Ghi thứ tự: để kiểm "ép giết rồi mới reload". */
  calls: string[] = [];
  on(ev: string, fn: (...a: never[]) => void): this { const l = this.h.get(ev) ?? []; l.push(fn); this.h.set(ev, l); return this; }
  emit(ev: string, ...a: unknown[]) { for (const f of this.h.get(ev) ?? []) (f as (...x: unknown[]) => void)(...a); }
  reload() { this.reloads++; this.calls.push("reload"); }
  forcefullyCrashRenderer() { this.forced++; this.calls.push("force"); }
  isDestroyed() { return this.destroyed; }
  gone(reason = "crashed", exitCode = 1) { this.emit("render-process-gone", {}, { reason, exitCode }); }
}

let dir: string, log: RotatingLog;
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(10_000_000); dir = mkdtempSync(join(tmpdir(), "ai-recover-r-")); log = new RotatingLog(dir); });
afterEach(() => { vi.useRealTimers(); rmSync(dir, { recursive: true, force: true }); });
const logText = () => (existsSync(log.file) ? readFileSync(log.file, "utf8") : "");
const attach = (wc: FakeWc, o: Partial<Parameters<typeof attachRendererRecovery>[1]> = {}) => attachRendererRecovery(wc, { name: "island", log, ...o });

describe("planRendererCrash / CrashLoopGuard", () => {
  it("mặc định 250 → 500 → 1000 ms rồi bỏ cuộc (mọi lần tải lại hẹn < 2 s)", () => {
    const gd = new CrashLoopGuard();
    expect(gd.onCrash(0)).toEqual({ action: "reload", delayMs: 250 });
    expect(gd.onCrash(100)).toEqual({ action: "reload", delayMs: 500 });
    expect(gd.onCrash(200)).toEqual({ action: "reload", delayMs: 1000 });
    expect(gd.onCrash(300)).toEqual({ action: "give-up" });
    gd.reset();
    expect(gd.onCrash(400)).toEqual({ action: "reload", delayMs: 250 });
  });
  it("[thuộc tính] độ trễ không giảm, không âm; trong cửa sổ không bao giờ quá `max` lần reload liên tiếp", async () => {
    await forAll(g.array(g.int(0, 30_000), 0, 40), (gaps) => {
      let t = 0, hist: number[] = [], reloads = 0, last = 0;
      for (const gap of gaps) {
        t += gap;
        const before = hist.filter((x) => t - x < DEFAULT_RENDERER_POLICY.windowMs).length;
        const p = planRendererCrash(hist, t, DEFAULT_RENDERER_POLICY);
        hist = p.history;
        if (p.action === "reload") { reloads++; if (p.delayMs < last && before > 0) return false; last = p.delayMs; if (before >= DEFAULT_RENDERER_POLICY.max) return false; }
        else if (before < DEFAULT_RENDERER_POLICY.max) return false;
      }
      return reloads >= 0;
    }, { seed: SEED, name: "kế hoạch tải lại" });
  });
});

describe("attachRendererRecovery", () => {
  it("render-process-gone: gọi before, tải lại sau trễ 250 ms, ghi log (đã che) và báo trạng thái", () => {
    const wc = new FakeWc(), before = vi.fn(), states: RendererRecoveryState[] = [];
    attach(wc, { before, onState: (s) => states.push(s) });
    wc.gone("crashed", -2147483645);
    expect(before).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(249); expect(wc.reloads).toBe(0);
    vi.advanceTimersByTime(1); expect(wc.reloads).toBe(1);
    wc.emit("did-finish-load");
    expect(states).toEqual([{ phase: "recovering", reason: "crashed", delayMs: 250 }, { phase: "recovered", reason: "crashed", ms: 250 }]);
    expect(logText()).toContain('renderer "island" dừng: crashed');
    expect(logText()).toContain("đã tạo lại sau 250 ms");
  });
  it("clean-exit: không tải lại", () => {
    const wc = new FakeWc(); attach(wc);
    wc.gone("clean-exit", 0); vi.advanceTimersByTime(10_000);
    expect(wc.reloads).toBe(0);
  });
  it("hai sự kiện dừng liên tiếp trong lúc đang hẹn: chỉ tải lại MỘT lần, chỉ tính MỘT lần vào bộ chống vòng lặp", () => {
    const wc = new FakeWc(), guard = new CrashLoopGuard(); const spy = vi.spyOn(guard, "onCrash");
    attach(wc, { guard });
    wc.gone(); wc.gone("killed"); vi.advanceTimersByTime(5000);
    expect(wc.reloads).toBe(1); expect(spy).toHaveBeenCalledTimes(1);
  });
  it("unresponsive: chờ 500 ms nếu không tự hồi thì ép giết rồi tải lại; tổng ≤ 750 ms kể từ sự kiện, thứ tự force → reload", () => {
    const wc = new FakeWc(), states: RendererRecoveryState[] = []; attach(wc, { onState: (s) => states.push(s) });
    wc.emit("unresponsive");
    vi.advanceTimersByTime(499); expect(wc.forced).toBe(0);
    vi.advanceTimersByTime(1); expect(wc.forced).toBe(1);
    vi.advanceTimersByTime(249); expect(wc.reloads).toBe(0);
    vi.advanceTimersByTime(1); expect(wc.reloads).toBe(1);
    expect(wc.calls).toEqual(["force", "reload"]);
    // render-process-gone do chính ta ép giết gây ra: KHÔNG tính thêm, KHÔNG tải đôi
    wc.gone("killed"); vi.advanceTimersByTime(5000);
    expect(wc.reloads).toBe(1);
    expect(states[0]).toEqual({ phase: "recovering", reason: "unresponsive", delayMs: 250 });
  });
  it("unresponsive rồi tự hồi (responsive) trong 500 ms: không ép, không tải lại", () => {
    const wc = new FakeWc(); attach(wc);
    wc.emit("unresponsive"); vi.advanceTimersByTime(300); wc.emit("responsive"); vi.advanceTimersByTime(10_000);
    expect(wc.forced).toBe(0); expect(wc.reloads).toBe(0);
    expect(logText()).toContain("đã phản hồi lại");
  });
  it("unresponsive lặp lại nhiều lần khi đang chờ: chỉ một hẹn", () => {
    const wc = new FakeWc(); attach(wc);
    for (let i = 0; i < 5; i++) { wc.emit("unresponsive"); vi.advanceTimersByTime(50); }
    vi.advanceTimersByTime(5000);
    expect(wc.forced).toBe(1); expect(wc.reloads).toBe(1);
  });
  it("chết hẳn khi đang chờ ép (render-process-gone tới trước): hủy hẹn ép, không giết nhầm renderer mới", () => {
    const wc = new FakeWc(); attach(wc);
    wc.emit("unresponsive"); vi.advanceTimersByTime(200);
    wc.gone("crashed"); vi.advanceTimersByTime(250); wc.emit("did-finish-load");
    vi.advanceTimersByTime(5000);
    expect(wc.forced).toBe(0); expect(wc.reloads).toBe(1);
  });
  it("đối tượng không có forcefullyCrashRenderer: vẫn tải lại", () => {
    const wc = new FakeWc(); (wc as { forcefullyCrashRenderer?: unknown }).forcefullyCrashRenderer = undefined; attach(wc);
    wc.emit("unresponsive"); vi.advanceTimersByTime(800);
    expect(wc.reloads).toBe(1);
  });
  it("cửa sổ đã bị hủy: không reload, không ném", () => {
    const wc = new FakeWc(); attach(wc);
    wc.gone(); wc.destroyed = true;
    expect(() => vi.advanceTimersByTime(5000)).not.toThrow();
    expect(wc.reloads).toBe(0);
  });
  it("chết dồn dập: 3 lần tải lại (250/500/1000), lần thứ 4 bỏ cuộc + onGiveUp, nghỉ 60 s rồi tự thử lại MỘT lần", () => {
    const wc = new FakeWc(), giveUp = vi.fn(), states: RendererRecoveryState[] = [];
    attach(wc, { onGiveUp: giveUp, onState: (s) => states.push(s) });
    const delays: number[] = [];
    for (let k = 0; k < 3; k++) { wc.gone(); const t0 = Date.now(); while (wc.reloads === k) vi.advanceTimersByTime(10); delays.push(Date.now() - t0); wc.emit("did-finish-load"); }
    expect(delays).toEqual([250, 500, 1000]);
    expect(delays.every((d) => d < 2000)).toBe(true);
    wc.gone();
    expect(giveUp).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toEqual({ phase: "given-up", retryInMs: 60_000 });
    vi.advanceTimersByTime(30_000); expect(wc.reloads).toBe(3);
    wc.gone(); // trong lúc nghỉ: không tính thêm
    expect(giveUp).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000 + 10); // đủ 60 s: nửa mở
    expect(wc.reloads).toBe(3);
    vi.advanceTimersByTime(300);
    expect(wc.reloads).toBe(4);
    expect(logText()).toContain("thử lại sau 60 s");
  });
  it("cooldownMs=0: bỏ cuộc là bỏ hẳn (hành vi cũ)", () => {
    const wc = new FakeWc(); attach(wc, { cooldownMs: 0 });
    for (let k = 0; k < 4; k++) { wc.gone(); vi.advanceTimersByTime(1500); }
    vi.advanceTimersByTime(600_000);
    expect(wc.reloads).toBe(3);
  });
  it("lệnh reload ném lỗi / onState ném lỗi không làm sập", () => {
    const wc = new FakeWc(); wc.reload = () => { throw new Error("hủy giữa chừng"); };
    attach(wc, { onState: () => { throw new Error("người nghe hỏng"); } });
    wc.gone();
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow();
    expect(logText()).toContain("reload lỗi");
  });
  it("[thuộc tính] chuỗi sự kiện ngẫu nhiên: không bao giờ ném, số reload ≤ số sự cố, không reload khi đã hủy", async () => {
    type Ev = "gone" | "killed" | "clean" | "unresp" | "resp" | "load" | "adv" | "adv-long";
    await forAll(g.array(g.oneOf<Ev>("gone", "killed", "clean", "unresp", "resp", "load", "adv", "adv", "adv-long"), 0, 60), (evs) => {
      const wc = new FakeWc(); attachRendererRecovery(wc, { name: "p", log: new RotatingLog(dir, { name: "prop.log" }) });
      let incidents = 0;
      for (const e of evs) {
        if (e === "gone" || e === "killed") { wc.gone(e === "gone" ? "crashed" : "killed"); incidents++; }
        else if (e === "unresp") { wc.emit("unresponsive"); incidents++; }
        else if (e === "clean") wc.gone("clean-exit", 0);
        else if (e === "resp") wc.emit("responsive");
        else if (e === "load") wc.emit("did-finish-load");
        else vi.advanceTimersByTime(e === "adv" ? 300 : 70_000);
      }
      vi.advanceTimersByTime(130_000);
      return wc.reloads <= incidents + 1 && wc.forced <= incidents;
    }, { seed: SEED + 1, runs: 200, name: "recovery chuỗi sự kiện" });
  });
});
