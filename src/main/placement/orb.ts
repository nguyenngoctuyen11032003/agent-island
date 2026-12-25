import {
  ORB_WINDOW, anchorBounds, chatRect, chatWindow, dragRect, nearestDisplay, orbBoxOf, orbCenter, parseAnchor, pickOrbDisplay, snapAnchor, snapFrames,
  type OrbAnchor, type OrbDisplay, type OrbPoint, type OrbRect, type OrbRoom, type OrbSide,
} from "../../core/orb-geometry";
import { sameRect } from "../../core/placement";

/**
 * Cửa sổ island ở chế độ orb (ux-smart-ui). KHÔNG import electron lúc chạy: nhận `screen`/cửa sổ/bộ hẹn giờ qua giao diện nhỏ để test bằng mock.
 *
 * Renderer điều phối (chỉ nó biết khi nào hoạt ảnh xong, tức lúc cửa sổ được phép đổi cỡ mà không nháy):
 *   enter(anchor) → cửa sổ thu về ORB_WINDOW × ORB_WINDOW dính một cạnh vùng làm việc.
 *   dragStart()/drop() → main bám con trỏ bằng vòng hẹn giờ CHỈ trong lúc kéo (không có timer khi nhàn rỗi), thả thì trượt vào cạnh/góc gần nhất.
 *   enter(anchor, { chat: true }) → như trên nhưng cửa sổ lớn ra ORB_CHAT_W × ORB_CHAT_H (màn hình thấp thì thấp hơn) quanh quả cầu để chứa viên trạng thái và khung chữ; Orb đứng nguyên chỗ cũ.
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
  /** Cửa sổ trò chuyện vừa đứng yên ở chỗ mới (sau cú trượt, đổi màn hình): renderer đặt lại khung chữ đúng lúc này. */
  onSpot?(s: { side: OrbSide; room: OrbRoom }): void;
  size?: number;
}

export type OrbEnter = { ok: true; anchor: OrbAnchor; bounds: OrbRect; /** Phía có khung chữ và chỗ hai bên (chỉ khi chat). */ side?: OrbSide; room?: OrbRoom } | { ok: false; error: "no-window" | "no-display" };
export type OrbDrop = { ok: true; anchor: OrbAnchor; bounds: OrbRect; side?: OrbSide; room?: OrbRoom } | { ok: false };
export interface OrbEnterOpts { chat?: boolean }

export interface OrbWindowController {
  /** Cửa sổ đang ở chế độ orb: placement controller KHÔNG được đặt lại cỡ island. */
  readonly active: boolean;
  readonly dragging: boolean;
  enter(rawAnchor?: unknown, opts?: OrbEnterOpts): OrbEnter;
  /** Phía có bong bóng khi đang ở chế độ chat (null: không chat). */
  readonly chatSide: OrbSide | null;
  leave(): { ok: boolean };
  dragStart(): { ok: boolean };
  drop(): OrbDrop;
  reapply(): OrbRect | null;
  /** Người dùng đổi "Màn hình hiển thị" lúc Orb đang hiện: chuyển Orb sang màn đó (giữ cạnh và vị trí dọc theo cạnh). */
  moveTo(displayId: number): void;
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
  let chat: OrbSide | null = null;
  /** Renderer còn giữ neo ở màn cũ: enter() đổi hộ, rồi renderer lưu neo mới nhận được. */
  let pin: { from: number; to: number } | null = null;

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

  const spot = (c: { side: OrbSide; room: OrbRoom }) => { chat = c.side; try { deps.onSpot?.({ side: c.side, room: c.room }); } catch (e) { deps.log?.(`[orb] onSpot: ${(e as Error).message}`); } };
  const finishDrag = () => { dragging = false; lastDrag = null; stopTimer(); };

  const api: OrbWindowController = {
    get active() { return active; },
    get dragging() { return dragging; },
    get chatSide() { return chat; },
    anchor: () => (cur ? { ...cur } : null),
    enter(raw, opts) {
      const w = win();
      if (!w) return { ok: false, error: "no-window" };
      const ds = displays();
      const want = parseAnchor(raw);
      if (pin && want.display === pin.from) want.display = pin.to;
      // Neo trỏ tới màn hình đã rút → màn hình gần cửa sổ hiện tại nhất.
      const d = pickOrbDisplay(ds, want.display, orbCenter(w.getBounds()));
      if (!d) return { ok: false, error: "no-display" };
      const a: OrbAnchor = { edge: want.edge, t: want.t, display: d.id };
      const base = anchorBounds(a, d, size);
      finishDrag();
      const c = opts?.chat === true ? chatRect(base, d.workArea) : null;
      const b = c ? c.rect : base;
      place(w, b);
      active = true; cur = a; chat = c ? c.side : null;
      return c ? { ok: true, anchor: { ...a }, bounds: b, side: c.side, room: c.room } : { ok: true, anchor: { ...a }, bounds: b };
    },
    leave() {
      finishDrag();
      chat = null;
      if (!active) return { ok: true };
      active = false;
      try { deps.restoreIsland(); } catch (e) { deps.log?.(`[orb] restoreIsland: ${(e as Error).message}`); return { ok: false }; }
      return { ok: true };
    },
    dragStart() {
      const w = win();
      if (!active || !w) return { ok: false };
      finishDrag();
      const c = deps.screen.getCursorScreenPoint(), b = orbBoxOf(w.getBounds(), chat, size);
      grab = { x: c.x - b.x, y: c.y - b.y };
      const height = w.getBounds().height; // đang kéo không đổi cỡ cửa sổ; thả ra mới tính lại theo chỗ mới
      dragging = true; dragStartedAt = now();
      const tick = () => {
        const ww = win();
        if (!ww || !dragging) { finishDrag(); return; }
        if (now() - dragStartedAt > maxDragMs) { api.drop(); return; }
        // Kẹp theo HỘP ORB, không theo cửa sổ trò chuyện lớn: quả cầu phải kéo được tới mọi mép màn hình.
        const box = dragRect(deps.screen.getCursorScreenPoint(), grab, { width: size, height: size }, displays());
        const r = chat ? chatWindow(box, chat, height) : box;
        if (!lastDrag || lastDrag.x !== r.x || lastDrag.y !== r.y) { ww.setBounds(r); lastDrag = r; }
      };
      timer = set(tick, frameMs);
      return { ok: true };
    },
    drop() {
      const w = win();
      if (!active || !w) { finishDrag(); return { ok: false }; }
      finishDrag();
      pin = null; // người dùng tự kéo: nơi thả là nơi mới
      const from = w.getBounds();
      const ds = displays();
      const c = orbCenter(chat ? orbBoxOf(from, chat, size) : from);
      const d = nearestDisplay(ds, c);
      if (!d) return { ok: false };
      const a = snapAnchor(c, d, size);
      const base = anchorBounds(a, d, size);
      const cr = chat ? chatRect(base, d.workArea, chat) : null;
      const to = cr ? cr.rect : base;
      // Trượt với bố cục cũ (quả cầu đứng yên trong cửa sổ), tới nơi mới đổi phía khung chữ nếu cần. Ngang: nhắm đúng chỗ đã dịch khỏi mép, kẻo quả cầu nhảy sau cú trượt.
      const glide = cr ? { ...chatWindow(base, chat!, from.height), x: cr.rect.x } : base;
      cur = a;
      const n = Math.max(1, Math.round(snapMs / frameMs));
      const frames = snapFrames(from, glide, n);
      let i = 0;
      timer = set(() => {
        const ww = win();
        if (!ww || !active) { stopTimer(); return; }
        const f = frames[i++];
        if (f) ww.setBounds(f);
        if (i >= frames.length) { stopTimer(); place(ww, to); if (cr) spot(cr); }
      }, frameMs);
      return cr ? { ok: true, anchor: { ...a }, bounds: to, side: cr.side, room: cr.room } : { ok: true, anchor: { ...a }, bounds: to };
    },
    reapply() {
      const w = win();
      if (!active || !w || !cur) return null;
      if (dragging) return null;
      stopTimer(); // cú trượt dở nhắm tới chỗ của màn hình cũ
      const ds = displays();
      const d = pickOrbDisplay(ds, cur.display, orbCenter(chat ? orbBoxOf(w.getBounds(), chat, size) : w.getBounds()));
      if (!d) return null;
      cur = { ...cur, display: d.id };
      const base = anchorBounds(cur, d, size);
      const cr = chat ? chatRect(base, d.workArea, chat) : null;
      const b = cr ? cr.rect : base;
      place(w, b);
      if (cr) spot(cr);
      return b;
    },
    moveTo(displayId) {
      if (!active || !cur || cur.display === displayId) return;
      pin = { from: pin?.from ?? cur.display!, to: displayId };
      cur = { ...cur, display: displayId };
      api.reapply();
    },
    stop() { finishDrag(); active = false; chat = null; },
  };
  return api;
}
