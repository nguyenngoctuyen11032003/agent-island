import { useLayoutEffect, useRef } from "react";

export function useMeasured(cb: (h: number) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Chiều cao tự nhiên = khung + phần cuộn còn ẩn. Đo el.scrollHeight không thôi sẽ bị bó theo chiều cao
    // island hiện tại, khiến island phải "đuổi theo" từng khung hình (mở chậm ~0,5 s, hai nhịp).
    const natural = () => {
      const sc = el.querySelector<HTMLElement>(":scope > .scroll");
      return sc ? el.scrollHeight - sc.clientHeight + sc.scrollHeight : el.scrollHeight;
    };
    const ro = new ResizeObserver(() => cb(natural()));
    ro.observe(el);
    const sc = el.querySelector<HTMLElement>(":scope > .scroll");
    const inner = sc?.firstElementChild;
    if (inner) ro.observe(inner);
    const mo = sc ? new MutationObserver(() => cb(natural())) : null;
    mo?.observe(sc!, { childList: true });
    cb(natural());
    return () => { ro.disconnect(); mo?.disconnect(); };
  }, [cb]);
  return ref;
}
