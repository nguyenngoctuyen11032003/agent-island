/**
 * Vùng chuột của island (hàm thuần). Vào và ra dùng hai hình chữ nhật khác nhau (hysteresis, A1-03):
 *  - Vào: mở tới mép trên màn hình (khoảng marginTop phía trên island cũng tính, theo định luật Fitts), nới 4 px ba cạnh còn lại.
 *  - Ra: rộng hơn (nới thêm), để chuột lệch vài px khi đang dùng không làm island thu nhầm.
 */
export interface HitRect { left: number; right: number; top: number; bottom: number }
export const HIT_ENTER_PAD = 4;
export const HIT_EXIT_PAD = 14;

export function insideIsland(r: HitRect, x: number, y: number, wasInside: boolean): boolean {
  const pad = wasInside ? HIT_EXIT_PAD : HIT_ENTER_PAD;
  // Cạnh trên: luôn mở tới mép màn hình (y < top vẫn là "trong"); các cạnh khác nới theo pad.
  return x >= r.left - pad && x <= r.right + pad && y <= r.bottom + pad;
}
