import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { fitHeight, scrollToReveal, visibleWindow } from "./virtual";

export interface VirtualListHandle { reveal(index: number): void; toTop(): void; focus(): void }

/**
 * Danh sách ảo hóa chiều cao hàng cố định (role="listbox"): chỉ dựng hàng trong khung nhìn + overscan.
 * Hàng là role="option" có id ổn định để aria-activedescendant trỏ tới; aria-setsize/posinset cho trình đọc màn hình
 * biết tổng số dù phần lớn hàng không nằm trong DOM.
 */
export const VirtualList = forwardRef<VirtualListHandle, {
  count: number;
  rowHeight: number;
  label: string;
  activeId?: string;
  overscan?: number;
  onNearEnd?(): void;
  onKeyDown?(e: React.KeyboardEvent<HTMLDivElement>): void;
  renderRow(index: number, style: React.CSSProperties): React.ReactNode;
}>(function VirtualList({ count, rowHeight, label, activeId, overscan = 4, onNearEnd, onKeyDown, renderRow }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [vh, setVh] = useState(320);
  const raf = useRef(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setVh(el.clientHeight);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setVh(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // Danh sách chiếm đúng chỗ còn lại của khung island: phần trên/dưới (thẻ mã OTP, thanh thao tác, chữ phóng to…) đổi thì tính lại.
  const active = useRef(activeId);
  active.current = activeId;
  useLayoutEffect(() => {
    const el = box.current, page = el?.parentElement, outer = el?.closest<HTMLElement>(".expanded > .scroll"), frame = outer?.parentElement;
    if (!el || !page || !outer || !frame) return;
    const fit = () => {
      const pad = getComputedStyle(outer), chrome = frame.offsetHeight - outer.clientHeight;
      const h = fitHeight({ avail: parseFloat(getComputedStyle(frame).maxHeight) - chrome, others: page.offsetHeight - el.offsetHeight + parseFloat(pad.paddingTop) + parseFloat(pad.paddingBottom), rowHeight });
      if (h === null || el.style.height === `${h}px`) return;
      el.style.height = `${h}px`;
      const row = active.current ? document.getElementById(active.current) : null; // khung ngắn lại: hàng đang chọn vẫn phải thấy
      if (row) el.scrollTop = scrollToReveal({ scrollTop: el.scrollTop, viewportHeight: el.clientHeight, rowHeight, index: Math.round(row.offsetTop / rowHeight) });
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(page); ro.observe(outer);
    return () => ro.disconnect();
  }, [rowHeight]);

  const onScroll = useCallback(() => {
    // Gộp theo khung hình: cuộn nhanh không dựng lại nhiều hơn một lần mỗi frame.
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const el = box.current;
      if (!el) return;
      setScrollTop(el.scrollTop);
      if (onNearEnd && el.scrollTop + el.clientHeight >= el.scrollHeight - rowHeight * 6) onNearEnd();
    });
  }, [onNearEnd, rowHeight]);

  useImperativeHandle(ref, () => ({
    reveal(index) {
      const el = box.current;
      if (!el) return;
      const top = scrollToReveal({ scrollTop: el.scrollTop, viewportHeight: el.clientHeight, rowHeight, index });
      if (top !== el.scrollTop) { el.scrollTop = top; setScrollTop(top); }
    },
    toTop() { const el = box.current; if (el) { el.scrollTop = 0; setScrollTop(0); } },
    focus() { box.current?.focus({ preventScroll: true }); },
  }), [rowHeight]);

  const w = visibleWindow({ scrollTop, viewportHeight: vh, rowHeight, count, overscan });
  const rows: React.ReactNode[] = [];
  for (let i = w.start; i < w.end; i++) rows.push(renderRow(i, { position: "absolute", top: i * rowHeight, left: 0, right: 0, height: rowHeight }));

  return (
    <div ref={box} className="inb-scroll" style={{ maxHeight: w.totalHeight }} role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={activeId} onScroll={onScroll} onKeyDown={onKeyDown}>
      <div className="inb-spacer" style={{ height: w.totalHeight }}>{rows}</div>
    </div>
  );
});
