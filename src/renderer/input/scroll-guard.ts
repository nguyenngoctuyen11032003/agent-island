/**
 * Cử chỉ vuốt dọc/ngang trên island KHÔNG được giành quyền của danh sách đang cuộn bên trong (ví dụ cuộn hộp thư lên tới đầu
 * rồi quán tính làm island tự thu). `scrollsInside` cho biết một sự kiện wheel có đang làm một vùng cuộn bên trong dịch chuyển
 * không; nếu có thì nó thuộc về vùng cuộn đó, không phải cử chỉ. Duck-typed để test không cần DOM.
 */
export interface ScrollNode {
  parentElement: ScrollNode | null;
  scrollTop: number; scrollLeft: number;
  scrollHeight: number; clientHeight: number;
  scrollWidth: number; clientWidth: number;
}
export interface OverflowOf { (n: ScrollNode): { x: string; y: string } }

const scrollable = (o: string) => o === "auto" || o === "scroll" || o === "overlay";

/** Có vùng cuộn nào, từ `start` đi lên tới (không gồm) `root`, còn cuộn được theo hướng (dx, dy) không? */
export function scrollsInside(start: ScrollNode | null, root: ScrollNode | null, dx: number, dy: number, overflow: OverflowOf): boolean {
  for (let n = start; n && n !== root; n = n.parentElement) {
    const o = overflow(n);
    if (dy !== 0 && scrollable(o.y) && n.scrollHeight > n.clientHeight + 1) {
      if (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0) return true;
    }
    if (dx !== 0 && scrollable(o.x) && n.scrollWidth > n.clientWidth + 1) {
      if (dx > 0 ? n.scrollLeft + n.clientWidth < n.scrollWidth - 1 : n.scrollLeft > 0) return true;
    }
  }
  return false;
}

/** Có vùng cuộn dọc/ngang nào (dù đang ở đầu/cuối) trong đường đi không: dùng cho cảm ứng (chạm vào danh sách = để nó cuộn). */
export function insideScroller(start: ScrollNode | null, root: ScrollNode | null, overflow: OverflowOf): boolean {
  for (let n = start; n && n !== root; n = n.parentElement) {
    const o = overflow(n);
    if ((scrollable(o.y) && n.scrollHeight > n.clientHeight + 1) || (scrollable(o.x) && n.scrollWidth > n.clientWidth + 1)) return true;
  }
  return false;
}
