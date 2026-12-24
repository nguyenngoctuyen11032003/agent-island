/**
 * Bấm tab ở dock sang trang THẤP hơn thì khung co lại, dock tụt lên khỏi con trỏ đang đứng yên, chuột thành "ở ngoài" và island
 * (mở bằng cú bấm hay rê chuột) tự thu. Giữ chiều cao đang có (.expanded[data-tab-hold]) tới khi con trỏ rời island hoặc đổi tab lần nữa.
 * Không import React: để test được không cần trình duyệt.
 */

/** Chuột rời bấy lâu mới nhả. Dài hơn HOVER_CLOSE_MS / SOFT_CLOSE_MS: island sắp thu thì thu nguyên cỡ, không co một nhịp rồi mới thu. */
export const TAB_HOLD_RELEASE_MS = 600;

export class TabHold {
  private tab: string | null = null;
  private inside = true;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private onChange: (h: number) => void) {}
  /** Cú bấm chuột vào một tab ở dock: `next` = trang sắp hiện, `h` = chiều cao khung bung đang có. */
  start = (next: string, h: number): void => {
    this.tab = next;
    this.onChange(h);
    this.pointer(this.inside);
  };
  /** Trang đang chọn đổi bằng bất kỳ đường nào: khác trang đã giữ thì thôi giữ. */
  view(tab: string): void { if (this.tab !== null && tab !== this.tab) this.release(); }
  /** Con trỏ trên island hay không (theo vùng hit của App, kể cả khi main báo pointer-out). */
  pointer(inside: boolean): void {
    this.inside = inside;
    this.cancel();
    if (!inside && this.tab !== null) this.timer = setTimeout(() => this.release(), TAB_HOLD_RELEASE_MS);
  }
  release(): void {
    this.cancel();
    if (this.tab === null) return;
    this.tab = null;
    this.onChange(0);
  }
  private cancel(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; }
}

/** Trần chiều cao khung khi đang giữ: trang mới có trần thấp hơn (Trợ lý cỡ thường) vẫn được cao bằng mức đang giữ, không quá `max`. */
export const heldCap = (cap: number, held: number, max: number): number => Math.max(cap, Math.min(held, max));
