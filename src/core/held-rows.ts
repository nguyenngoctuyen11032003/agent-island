/**
 * Số hàng phiên trên trang chủ của island (hàm thuần). Chốt ở lần đầu có phiên rồi giữ nguyên tới khi trang đóng:
 * dock nằm ngay dưới danh sách, số hàng đổi là mọi nút dock xê dịch dưới con trỏ. Phiên dư hiện thành "+N" ở đầu thẻ.
 */
export const HOME_MAX_ROWS = 4;

export function heldRows(held: number, count: number, max = HOME_MAX_ROWS): number {
  return held > 0 ? held : Math.min(count, max);
}

export interface HeldRow<T> { item: T; /** Đã biến mất khỏi dữ liệu thật: vẫn giữ chỗ (vẽ ẩn). */ gone: boolean }

/**
 * AG-06: đang trỏ/focus vào danh sách thì hàng không đổi chỗ (nút nhảy không được thành của phiên khác). `held` = các mục đang thấy
 * (null = không giữ): mục cũ đứng yên với dữ liệu mới, mục biến mất giữ chỗ, mục mới nối cuối.
 */
export function heldOrder<T>(held: readonly T[] | null, live: readonly T[], id: (x: T) => string): HeldRow<T>[] {
  if (!held) return live.map((item) => ({ item, gone: false }));
  const now = new Map(live.map((x) => [id(x), x]));
  const out = held.map((x) => { const v = now.get(id(x)); return v ? { item: v, gone: false } : { item: x, gone: true }; });
  const had = new Set(held.map(id));
  for (const item of live) if (!had.has(id(item))) out.push({ item, gone: false });
  return out;
}

/**
 * Khối nằm TRÊN thứ đang được trỏ (thẻ quyền, cảnh báo): giữ nguyên thành phần đang thấy, mục mới chờ tới khi con trỏ rời.
 * Một mục đã thấy biến mất (bạn vừa quyết định, hoặc trả lời ở nơi khác) thì lấy bản thật. `held` = null: không giữ.
 */
export function keepWhileHeld<T extends { id: number | string }>(held: readonly T[] | null, live: readonly T[]): readonly T[] {
  if (!held) return live;
  const now = new Map(live.map((x) => [x.id, x]));
  if (!held.every((x) => now.has(x.id))) return live;
  const out = held.map((x) => now.get(x.id)!);
  return out.every((x, i) => x === held[i]) ? held : out;
}
