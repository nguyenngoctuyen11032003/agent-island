/** Số phiên đã kết thúc hiện ban đầu; phần còn lại mở bằng "Xem thêm" (tránh dựng hàng trăm hàng một lúc). */
export const ENDED_PAGE = 30;

/** Cắt danh sách theo số trang đã mở; `rest` = số hàng còn ẩn. */
export function cutEnded<T>(list: readonly T[], pages: number): { shown: T[]; rest: number } {
  const n = Math.max(1, pages) * ENDED_PAGE;
  return { shown: list.slice(0, n), rest: Math.max(0, list.length - n) };
}
