// Vòng vẽ của lớp phủ: chỉ chạy khi có chuột đủ gần hoặc còn thứ đang tan; nhịp đổi theo việc đang diễn ra. Không đụng DOM.
import { inRects, nearest, nearestBody, type VenomPoint, type VenomRect } from "../../core/venom-geometry";
import { VENOM, type VenomScene } from "../../core/venom-scene";
import { createVenom, type VenomSim, type VenomStep } from "../../core/venom-sim";

export interface LoopHost {
  /** hẹn một khung sau `ms` */
  raf(cb: (ms: number) => void, ms: number): number;
  cancel(id: number): void;
  now(): number;
  rand(): number;
  clear(r: VenomRect): void;
  paint(sim: VenomSim, scene: VenomScene): void;
  size(): VenomRect;
}
export interface VenomLoop { scene(s: VenomScene): void; cursor(p: VenomPoint | null): void; readonly running: boolean; dispose(): void }

const MIN_GAP = 15;

export function createVenomLoop(host: LoopHost, o: { lowEnd?: boolean } = {}): VenomLoop {
  const fastMs = o.lowEnd ? VENOM.slowFastMs : VENOM.fastMs;
  const holdMs = o.lowEnd ? VENOM.slowHoldMs : VENOM.holdMs;
  let scene: VenomScene | null = null;
  let cursor: VenomPoint | null = null;
  let sim = createVenom(() => host.rand());
  let frame: number | null = null;
  let last: number | null = null;
  let drawn: VenomRect | null = null;
  /** ms chuột đã đứng yên, tính theo thời gian khung hình */
  let still = 0;
  let movedAt = 0, fastAt = -Infinity, probedAt = -Infinity;
  /** khoảng chờ của khung đang hẹn */
  let wait = 0;

  const usable = () => !!scene?.active && !!cursor && !inRects(scene.avoid, cursor);
  const erase = () => { if (drawn) host.clear(drawn); drawn = null; };
  const distance = (): number => {
    const b = cursor && scene?.bodies[nearestBody(scene.bodies, cursor)];
    return b ? nearest(b, cursor!).dist : Infinity;
  };

  function wake() {
    if (frame !== null || !scene) return;
    const near = usable() && distance() < VENOM.sense;
    if (!near && sim.atRest()) return;
    frame = host.raf(tick, 0);
  }

  function tick(ms: number) {
    frame = null;
    if (!scene) return;
    if (last !== null && ms - last < MIN_GAP) { frame = host.raf(tick, MIN_GAP - (ms - last)); return; }
    const dt = last === null ? fastMs / 1000 : (ms - last) / 1000;
    last = ms;
    const body = scene.bodies[cursor ? nearestBody(scene.bodies, cursor) : 0];
    erase();
    if (!body) { last = null; return; }
    input.dt = dt; input.t = ms / 1000; input.body = body; input.cursor = cursor; input.live = usable(); input.room = host.size();
    sim.step(input);
    if (sim.atRest()) { last = null; return; }
    host.paint(sim, scene);
    drawn = sim.bounds();
    still += dt * 1000;
    const phase = sim.phase;
    // chuột đứng yên lâu: giữ nguyên hình, ngừng vẽ cho tới khi chuột động đậy
    if (still >= VENOM.stillMs && (phase === "grab" || phase === "seek")) { last = null; return; }
    wait = sim.urgent || ms - fastAt < 150 ? fastMs : holdMs;
    frame = host.raf(tick, wait);
  }
  const input = {} as VenomStep;

  /** Không còn thân (đảo ẩn, máy khóa): bỏ luôn sợi và gợn đang tan. */
  function reset() {
    if (frame !== null) host.cancel(frame);
    frame = null; last = null;
    erase();
    sim = createVenom(() => host.rand());
  }

  /** chuột cử động quanh đảo nhưng chưa đủ gần: thỉnh thoảng nhú vài tua. Không hẹn giờ chờ, nên đứng yên là nghỉ hẳn. */
  function maybeProbe() {
    if (!scene || !usable() || !sim.atRest() || host.now() - probedAt < VENOM.probeGapMs) return;
    const d = distance();
    if (d < VENOM.sense || d >= VENOM.probeIn) return;
    probedAt = host.now();
    sim.probe(scene.bodies[nearestBody(scene.bodies, cursor!)]!);
  }

  return {
    get running() { return frame !== null; },
    scene(s) { scene = s; still = 0; if (!s.bodies.length) reset(); else wake(); },
    cursor(p) {
      const step = p && cursor ? Math.hypot(p.x - cursor.x, p.y - cursor.y) : 0;
      const moved = !p || !cursor || Math.abs(p.x - cursor.x) >= 1 || Math.abs(p.y - cursor.y) >= 1;
      cursor = p;
      if (!moved) return;
      const now = host.now();
      // main hỏi chuột thưa nhất 50 ms: khoảng lâu hơn thế là chuột vừa đứng yên, không tính vào tốc độ
      if (step * 1000 > VENOM.fastPx * Math.min(VENOM.restMs, Math.max(VENOM.nearMs, now - movedAt))) fastAt = now;
      movedAt = now;
      still = 0;
      // chuột vừa nhanh lên mà khung đang hẹn theo nhịp thưa: kéo lại ngay (tick vẫn giữ trần MIN_GAP)
      if (fastAt === now && frame !== null && wait > fastMs) { host.cancel(frame); wait = 0; frame = host.raf(tick, 0); }
      maybeProbe();
      wake();
    },
    dispose() { if (frame !== null) host.cancel(frame); frame = null; scene = null; },
  };
}
