import { useLayoutEffect, useRef } from "react";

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

export function useMeasured(cb: (h: number) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Chiều cao tự nhiên = nội dung + phần cuộn còn ẩn. Đo chiều cao khung không thôi sẽ bị bó theo chiều cao
    // island hiện tại, khiến island phải "đuổi theo" từng khung hình (mở chậm ~0,5 s, hai nhịp).
    const measure = () => cb(naturalHeight(el as unknown as MeasureBox, domEnv));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const sc = el.querySelector<HTMLElement>(":scope > .scroll");
    const inner = sc?.firstElementChild;
    if (inner) ro.observe(inner);
    const mo = sc ? new MutationObserver(measure) : null;
    mo?.observe(sc!, { childList: true });
    // Hiệu ứng vào trang (translateY) xong không đổi cỡ hộp nào: đo lại một lần cho chắc.
    el.addEventListener("animationend", measure);
    measure();
    return () => { ro.disconnect(); mo?.disconnect(); el.removeEventListener("animationend", measure); };
  }, [cb]);
  return ref;
}
