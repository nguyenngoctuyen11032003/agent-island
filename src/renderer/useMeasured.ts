import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

/** Phần tối thiểu của một phần tử mà phép đo cần (để test được không cần trình duyệt). */
export interface MeasureBox {
  offsetTop: number;
  offsetHeight: number;
  offsetParent: unknown;
  scrollHeight: number;
  clientHeight: number;
  children: ArrayLike<MeasureBox>;
}
export interface MeasureEnv {
  /** position đã tính của phần tử con (absolute/fixed thì không chiếm chỗ trong luồng). */
  position(k: MeasureBox): string;
  /** padding-bottom + border-bottom của khung (px). */
  bottomInset(el: MeasureBox): number;
  /** Phần tử .scroll là con trực tiếp (nếu có). */
  scroll(el: MeasureBox): MeasureBox | null;
}

/**
 * Chiều cao tự nhiên của khung mở rộng = đáy của con cuối cùng trong luồng + lề dưới + phần cuộn còn ẩn.
 * Tính theo offsetTop/offsetHeight (bố cục), KHÔNG theo scrollHeight của khung: scrollHeight tính cả phần tràn do transform,
 * mà lúc FLIP dock bị dịch xuống (translateY) để bám mép đang thấy. Đo trúng lúc đó thì chiều cao bị phồng, FLIP xong transform
 * gỡ đi nhưng hộp không đổi cỡ nên không có lần đo lại: island kẹt ở cỡ to, để một khoảng đen dưới dock (đo thật: 84–258 px).
 */
export function naturalHeight(el: MeasureBox, env: MeasureEnv): number {
  let bottom = -1;
  for (let i = 0; i < el.children.length; i++) {
    const k = el.children[i];
    if (!k) continue;
    if (k.offsetParent !== el) { bottom = -1; break; } // khung không phải gốc định vị: không suy ra được, dùng cách cũ
    const p = env.position(k);
    if (p === "absolute" || p === "fixed") continue;
    bottom = Math.max(bottom, k.offsetTop + k.offsetHeight);
  }
  const sc = env.scroll(el);
  const hidden = sc ? Math.max(0, sc.scrollHeight - sc.clientHeight) : 0;
  if (bottom < 0) return sc ? el.scrollHeight - sc.clientHeight + sc.scrollHeight : el.scrollHeight;
  return Math.ceil(bottom + env.bottomInset(el) + hidden);
}

const domEnv: MeasureEnv = {
  position: (k) => getComputedStyle(k as unknown as Element).position,
  bottomInset: (el) => { const cs = getComputedStyle(el as unknown as Element); return (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderBottomWidth) || 0); },
  scroll: (el) => (el as unknown as HTMLElement).querySelector<HTMLElement>(":scope > .scroll") as unknown as MeasureBox | null,
};

/**
 * Theo dõi mọi thứ làm đổi chiều cao tự nhiên: khung, từng con của `.scroll` (con mới thay khung chờ được theo dõi tiếp) và con
 * trực tiếp của khung (toast, dải gợi ý). Trả hàm hủy.
 */
export function watchSizes(el: HTMLElement, measure: () => void, RO: typeof ResizeObserver = ResizeObserver, MO: typeof MutationObserver = MutationObserver): () => void {
  const ro = new RO(measure);
  ro.observe(el);
  const sc = el.querySelector<HTMLElement>(":scope > .scroll");
  let kids: Element[] = [];
  const track = () => {
    const next = sc ? (Array.from(sc.children) as Element[]) : [];
    for (const k of kids) if (!next.includes(k)) ro.unobserve(k);
    for (const k of next) if (!kids.includes(k)) ro.observe(k);
    kids = next;
  };
  const mo = new MO(() => { track(); measure(); });
  mo.observe(el, { childList: true });
  if (sc) mo.observe(sc, { childList: true });
  track();
  return () => { ro.disconnect(); mo.disconnect(); };
}

/**
 * Báo chiều cao mới, chỉ khi thật sự đổi. Lần đầu (`first`, trong layout effect) React tự vẽ lại trước khi hiện; các lần sau phải vẽ lại NGAY (`sync`):
 * dock nằm cuối luồng nội dung nên nội dung vừa cao/thấp đi là dock nhảy theo, và nếu để React hẹn sang lượt sau thì trình duyệt kịp hiện một khung hình
 * dock lệch 57-312 px (hoặc khuất hẳn) ở mỗi lần đổi tab, thêm/bớt hàng. Máy càng yếu khung hình đó càng kéo dài.
 */
export function heightReporter(cb: (h: number) => void, sync: (run: () => void) => void): (h: number, first?: boolean) => void {
  let last = -1;
  return (h, first = false) => {
    if (h === last) return;
    last = h;
    if (first) cb(h); else sync(() => cb(h));
  };
}

/** Dấu hiệu trang còn đang tải: khung chờ của nhóm tab nạp chậm, Skeleton của hệ thiết kế, hoặc phần tử tự khai báo. */
const LOADING = ":scope > .scroll :is(.tab-skel, .ai-skel, [data-loading])";
/** Chờ dữ liệu của trang mới tối đa bấy lâu (ms); tải lâu hơn thì khung co về đúng khung chờ. */
export const LOAD_HOLD_MS = 400;

/** Phần của khung bung mà PageHold cần (để test không cần trình duyệt). */
export interface HoldBox { style: { minHeight: string }; querySelector(q: string): unknown }

/**
 * Trang vừa mở còn đang tải dữ liệu thì thấp hơn trang cũ: khung co lại rồi vài chục ms sau lại phình ra, mỗi lần đổi tab là một cái nhún
 * (đo thật: 410 → 304 → 458). Giữ khung ở chiều cao cũ tới khi hết khung chờ thì chỉ còn một chuyển động, đi thẳng tới cỡ cuối.
 */
export class PageHold {
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private el: HoldBox, private onExpire: () => void) {}
  /** Vừa đổi trang; `frameH` = chiều cao khung đang có. */
  swap(frameH: number): void {
    this.release();
    if (!(frameH > 0) || !this.el.querySelector(LOADING)) return;
    this.el.style.minHeight = `${frameH}px`;
    this.timer = setTimeout(() => { this.release(); this.onExpire(); }, LOAD_HOLD_MS);
  }
  /** Gọi trước mỗi lần đo: dữ liệu đã tới thì thôi giữ. */
  check(): void { if (this.timer && !this.el.querySelector(LOADING)) this.release(); }
  release(): void { if (!this.timer) return; clearTimeout(this.timer); this.timer = null; this.el.style.minHeight = ""; }
}

/** `page` đổi = nội dung vừa sang trang khác (xem PageHold). */
export function useMeasured(cb: (h: number) => void, page = "") {
  const ref = useRef<HTMLDivElement>(null);
  const hold = useRef<PageHold | null>(null);
  const shown = useRef(page);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Chiều cao tự nhiên = nội dung + phần cuộn còn ẩn. Đo chiều cao khung không thôi sẽ bị bó theo chiều cao
    // island hiện tại, khiến island phải "đuổi theo" từng khung hình (mở chậm ~0,5 s, hai nhịp).
    const report = heightReporter(cb, flushSync);
    const natural = () => naturalHeight(el as unknown as MeasureBox, domEnv);
    const measure = () => { hold.current?.check(); report(natural()); };
    hold.current = new PageHold(el, measure);
    const off = watchSizes(el, measure);
    // Hiệu ứng vào trang (translateY) xong không đổi cỡ hộp nào: đo lại một lần cho chắc.
    el.addEventListener("animationend", measure);
    report(natural(), true);
    return () => { off(); hold.current?.release(); hold.current = null; el.removeEventListener("animationend", measure); };
  }, [cb]);
  useLayoutEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    hold.current?.swap(ref.current?.closest<HTMLElement>(".iv-frame")?.offsetHeight ?? 0);
  }, [page]);
  return ref;
}
