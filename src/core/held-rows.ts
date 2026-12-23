/**
 * Số hàng phiên trên trang chủ của island (hàm thuần). Chốt ở lần đầu có phiên rồi giữ nguyên tới khi trang đóng:
 * dock nằm ngay dưới danh sách, số hàng đổi là mọi nút dock xê dịch dưới con trỏ. Phiên dư hiện thành "+N" ở đầu thẻ.
 */
export const HOME_MAX_ROWS = 4;

export function heldRows(held: number, count: number, max = HOME_MAX_ROWS): number {
  return held > 0 ? held : Math.min(count, max);
}
