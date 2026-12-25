// Vòng vẽ của lớp phủ: chỉ chạy khi có chuột đủ gần hoặc còn thứ đang tan. Không đụng DOM.
import { inRects, nearest, nearestBody, type VenomPoint, type VenomRect } from "../../core/venom-geometry";
import { VENOM, type VenomScene } from "../../core/venom-scene";
import { VENOM_ORB, VENOM_PILL, createVenom, type VenomSim } from "../../core/venom-sim";

export interface LoopHost {
  raf(cb: (ms: number) => void): number;
  cancel(id: number): void;
  rand(): number;
  clear(r: VenomRect): void;
  paint(sim: VenomSim, scene: VenomScene): void;
  size(): VenomRect;
}
export interface VenomLoop { scene(s: VenomScene): void; cursor(p: VenomPoint | null): void; readonly running: boolean; dispose(): void }

const MIN_GAP = 15;

export function createVenomLoop(host: LoopHost): VenomLoop {
  let scene: VenomScene | null = null;
  let cursor: VenomPoint | null = null;
  let kind: VenomScene["kind"] = "pill";
  let sim = createVenom(VENOM_PILL, () => host.rand());
  let frame: number | null = null;
  let last: number | null = null;
  let drawn: VenomRect | null = null;
  /** ms chuột đã đứng yên, tính theo thời gian khung hình */
  let still = 0;

  const usable = () => !!scene?.active && !!cursor && !inRects(scene.avoid, cursor);
  const erase = () => { if (drawn) host.clear(drawn); drawn = null; };

  function wake() {
    if (frame !== null || !scene) return;
    const b = cursor && scene.bodies[nearestBody(scene.bodies, cursor)];
    const near = usable() && !!b && nearest(b, cursor!).dist < VENOM.sense;
    if (!near && sim.atRest()) return;
    frame = host.raf(tick);
  }

  function tick(ms: number) {
    frame = null;
    if (!scene) return;
    if (last !== null && ms - last < MIN_GAP) { frame = host.raf(tick); return; }
    const dt = last === null ? VENOM.frameMs / 1000 : (ms - last) / 1000;
    last = ms;
    if (scene.kind !== kind && sim.atRest()) {
      kind = scene.kind;
      sim = createVenom(kind === "orb" ? VENOM_ORB : VENOM_PILL, () => host.rand());
    }
    const body = scene.bodies[cursor ? nearestBody(scene.bodies, cursor) : 0];
    erase();
    if (!body) { last = null; return; }
    sim.step({ dt, t: ms / 1000, body, cursor, live: usable(), room: host.size() });
    if (sim.atRest()) { last = null; return; }
    host.paint(sim, scene);
    drawn = sim.bounds();
    still += dt * 1000;
    // chuột đứng yên lâu: giữ nguyên hình, ngừng vẽ cho tới khi chuột động đậy
    if (still >= VENOM.stillMs && (sim.phase === "grab" || sim.phase === "seek")) { last = null; return; }
    frame = host.raf(tick);
  }

  /** Không còn thân (đảo ẩn, máy khóa): bỏ luôn sợi và gai đang tan. */
  function reset() {
    if (frame !== null) host.cancel(frame);
    frame = null; last = null;
    erase();
    sim = createVenom(kind === "orb" ? VENOM_ORB : VENOM_PILL, () => host.rand());
  }

  return {
    get running() { return frame !== null; },
    scene(s) { scene = s; still = 0; if (!s.bodies.length) reset(); else wake(); },
    cursor(p) {
      const moved = !p || !cursor || Math.abs(p.x - cursor.x) >= 1 || Math.abs(p.y - cursor.y) >= 1;
      cursor = p;
      if (!moved) return;
      still = 0;
      wake();
    },
    dispose() { if (frame !== null) host.cancel(frame); frame = null; scene = null; },
  };
}
