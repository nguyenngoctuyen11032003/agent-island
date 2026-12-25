// Vòng đời lớp phủ Venom và theo dõi chuột ba mức. Không dính Electron để kiểm thử được.
import { VENOM, distToBodies, overlayBounds, sameVenomReport, shift, type VenomReport, type VenomScene } from "../../core/venom-scene";

type Rect = { x: number; y: number; width: number; height: number };
export interface VenomWin { bounds(r: Rect): void; show(): void; hide(): void; scene(s: VenomScene): void; cursor(p: { x: number; y: number } | null): void; destroy(): void; alive(): boolean }
export interface VenomEnv {
  open(): VenomWin | null;
  cursor(): { x: number; y: number };
  /** getContentBounds của đảo; null nếu đảo chết hoặc đang ẩn */
  island(): Rect | null;
  display(r: Rect): Rect | null;
  /** máy khóa hoặc đang ngủ */
  locked(): boolean;
  keepShown: boolean;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
}
export interface VenomController {
  setEnabled(on: boolean): void;
  report(r: VenomReport | null): void;
  refresh(): void;
  dispose(): void;
  readonly tier: "off" | "far" | "near";
}

const HIDE_DELAY = 600;
const same = (a: Rect | null, b: Rect | null) => !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function createVenomController(env: VenomEnv): VenomController {
  let enabled = false;
  let rep: VenomReport | null = null;
  let win: VenomWin | null = null;
  let tier: "off" | "far" | "near" = "off";
  let timer: unknown = null;
  let hideTimer: unknown = null;
  /** vị trí đảo mà cửa sổ phủ đang được đặt theo */
  let placedFor: Rect | null = null;
  let origin = { x: 0, y: 0 };
  let moving: { at: Rect; still: number } | null = null;

  const stopTimer = () => { if (timer !== null) env.clearTimer(timer); timer = null; };
  const stopHide = () => { if (hideTimer !== null) env.clearTimer(hideTimer); hideTimer = null; };
  const live = () => (win && win.alive() ? win : null);

  // báo cáo ở toạ độ trong cửa sổ đảo; cảnh ở toạ độ trong cửa sổ phủ
  const sceneOf = (r: VenomReport, active: boolean): VenomScene => {
    const dx = (placedFor?.x ?? 0) - origin.x, dy = (placedFor?.y ?? 0) - origin.y;
    return { kind: r.kind, color: r.color, active, bodies: r.bodies.map((b) => shift(b, dx, dy)), avoid: r.avoid.map((a) => shift(a, dx, dy)) };
  };

  function destroy() {
    stopTimer(); stopHide();
    live()?.destroy();
    win = null; placedFor = null; moving = null; tier = "off";
  }

  function idle() {
    stopTimer();
    const w = live();
    if (w && tier !== "off" && rep) { w.scene(sceneOf(rep, false)); w.cursor(null); if (!env.keepShown) w.hide(); }
    tier = "off"; moving = null;
  }

  /** Đặt cửa sổ phủ theo thân hiện tại. Trả false nếu không đặt được. */
  function place(r: VenomReport, island: Rect): boolean {
    const d = env.display(island);
    if (!d) return false;
    const box = overlayBounds(r.bodies.map((b) => shift(b, island.x, island.y)), { x: d.x, y: d.y, w: d.width, h: d.height });
    const w = live();
    if (!box || !w) return false;
    origin = { x: box.x, y: box.y };
    w.bounds({ x: box.x, y: box.y, width: box.w, height: box.h });
    placedFor = island;
    return true;
  }

  function arm() {
    stopTimer();
    timer = env.setTimer(tick, tier === "near" ? VENOM.nearMs : VENOM.farMs);
  }

  function tick() {
    timer = null;
    const r = rep, w = live(), island = env.island();
    if (!r || !w || !island || env.locked()) { idle(); return; }
    if (!same(island, placedFor)) {
      const step = tier === "near" ? VENOM.nearMs : VENOM.farMs;
      if (!moving || !same(moving.at, island)) {
        if (!moving) { w.scene(sceneOf(r, false)); w.cursor(null); }
        moving = { at: island, still: 0 };
      } else if ((moving.still += step) >= VENOM.settleMs) {
        moving = null;
        if (place(r, island)) w.scene(sceneOf(r, true));
      }
      arm();
      return;
    }
    moving = null;
    const p = env.cursor(), dist = distToBodies(r.bodies, { x: p.x - island.x, y: p.y - island.y });
    if (tier === "far" && dist < VENOM.nearIn) {
      tier = "near"; stopHide();
      if (!env.keepShown) w.show();
    } else if (tier === "near" && dist > VENOM.nearOut) {
      tier = "far"; w.cursor(null);
      if (!env.keepShown) { stopHide(); hideTimer = env.setTimer(() => { hideTimer = null; live()?.hide(); }, HIDE_DELAY); }
    } else if (tier === "near") {
      w.cursor({ x: p.x - origin.x, y: p.y - origin.y });
    }
    arm();
  }

  function apply() {
    const r = rep, island = env.island();
    if (!enabled) { destroy(); return; }
    if (!r || !r.eligible || !island || env.locked()) { idle(); return; }
    if (!live()) {
      win = env.open();
      if (!win) { tier = "off"; return; }
      placedFor = null;
      if (env.keepShown) win.show();
    }
    if (!place(r, island)) { idle(); return; }
    live()?.scene(sceneOf(r, true));
    moving = null;
    if (tier === "off") { tier = "far"; arm(); }
  }

  return {
    get tier() { return tier; },
    setEnabled(on) { if (on === enabled) return; enabled = on; apply(); },
    report(r) {
      if (sameVenomReport(rep, r)) return;
      if (!r) { idle(); rep = null; return; }
      rep = r;
      if (enabled) apply();
    },
    refresh() { if (enabled) apply(); },
    dispose() { enabled = false; destroy(); },
  };
}
