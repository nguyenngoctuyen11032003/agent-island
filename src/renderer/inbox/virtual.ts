// Ảo hóa danh sách chiều cao hàng cố định (tự viết, không thư viện): chỉ dựng các hàng trong khung nhìn + overscan,
// nên 10.000 tin vẫn chỉ có ~15 nút DOM. Test: tests/inbox-ui/virtual.test.ts.

export interface WindowInput { scrollTop: number; viewportHeight: number; rowHeight: number; count: number; overscan: number }
export interface WindowOut { start: number; end: number; offsetTop: number; totalHeight: number }

const num = (x: number, min: number, fallback: number) => (Number.isFinite(x) ? Math.max(min, x) : fallback);

/** Cửa sổ hàng cần dựng [start, end). Đầu vào hỏng (NaN, âm) được kẹp, không ném lỗi. */
export function visibleWindow(p: WindowInput): WindowOut {
  const count = Math.max(0, Math.floor(num(p.count, 0, 0)));
  if (count === 0) return { start: 0, end: 0, offsetTop: 0, totalHeight: 0 };
  const rh = num(p.rowHeight, 1, 1);
  const vh = num(p.viewportHeight, 0, 0);
  const over = Math.floor(num(p.overscan, 0, 0));
  const totalHeight = count * rh;
  const top = Math.min(num(p.scrollTop, 0, 0), Math.max(0, totalHeight - vh));
  const first = Math.min(count - 1, Math.floor(top / rh));
  const visible = Math.max(1, Math.ceil(vh / rh));
  const start = Math.max(0, first - over);
  const end = Math.min(count, first + visible + over);
  return { start, end, offsetTop: start * rh, totalHeight };
}

/** scrollTop mới để hàng index lọt vào khung nhìn (không cuộn nếu đã thấy) — dùng cho J/K. */
export function scrollToReveal(p: { scrollTop: number; viewportHeight: number; rowHeight: number; index: number }): number {
  const top = p.index * p.rowHeight;
  const bottom = top + p.rowHeight;
  if (top < p.scrollTop) return top;
  if (bottom > p.scrollTop + p.viewportHeight) return bottom - p.viewportHeight;
  return p.scrollTop;
}

/** Chiều cao danh sách để cả tab vừa khít khung (không sinh thanh cuộn thứ hai bọc ngoài, chân trang luôn thấy): phần còn lại sau `others`,
 *  ít nhất hai hàng, nhiều nhất `cap`. Số đo hỏng thì null (giữ chiều cao trong CSS). */
export function fitHeight(p: { avail: number; others: number; rowHeight: number; cap?: number }): number | null {
  if (![p.avail, p.others, p.rowHeight].every(Number.isFinite) || p.avail <= 0) return null;
  return Math.round(Math.max(p.rowHeight * 2, Math.min(p.cap ?? 460, Math.floor(p.avail - p.others))));
}
