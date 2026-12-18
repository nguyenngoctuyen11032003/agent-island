import { describe, expect, it } from "vitest";
import { DEFAULT_ISLAND_CONFIG as D, MAX_HOLDS, checkInvariants, createIslandState, transition, type IslandEvent, type IslandState } from "../../src/core/island-state";

/** Nơi gọi giả tối giản: bộ hẹn giả, kiểm bất biến sau mỗi bước, trả về cặp (trước, sau) của mỗi sự kiện. */
class Sim {
  state: IslandState;
  now = 1000;
  timers = new Map<string, number>();
  log: Array<{ ev: IslandEvent; prev: IslandState; next: IslandState }> = [];
  constructor() { this.state = createIslandState(this.now); }
  send(ev: IslandEvent) {
    const prev = this.state;
    const r = transition(prev, ev, this.now);
    this.state = r.state;
    for (const e of r.effects) { if (e.type === "arm-timer") this.timers.set(e.id, this.now + e.ms); if (e.type === "cancel-timer") this.timers.delete(e.id); }
    const bad = checkInvariants(this.state);
    if (bad) throw new Error(`Vi phạm bất biến sau ${JSON.stringify(ev)}: ${bad}`);
    this.log.push({ ev, prev, next: this.state });
  }
  advance(ms: number) {
    const target = this.now + ms;
    for (;;) {
      let next: [string, number] | undefined;
      for (const [id, at] of this.timers) if (at <= target && (!next || at < next[1])) next = [id, at];
      if (!next) break;
      this.now = Math.max(this.now, next[1]); this.timers.delete(next[0]);
      this.send({ type: "timeout", id: next[0] });
    }
    this.now = target;
  }
}
const open = (s: Sim) => { s.send({ type: "pointer-enter" }); s.advance(D.enterDelayMs + 1); expect(s.state.open).not.toBeNull(); };
const isOpen = (s: Sim) => s.state.open !== null;

describe("island-state + hold: tình huống chính", () => {
  it("Live đang chạy, chuột rời, mất focus, chờ hàng giờ: island KHÔNG tự thu", () => {
    const s = new Sim();
    open(s);
    s.send({ type: "hold", key: "live" });
    s.send({ type: "pointer-out" }); s.send({ type: "blur" });
    s.advance(D.leaveDelayMs + 1);
    expect(isOpen(s)).toBe(true);
    s.advance(D.watchdogMs * 3); s.advance(D.focusIdleMs * 2); s.advance(10 * 3_600_000);
    expect(isOpen(s)).toBe(true);
  });
  it("hết Live (release) thì thu như bình thường, không đột ngột ngay giây đầu", () => {
    const s = new Sim();
    open(s);
    s.send({ type: "hold", key: "live" });
    s.send({ type: "pointer-out" });
    s.advance(60_000);
    s.send({ type: "release", key: "live" });
    expect(isOpen(s)).toBe(true);
    s.advance(D.leaveDelayMs + 1);
    expect(isOpen(s)).toBe(false);
  });
  it("thông báo mức 2 (bung ngắn) khi đang giữ: không bị đóng bởi hẹn notice; thả hold thì hẹn lại để không kẹt", () => {
    const s = new Sim();
    s.send({ type: "hold", key: "live" });
    s.send({ type: "activity", key: "n", priority: 2, persistent: false, ttlMs: 60_000 });
    expect(s.state.open).toBe("notice");
    s.advance(D.noticeMs + 1);
    expect(s.state.open).toBe("notice");
    s.send({ type: "release" });
    s.advance(D.noticeMs + 1);
    expect(isOpen(s)).toBe(false);
  });
  it("Esc / phím tắt là chủ ý: vẫn đóng được dù đang giữ", () => {
    const s = new Sim();
    open(s); s.send({ type: "hold", key: "live" }); s.send({ type: "esc" });
    expect(isOpen(s)).toBe(false);
    s.send({ type: "pointer-leave" }); s.send({ type: "release" });
    open(s); s.send({ type: "hotkey-toggle" });
    expect(isOpen(s)).toBe(false);
  });
  it("hold idempotent, có trần MAX_HOLDS, release không khóa thả hết (lỗi/hệ thống buộc dừng)", () => {
    const s = new Sim();
    s.send({ type: "hold", key: "a" }); s.send({ type: "hold", key: "a" });
    expect(s.state.holds).toEqual(["a"]);
    for (let i = 0; i < MAX_HOLDS + 10; i++) s.send({ type: "hold", key: "k" + i });
    expect(s.state.holds.length).toBeLessThanOrEqual(MAX_HOLDS);
    s.send({ type: "release" });
    expect(s.state.holds).toEqual([]);
  });
});

function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const EXPLICIT_CLOSE = new Set(["esc", "hotkey-toggle", "pin", "fullscreen-on"]);

describe("island-state + hold: test thuộc tính (seed cố định)", () => {
  const gen = (r: () => number): IslandEvent => {
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    const k = r();
    if (k < 0.28) return pick<IslandEvent>([{ type: "pointer-enter" }, { type: "pointer-leave" }, { type: "pointer-out" }, { type: "pointer-move" }, { type: "click" }]);
    if (k < 0.36) return pick<IslandEvent>([{ type: "esc" }, { type: "hotkey-toggle" }, { type: "pin" }, { type: "unpin" }, { type: "fullscreen-on" }, { type: "fullscreen-off" }]);
    if (k < 0.5) return { type: "activity", key: pick(["a", "b"]), priority: pick([1, 2, 3, 4] as const), persistent: r() < 0.5, ...(r() < 0.4 ? { ttlMs: 500 + Math.floor(r() * 20_000) } : {}) };
    if (k < 0.7) return { type: "hold", key: pick(["live", "reply", "draft"]) };
    if (k < 0.82) return r() < 0.3 ? { type: "release" } : { type: "release", key: pick(["live", "reply", "draft"]) };
    if (k < 0.92) return pick<IslandEvent>([{ type: "blur" }, { type: "focus" }, { type: "heartbeat" }, { type: "display-change" }, { type: "drag-start" }, { type: "drag-end" }]);
    return { type: "timeout" };
  };
  const adv = (r: () => number) => (r() < 0.6 ? Math.floor(r() * 2000) : r() < 0.9 ? Math.floor(r() * 60_000) : 3_600_000 + Math.floor(r() * 7_200_000));
  const SEEDS = Array.from({ length: 150 }, (_, i) => 77 + i * 104729);

  it("còn hold ở cả trước và sau ⇒ island đang mở chỉ đóng vì Esc/phím tắt/ghim/toàn màn hình, KHÔNG BAO GIỜ vì hẹn giờ/chuột/watchdog/notice", () => {
    let closes = 0;
    for (const seed of SEEDS) {
      const r = mulberry32(seed);
      const s = new Sim();
      for (let i = 0; i < 90; i++) { s.send(gen(r)); s.advance(adv(r)); }
      for (const { ev, prev, next } of s.log) {
        if (prev.open !== null && next.open === null && prev.holds.length > 0 && next.holds.length > 0) {
          closes++;
          expect(EXPLICIT_CLOSE.has(ev.type), `seed ${seed}: ${JSON.stringify(ev)} đóng island khi đang giữ ${JSON.stringify(prev.holds)}`).toBe(true);
        }
      }
    }
    expect(closes).toBeGreaterThanOrEqual(0);
  });
  it("hold luôn nhả được: sau release (không khóa) và đủ thời gian thì không kẹt mở, dù trước đó giữ hàng giờ", () => {
    const QUIET = D.focusIdleMs + D.watchdogMs + D.leaveDelayMs + D.transientTtlMs + D.noticeMs + 5000;
    for (const seed of SEEDS) {
      const r = mulberry32(seed * 3);
      const s = new Sim();
      for (let i = 0; i < 60; i++) { s.send(gen(r)); s.advance(adv(r)); }
      s.send({ type: "release" }); s.send({ type: "pointer-out" });
      s.advance(QUIET);
      expect(s.state.holds).toEqual([]);
      if (!s.state.pinned) expect(isOpen(s), `seed ${seed}: mode=${s.state.mode}`).toBe(false);
    }
  });
});
