/** Chọn góc đặt overlay: mặc định góc trên-phải vùng làm việc; nếu hành động sắp nhấp/di chuột vào gần overlay thì chuyển sang góc khác. THUẦN. */
export interface Rect { x: number; y: number; width: number; height: number }
export type Corner = "top-right" | "bottom-right" | "bottom-left" | "top-left";
export const OVERLAY_MARGIN = 12;
export const AVOID_PAD = 32;
/** Kích thước cửa sổ overlay (DIP, cỡ chữ 100%). Cửa sổ trong suốt BẰNG ĐÚNG thẻ: không chừa lề, không bóng đổ (bóng bị cắt ở mép sẽ thành khung đen).
 *  `ask` là thẻ duyệt có ô xem trước; thẻ không có ô xem trước thấp hơn 40 (main/cu/overlay.ts cộng thêm theo nội dung). */
export const OVERLAY_WIDTH = 320;
export const OVERLAY_HEIGHT = { hidden: 0, pill: 64, stopped: 48, paused: 52, propose: 80, ask: 200 } as const;
const ORDER: readonly Corner[] = ["top-right", "bottom-right", "bottom-left", "top-left"];

export function cornerRect(area: Rect, size: { width: number; height: number }, corner: Corner, margin = OVERLAY_MARGIN): Rect {
  const x = corner.endsWith("right") ? area.x + area.width - size.width - margin : area.x + margin;
  const y = corner.startsWith("top") ? area.y + margin : area.y + area.height - size.height - margin;
  return { x: Math.round(x), y: Math.round(y), width: size.width, height: size.height };
}

const hits = (r: Rect, p: { x: number; y: number }, pad: number) => p.x >= r.x - pad && p.x < r.x + r.width + pad && p.y >= r.y - pad && p.y < r.y + r.height + pad;

/** `avoid`: điểm (toạ độ cùng hệ với `area`) sắp được thao tác. Trả vị trí + góc; không bao giờ chồng lên `avoid` nếu còn góc trống. */
export function placeOverlay(area: Rect, size: { width: number; height: number }, current: Corner, avoid?: { x: number; y: number } | null): { rect: Rect; corner: Corner } {
  const cur = cornerRect(area, size, current);
  if (!avoid || !hits(cur, avoid, AVOID_PAD)) return { rect: cur, corner: current };
  for (const c of ORDER) {
    if (c === current) continue;
    const r = cornerRect(area, size, c);
    if (!hits(r, avoid, AVOID_PAD)) return { rect: r, corner: c };
  }
  return { rect: cur, corner: current };
}

/** Cỡ chữ càng lớn thì thẻ càng phải rộng/cao (không thì chữ bị cắt); giới hạn trong 90% vùng làm việc. */
export function scaledSize(base: { width: number; height: number }, scale: number, area: { width: number; height: number }): { width: number; height: number } {
  const f = Number.isFinite(scale) ? Math.min(2, Math.max(1, scale)) : 1;
  return { width: Math.min(Math.round(base.width * f), Math.floor(area.width * 0.9)), height: Math.min(Math.round(base.height * f), Math.floor(area.height * 0.9)) };
}

/** Một màn hình ở hai hệ toạ độ: pixel VẬT LÝ (helper/executor) và DIP (Electron: cửa sổ overlay, workArea). */
export interface DisplayMap { phys: Rect; dip: Rect }

/** Màn hình chứa điểm VẬT LÝ; ngoài mọi màn → màn gần nhất; không có màn → null. */
export function displayAtPhys(p: { x: number; y: number }, displays: readonly DisplayMap[]): DisplayMap | null {
  let best: DisplayMap | null = null, bd = Infinity;
  for (const d of displays) {
    const dx = Math.max(d.phys.x - p.x, 0, p.x - (d.phys.x + d.phys.width - 1)), dy = Math.max(d.phys.y - p.y, 0, p.y - (d.phys.y + d.phys.height - 1));
    const k = Math.hypot(dx, dy);
    if (k < bd) { best = d; bd = k; }
  }
  return best;
}

/**
 * Pixel vật lý trên desktop ảo → DIP của Electron (D-F4). `overlay.avoid` nhận pixel vật lý từ executor nhưng cửa sổ/workArea tính bằng DIP:
 * ở DPI ≠ 100% phải quy đổi (theo tỉ lệ rộng/cao của CHÍNH màn hình chứa điểm), nếu không overlay không né điểm sắp nhấp. Ngoài mọi màn hình → màn gần nhất.
 */
export function physicalToDip(p: { x: number; y: number }, displays: readonly DisplayMap[]): { x: number; y: number } {
  const best = displayAtPhys(p, displays);
  if (!best) return { x: p.x, y: p.y };
  const sx = best.phys.width > 0 ? best.dip.width / best.phys.width : 1, sy = best.phys.height > 0 ? best.dip.height / best.phys.height : 1;
  return { x: best.dip.x + (p.x - best.phys.x) * sx, y: best.dip.y + (p.y - best.phys.y) * sy };
}
