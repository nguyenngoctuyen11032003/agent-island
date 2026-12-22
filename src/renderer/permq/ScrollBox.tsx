import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "../icons";

/** Còn nội dung khuất bên dưới? (chừa 1px cho sai số làm tròn khi phóng màn hình). */
export function hasMoreBelow(el: { scrollHeight: number; clientHeight: number; scrollTop: number }): boolean {
  return el.scrollHeight - el.clientHeight - el.scrollTop > 1;
}

const SCROLL_KEYS = ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "];

/** Khối lệnh/diff cuộn được bằng chuột và bàn phím, kèm dòng báo "còn nữa" khi nội dung bị khuất: không ai bấm Cho phép mà tưởng đã đọc hết. */
export function ScrollBox({ className, label, moreLabel, children }: { className: string; label: string; moreLabel: string; children: ReactNode }) {
  const ref = useRef<HTMLPreElement>(null);
  const [more, setMore] = useState(false);
  const check = () => { if (ref.current) setMore(hasMoreBelow(ref.current)); };
  useEffect(() => {
    check();
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children]);
  const onKeyDown = (e: KeyboardEvent) => { if (SCROLL_KEYS.includes(e.key)) e.stopPropagation(); };
  return (
    <div className="perm-scroll">
      <pre ref={ref} className={className} tabIndex={0} aria-label={label} onScroll={check} onKeyDown={onKeyDown} onClick={(e) => e.stopPropagation()}>{children}</pre>
      {more && <div className="perm-more" role="note"><Icon name="chev" size={12} /> {moreLabel}</div>}
    </div>
  );
}
