/** Chọn góc đặt overlay: mặc định góc trên-phải vùng làm việc; nếu hành động sắp nhấp/di chuột vào gần overlay thì chuyển sang góc khác. THUẦN. */
export interface Rect { x: number; y: number; width: number; height: number }
export type Corner = "top-right" | "bottom-right" | "bottom-left" | "top-left";
export const OVERLAY_MARGIN = 12;
export const AVOID_PAD = 32;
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
