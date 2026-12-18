import {
  ORB_WINDOW, anchorBounds, dragRect, nearestDisplay, orbCenter, parseAnchor, pickOrbDisplay, snapAnchor, snapFrames,
  type OrbAnchor, type OrbDisplay, type OrbPoint, type OrbRect,
} from "../../core/orb-geometry";
import { sameRect } from "../../core/placement";

/**
 * Cửa sổ island ở chế độ orb (ux-smart-ui). KHÔNG import electron lúc chạy: nhận `screen`/cửa sổ/bộ hẹn giờ qua giao diện nhỏ để test bằng mock.
 *
 * Renderer điều phối (chỉ nó biết khi nào hoạt ảnh xong, tức lúc cửa sổ được phép đổi cỡ mà không nháy):
 *   enter(anchor) → cửa sổ thu về ORB_WINDOW × ORB_WINDOW dính một cạnh vùng làm việc.
 *   dragStart()/drop() → main bám con trỏ bằng vòng hẹn giờ CHỈ trong lúc kéo (không có timer khi nhàn rỗi), thả thì trượt vào cạnh/góc gần nhất.
 *   leave() → trả cửa sổ về vị trí island theo Cài đặt (placement controller).
 *   reapply() → màn hình cắm/rút/đổi DPI: đặt lại theo neo (màn hình biến mất thì sang màn hình gần nhất).
 */
export interface OrbDisplayLike { id: number; bounds: OrbRect; workArea: OrbRect; scaleFactor: number }
export interface OrbScreenLike {
  getAllDisplays(): OrbDisplayLike[];
  getPrimaryDisplay(): { id: number };
  getCursorScreenPoint(): OrbPoint;
}
export interface OrbWindowLike {
  isDestroyed(): boolean;
  getBounds(): OrbRect;
  setBounds(b: OrbRect): void;
}

export interface OrbWindowDeps {
  screen: OrbScreenLike;
  getWindow(): OrbWindowLike | null | undefined;
  /** Trả cửa sổ về vị trí island (placement.refresh()). */
  restoreIsland(): void;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(h: unknown): void;
  /** Chu kỳ khung khi kéo/trượt (ms). */
  frameMs?: number;
  /** Thời gian trượt vào cạnh (ms). */
  snapMs?: number;
  /** Kéo quá lâu (nhả chuột bị mất) thì tự thả. */
  maxDragMs?: number;
  now?(): number;
  log?(m: string): void;
  size?: number;
}

export type OrbEnter = { ok: true; anchor: OrbAnchor; bounds: OrbRect } | { ok: false; error: "no-window" | "no-display" };
export type OrbDrop = { ok: true; anchor: OrbAnchor; bounds: OrbRect } | { ok: false };

export interface OrbWindowController {
  /** Cửa sổ đang ở chế độ orb: placement controller KHÔNG được đặt lại cỡ island. */
  readonly active: boolean;
  readonly dragging: boolean;
  enter(rawAnchor?: unknown): OrbEnter;
  leave(): { ok: boolean };
  dragStart(): { ok: boolean };
  drop(): OrbDrop;
  reapply(): OrbRect | null;
  anchor(): OrbAnchor | null;
  stop(): void;
}

export function toOrbDisplays(screen: OrbScreenLike): OrbDisplay[] {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => ({ id: d.id, bounds: { ...d.bounds }, workArea: { ...d.workArea }, scaleFactor: d.scaleFactor, primary: d.id === primary }));
}

export function createOrbWindowController(deps: OrbWindowDeps): OrbWindowController {
  const size = deps.size ?? ORB_WINDOW;
  const frameMs = deps.frameMs ?? 16;
  const snapMs = deps.snapMs ?? 180;
  const maxDragMs = deps.maxDragMs ?? 60_000;
  const set = deps.setTimer ?? ((fn, ms) => setInterval(fn, ms));
  const clear = deps.clearTimer ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
  const now = deps.now ?? (() => Date.now());

  let active = false;
  let cur: OrbAnchor | null = null;
  let timer: unknown = null;
  let dragging = false;
  let grab: OrbPoint = { x: 0, y: 0 };
  let dragStartedAt = 0;
  let lastDrag: OrbRect | null = null;

  const win = () => { const w = deps.getWindow(); return w && !w.isDestroyed() ? w : null; };
  const stopTimer = () => { if (timer !== null) { clear(timer); timer = null; } };
  const displays = () => toOrbDisplays(deps.screen);

  /** setBounds đúng một lần; nếu Windows co giãn cửa sổ (đổi DPI giữa hai màn hình) thì sửa thêm đúng một lần. */
  const place = (w: OrbWindowLike, r: OrbRect) => {
    if (sameRect(w.getBounds(), r)) return;
    w.setBounds(r);
    const n = w.getBounds();
    if (Math.abs(n.width - r.width) > 1 || Math.abs(n.height - r.height) > 1) w.setBounds(r);
  };

  const finishDrag = () => { dragging = false; lastDrag = null; stopTimer(); };

  const api: OrbWindowController = {
    get active() { return active; },
    get dragging() { return dragging; },
    anchor: () => (cur ? { ...cur } : null),
    enter(raw) {
      const w = win();
      if (!w) return { ok: false, error: "no-window" };
      const ds = displays();
      const want = parseAnchor(raw);
      // Neo trỏ tới màn hình đã rút → màn hình gần cửa sổ hiện tại nhất.
      const d = pickOrbDisplay(ds, want.display, orbCenter(w.getBounds()));
      if (!d) return { ok: false, error: "no-display" };
      const a: OrbAnchor = { edge: want.edge, t: want.t, display: d.id };
      const b = anchorBounds(a, d, size);
      finishDrag();
      place(w, b);
      active = true; cur = a;
      return { ok: true, anchor: { ...a }, bounds: b };
    },
    leave() {
      finishDrag();
      if (!active) return { ok: true };
      active = false;
      try { deps.restoreIsland(); } catch (e) { deps.log?.(`[orb] restoreIsland: ${(e as Error).message}`); return { ok: false }; }
      return { ok: true };
    },
    dragStart() {
      const w = win();
      if (!active || !w) return { ok: false };
      finishDrag();
      const c = deps.screen.getCursorScreenPoint(), b = w.getBounds();
      grab = { x: c.x - b.x, y: c.y - b.y };
      dragging = true; dragStartedAt = now();
      const tick = () => {
        const ww = win();
        if (!ww || !dragging) { finishDrag(); return; }
        if (now() - dragStartedAt > maxDragMs) { api.drop(); return; }
        const r = dragRect(deps.screen.getCursorScreenPoint(), grab, { width: size, height: size }, displays());
        if (!lastDrag || lastDrag.x !== r.x || lastDrag.y !== r.y) { ww.setBounds(r); lastDrag = r; }
      };
      timer = set(tick, frameMs);
      return { ok: true };
    },
    drop() {
      const w = win();
      if (!active || !w) { finishDrag(); return { ok: false }; }
      finishDrag();
      const from = w.getBounds();
      const ds = displays();
      const c = orbCenter(from);
      const d = nearestDisplay(ds, c);
      if (!d) return { ok: false };
      const a = snapAnchor(c, d, size);
      const to = anchorBounds(a, d, size);
      cur = a;
      const n = Math.max(1, Math.round(snapMs / frameMs));
      const frames = snapFrames(from, to, n);
      let i = 0;
      timer = set(() => {
        const ww = win();
        if (!ww || !active) { stopTimer(); return; }
        const f = frames[i++];
        if (f) ww.setBounds(f);
        if (i >= frames.length) { stopTimer(); place(ww, to); }
      }, frameMs);
      return { ok: true, anchor: { ...a }, bounds: to };
    },
    reapply() {
      const w = win();
      if (!active || !w || !cur) return null;
      if (dragging) return null;
      const ds = displays();
      const d = pickOrbDisplay(ds, cur.display, orbCenter(w.getBounds()));
      if (!d) return null;
      cur = { ...cur, display: d.id };
      const b = anchorBounds(cur, d, size);
      place(w, b);
      return b;
    },
    stop() { finishDrag(); active = false; },
  };
  return api;
}
