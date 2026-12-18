/**
 * Hình học Orb: LÕI THUẦN (không import electron, không đồng hồ). Dùng chung cho renderer (vẽ) và main (đặt cửa sổ).
 * Tọa độ là DIP (đúng như `screen.getAllDisplays()` của Electron).
 *
 * Ở chế độ orb, cửa sổ island thu về hình vuông ORB_WINDOW chỉ bao quanh khối cầu, dính MỘT cạnh vùng làm việc của một màn hình
 * (neo `{ edge, t, display }`). Cửa sổ không bao giờ tràn ra ngoài màn hình (tràn sang màn khác DPI làm Windows co giãn cửa sổ).
 */

/** Đường kính khối cầu nhìn thấy (px). */
export const ORB_BODY = 60;
/** Vùng bấm (≥ 44 px theo tiêu chuẩn vùng chạm). */
export const ORB_HIT = 64;
/** Cạnh cửa sổ ở chế độ orb: đủ chỗ cho quầng sáng và vòng sóng lan ra (ORB_BODY × ORB_RIPPLE_MAX ≤ ORB_WINDOW). */
export const ORB_WINDOW = 104;
/** Vòng sóng lan tối đa (so với đường kính khối cầu). */
export const ORB_RIPPLE_MAX = 1.6;
/** Ngưỡng kéo (px) để phân biệt "kéo" với "bấm". */
export const ORB_DRAG_SLOP = 5;
/** Rê chuột dừng bao lâu (ms) thì bung. */
export const ORB_DWELL_MS = 650;
/** Khoảng đệm quanh vùng bấm khi dò chuột (vào/ra), px. */
export const ORB_HIT_ENTER_PAD = 2;
export const ORB_HIT_EXIT_PAD = 8;
/** Gần góc hơn ngưỡng này (px dọc theo cạnh) thì dính hẳn vào góc. */
export const ORB_CORNER_SNAP = 80;

export type OrbEdge = "top" | "bottom" | "left" | "right";
export const ORB_EDGES: readonly OrbEdge[] = ["top", "bottom", "left", "right"];
/** Neo: dính một cạnh vùng làm việc, `t` ∈ [0,1] dọc theo cạnh (0 = đầu trái/trên), `display` = Display.id (vắng = màn chính). */
export interface OrbAnchor { edge: OrbEdge; t: number; display?: number }
export const DEFAULT_ORB_ANCHOR: OrbAnchor = { edge: "top", t: 0.5 };

export interface OrbRect { x: number; y: number; width: number; height: number }
export interface OrbDisplay { id: number; bounds: OrbRect; workArea: OrbRect; scaleFactor?: number; primary?: boolean }
export interface OrbPoint { x: number; y: number }

const fin = (n: number, d: number) => (Number.isFinite(n) ? n : d);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Đọc neo từ dữ liệu KHÔNG tin cậy (localStorage/IPC): sai dạng → mặc định (trên, giữa); `t` kẹp về [0,1]. */
export function parseAnchor(v: unknown): OrbAnchor {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ...DEFAULT_ORB_ANCHOR };
  const o = v as Record<string, unknown>;
  const edge = typeof o.edge === "string" && (ORB_EDGES as readonly string[]).includes(o.edge) ? (o.edge as OrbEdge) : DEFAULT_ORB_ANCHOR.edge;
  const t = typeof o.t === "number" && Number.isFinite(o.t) ? clamp(o.t, 0, 1) : DEFAULT_ORB_ANCHOR.t;
  const display = typeof o.display === "number" && Number.isInteger(o.display) && o.display >= 0 ? o.display : undefined;
  return display === undefined ? { edge, t } : { edge, t, display };
}

/** Làm tròn một tọa độ theo điểm vật lý của màn hình (gốc `origin`): tránh nhòe ở 125/150/175%. */
export function snapToDevice(v: number, origin: number, scale: number, mode: "round" | "floor" = "round"): number {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return origin + (mode === "floor" ? Math.floor((v - origin) * s + 1e-9) : Math.round((v - origin) * s)) / s;
}

/** Hình chữ nhật cửa sổ ứng với neo trong vùng làm việc `wa` (dính sát cạnh). */
export function anchorBounds(a: OrbAnchor, d: Pick<OrbDisplay, "workArea" | "scaleFactor">, win: number = ORB_WINDOW): OrbRect {
  const wa = d.workArea;
  const w = Math.min(win, wa.width), h = Math.min(win, wa.height);
  const rx = Math.max(0, wa.width - w), ry = Math.max(0, wa.height - h);
  const t = clamp(fin(a.t, 0.5), 0, 1);
  let x: number, y: number;
  switch (a.edge) {
    case "top": x = wa.x + t * rx; y = wa.y; break;
    case "bottom": x = wa.x + t * rx; y = wa.y + ry; break;
    case "left": x = wa.x; y = wa.y + t * ry; break;
    default: x = wa.x + rx; y = wa.y + t * ry; break;
  }
  // Làm tròn theo điểm vật lý nhưng KHÔNG BAO GIỜ vượt vùng làm việc (nửa điểm ảnh tràn xuống thanh tác vụ ở 125%/175%).
  const s = d.scaleFactor ?? 1;
  const fit = (v: number, origin: number, max: number) => { const r = snapToDevice(v, origin, s); return r > origin + max + 1e-9 ? snapToDevice(v, origin, s, "floor") : r; };
  return { x: fit(x, wa.x, rx), y: fit(y, wa.y, ry), width: w, height: h };
}

/** Màn hình theo id (vắng/đã rút → màn hình chứa điểm `near`, rồi màn chính, rồi màn đầu tiên). null nếu không có màn hình nào. */
export function pickOrbDisplay(displays: readonly OrbDisplay[], id: number | undefined, near?: OrbPoint): OrbDisplay | null {
  if (!displays.length) return null;
  const byId = id === undefined ? undefined : displays.find((d) => d.id === id);
  if (byId) return byId;
  if (near) return nearestDisplay(displays, near);
  return displays.find((d) => d.primary) ?? displays[0] ?? null;
}

/** Màn hình gần điểm nhất (điểm nằm trong màn hình thì khoảng cách 0). */
export function nearestDisplay(displays: readonly OrbDisplay[], p: OrbPoint): OrbDisplay | null {
  let best: OrbDisplay | null = null, bd = Infinity;
  for (const d of displays) {
    const b = d.bounds;
    const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.width)), dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.height));
    const dist = dx * dx + dy * dy;
    if (dist < bd) { bd = dist; best = d; }
  }
  return best;
}

/** Neo gần nhất cho một cửa sổ có TÂM ở `center`: dính cạnh gần nhất của vùng làm việc, gần góc (≤ ORB_CORNER_SNAP) thì dính góc. */
export function snapAnchor(center: OrbPoint, d: OrbDisplay, win: number = ORB_WINDOW): OrbAnchor {
  const wa = d.workArea;
  const w = Math.min(win, wa.width), h = Math.min(win, wa.height);
  const rx = Math.max(0, wa.width - w), ry = Math.max(0, wa.height - h);
  const px = clamp(center.x - w / 2, wa.x, wa.x + rx), py = clamp(center.y - h / 2, wa.y, wa.y + ry);
  const dist = { top: py - wa.y, bottom: wa.y + ry - py, left: px - wa.x, right: wa.x + rx - px };
  let edge: OrbEdge = "top";
  for (const e of ORB_EDGES) if (dist[e] < dist[edge]) edge = e;
  const horizontal = edge === "top" || edge === "bottom";
  const range = horizontal ? rx : ry;
  const along = horizontal ? px - wa.x : py - wa.y;
  let t = range > 0 ? clamp(along / range, 0, 1) : 0.5;
  if (range > 0) { if (along <= ORB_CORNER_SNAP) t = 0; else if (range - along <= ORB_CORNER_SNAP) t = 1; }
  return { edge, t: Math.round(t * 10_000) / 10_000, display: d.id };
}

/** Kẹp cửa sổ nằm trọn trong `bounds` (dùng khi kéo: không cho kéo ra khỏi mọi màn hình). */
export function clampRect(r: OrbRect, b: OrbRect): OrbRect {
  return { x: clamp(r.x, b.x, b.x + Math.max(0, b.width - r.width)), y: clamp(r.y, b.y, b.y + Math.max(0, b.height - r.height)), width: r.width, height: r.height };
}

/** Khi kéo: đặt tâm cửa sổ theo con trỏ trừ độ lệch lúc nắm; kẹp theo màn hình gần con trỏ nhất. */
export function dragRect(cursor: OrbPoint, grab: OrbPoint, size: { width: number; height: number }, displays: readonly OrbDisplay[]): OrbRect {
  const want = { x: cursor.x - grab.x, y: cursor.y - grab.y, width: size.width, height: size.height };
  const d = nearestDisplay(displays, cursor);
  return d ? clampRect(want, d.bounds) : want;
}

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp(fin(t, 1), 0, 1), 3);

/** Các khung trung gian của cú trượt vào chỗ dính cạnh (n khung, khung cuối đúng bằng đích). */
export function snapFrames(from: OrbRect, to: OrbRect, n: number): OrbRect[] {
  const count = Math.max(1, Math.round(fin(n, 1)));
  const out: OrbRect[] = [];
  for (let i = 1; i <= count; i++) {
    const k = i === count ? 1 : easeOutCubic(i / count);
    out.push({ x: Math.round(from.x + (to.x - from.x) * k), y: Math.round(from.y + (to.y - from.y) * k), width: to.width, height: to.height });
  }
  return out;
}

/* ---------------------------------------------------------------- Bóng trò chuyện (phím tắt "Trò chuyện với AI") */

/** Bề ngang thêm cho bong bóng phụ đề cạnh Orb (px). Cửa sổ chỉ rộng ra phía có chỗ, cao vẫn ORB_WINDOW. */
export const ORB_CHAT_EXTRA = 248;
/** Bong bóng hẹp hơn mức này thì thử phía bên kia (nếu rộng hơn). */
export const ORB_CHAT_MIN = 168;
export type OrbSide = "left" | "right";

/**
 * Cửa sổ Orb khi có bong bóng phụ đề: hộp orb `base` (ORB_WINDOW vuông, đã dính cạnh) mở rộng NGANG về phía còn nhiều chỗ hơn trong vùng
 * làm việc `wa`, nên Orb đứng nguyên tại chỗ. `side` là phía có bong bóng. Cửa sổ không bao giờ tràn ra ngoài `wa`.
 */
export function chatRect(base: OrbRect, wa: OrbRect, prefer?: OrbSide, extra: number = ORB_CHAT_EXTRA): { rect: OrbRect; side: OrbSide } {
  const room = { right: Math.max(0, wa.x + wa.width - (base.x + base.width)), left: Math.max(0, base.x - wa.x) };
  const ex = Math.max(0, fin(extra, ORB_CHAT_EXTRA));
  let side: OrbSide = prefer ?? (room.right >= room.left ? "right" : "left");
  if (Math.min(ex, room[side]) < ORB_CHAT_MIN && room[side === "right" ? "left" : "right"] > room[side]) side = side === "right" ? "left" : "right";
  const add = Math.min(ex, room[side]);
  const rect: OrbRect = side === "right" ? { x: base.x, y: base.y, width: base.width + add, height: base.height } : { x: base.x - add, y: base.y, width: base.width + add, height: base.height };
  return { rect, side };
}

/** Hộp orb (ORB_WINDOW vuông) nằm trong cửa sổ bong bóng `r` ở phía `side` (side = phía có bong bóng). */
export function orbBoxOf(r: OrbRect, side: OrbSide | null | undefined, size: number = ORB_WINDOW): OrbRect {
  const w = Math.min(size, r.width);
  return { x: side === "left" ? r.x + r.width - w : r.x, y: r.y, width: w, height: r.height };
}

/** Vị trí tâm khối cầu (toạ độ màn hình) của một cửa sổ orb. */
export const orbCenter = (r: OrbRect): OrbPoint => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

/** Chuột có trên Orb không (hình tròn bán kính ORB_HIT/2 + đệm; vào chặt hơn ra: chống nháy ở biên). Tọa độ trong cửa sổ orb. */
export function insideOrb(rect: { left: number; top: number; right: number; bottom: number }, x: number, y: number, wasInside: boolean): boolean {
  const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2;
  const r = Math.max(rect.right - rect.left, rect.bottom - rect.top) / 2 + (wasInside ? ORB_HIT_EXIT_PAD : ORB_HIT_ENTER_PAD);
  return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r;
}
