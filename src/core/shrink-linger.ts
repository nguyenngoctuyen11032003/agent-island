/**
 * Khung bung luôn cao ĐÚNG theo nội dung của trang đang xem. Đổi sang trang thấp hơn (hoặc đóng popover, xóa hàng) thì dock tụt lên khỏi
 * con trỏ đang đứng yên, chuột thành "ở ngoài" và island (mở bằng cú bấm hay rê chuột) tự thu. Thay vì giữ khung cao (để lại một khoảng đen),
 * NEO vị trí con trỏ lúc đó: chuột còn đứng quanh điểm neo, hoặc đang đi về phía khung, thì vẫn coi là đang trên island. Đưa chuột đi chỗ khác,
 * hay đã lại gần khung rồi quay ra, là rời hẳn. Vùng này không được vẽ và không chặn cú bấm.
 * Dùng chung cho renderer (sự kiện chuột trong vùng hình dạng) và main (pointer-watch, khi con trỏ ở ngoài vùng đó). Thuần, có test.
 */
import { insideIsland } from "./hit-zone";
import type { ShapeRect } from "./island-shape";

/** Sai số quanh điểm neo và quanh đường đi về khung (px): tay run, không phải cố ý đi chỗ khác. */
export const LINGER_SLACK = 32;

/** Điểm neo (px cửa sổ) và cỡ ĐÍCH của khung lúc neo. */
export interface Leash { x: number; y: number; frame: ShapeRect }

/** Khoảng cách từ điểm tới khung. Phía trên khung tính là 0 (cạnh trên mở tới mép màn hình, xem insideIsland). */
const gap = (r: ShapeRect, x: number, y: number): number => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(0, y - r.bottom));

/** (x, y) có nằm trên đường thẳng đi từ điểm neo tới MỘT chỗ nào đó của khung (nới LINGER_SLACK) không: neo + d·s ∈ khung với s ≥ 1. */
function towards({ x: ax, y: ay, frame }: Leash, x: number, y: number): boolean {
  let lo = 1, hi = Infinity;
  const axes = [[x - ax, frame.left - LINGER_SLACK - ax, frame.right + LINGER_SLACK - ax], [y - ay, -1e6, frame.bottom + LINGER_SLACK - ay]] as const;
  for (const [d, min, max] of axes) {
    if (d === 0) { if (min > 0 || max < 0) return false; continue; }
    lo = Math.max(lo, Math.min(min / d, max / d));
    hi = Math.min(hi, Math.max(min / d, max / d));
  }
  return lo <= hi;
}

export class ShrinkLinger {
  private leash: Leash | null = null;
  /** Lần con trỏ tới gần khung nhất kể từ lúc neo: lùi ra quá LINGER_SLACK là rời. */
  private best = 0;
  constructor(private onChange: (leash: Leash | null) => void = () => {}) {}

  /** Đặt/gỡ điểm neo. Đặt lại đúng điểm và khung cũ thì không làm gì (giữ nguyên mức đã tới gần). */
  set(leash: Leash | null): void {
    const was = this.leash;
    if (!leash) { if (was) { this.leash = null; this.onChange(null); } return; }
    const { x, y, frame: { left, top, right, bottom } } = leash;
    if (was && was.x === x && was.y === y && was.frame.left === left && was.frame.top === top && was.frame.right === right && was.frame.bottom === bottom) return;
    this.leash = { x, y, frame: { left, top, right, bottom } }; // chép thường: DOMRect không qua được IPC
    this.best = gap(this.leash.frame, x, y);
    this.onChange(this.leash);
  }

  /**
   * Khung bung đổi cỡ đích thành `frame`. `pointer` = vị trí con trỏ nếu đang trên island, không thì null.
   * Neo cả khi con trỏ nằm trong cỡ đích: khung còn đang FLIP, phần đang thấy có thể chưa tới nơi (track sẽ gỡ khi tới).
   */
  resize(frame: ShapeRect, pointer: { x: number; y: number } | null): void {
    this.set(pointer ? { x: pointer.x, y: pointer.y, frame } : null);
  }

  /**
   * Mỗi vị trí con trỏ renderer thấy. `frame` = cỡ đích, `onVisible` = phép xét thường trên phần ĐANG THẤY, `animating` = đang FLIP.
   * Trả true nếu điểm neo còn giữ con trỏ lại dù nó ở ngoài phần đang thấy.
   */
  track(frame: ShapeRect, x: number, y: number, onVisible: boolean, animating: boolean): boolean {
    if (!onVisible) return this.keeps(x, y);
    // Thật sự trong khung (đệm vào, không phải đệm ra): phép xét thường lo tiếp.
    if (insideIsland(frame, x, y, false)) this.clear();
    // Trên phần đang thấy nhưng ngoài cỡ đích (dải đệm ra, hoặc dock còn đang trượt): neo theo con trỏ.
    else if (this.leash || animating) this.set({ x, y, frame });
    return false;
  }

  /** Con trỏ ở (x, y) ngoài phần đang thấy: còn được giữ không? Không thì bỏ neo luôn. */
  keeps(x: number, y: number): boolean {
    const l = this.leash;
    if (!l) return false;
    const d = gap(l.frame, x, y);
    if (d <= this.best + LINGER_SLACK && (Math.hypot(x - l.x, y - l.y) <= LINGER_SLACK || towards(l, x, y))) { this.best = Math.min(this.best, d); return true; }
    this.clear();
    return false;
  }

  clear(): void { this.set(null); }
}
