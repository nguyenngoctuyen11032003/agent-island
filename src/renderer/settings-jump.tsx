import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { currentSec } from "./settings-model";
import { scrollToSec } from "./settings-tabs/sec";

interface Item { id: string; label: string }
const same = (a: Item[], b: Item[]) => a.length === b.length && a.every((x, i) => x.id === b[i]!.id && x.label === b[i]!.label);
const marksOf = (el: HTMLElement): Item[] => [...el.querySelectorAll<HTMLElement>("[data-sec]")].map((x) => ({ id: x.dataset.sec ?? "", label: x.dataset.label ?? "" })).filter((x) => x.id && x.label);

/**
 * Thanh nhảy cố định trong trang (dạng `.seg`): tự liệt kê các mốc `sec()` đang có trong vùng trang, bấm là cuộn tới mục.
 * Chỉ hiện khi trang có từ 2 mốc trở lên. Đọc DOM (MutationObserver) nên không phụ thuộc cách tab vẽ nội dung.
 * Nút sáng là mục ĐANG XEM: đọc vị trí vài mốc tối đa một lần mỗi khung hình khi cuộn, chỉ vẽ lại khi đổi mục.
 */
export function JumpBar({ pane, page, label }: { pane: React.RefObject<HTMLElement | null>; page: string; label: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState("");
  /** Đang cuộn vì vừa bấm nút: giữ nút đó sáng, không nháy qua các mục ở giữa. Thả khi người dùng tự cuộn. */
  const held = useRef(false);
  // Đổi trang: thanh của trang mới có TRƯỚC khung hình đầu (không vẽ trang rồi mới đẩy xuống). Lần dựng đầu `pane` chưa gắn ref
  // (ref của cha gắn sau layout effect của con) nên effect bên dưới vẫn lo.
  useLayoutEffect(() => {
    const el = pane.current;
    if (!el) return;
    const next = marksOf(el);
    setItems((prev) => (same(prev, next) ? prev : next));
  }, [pane, page]);
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const read = () => {
      const next = marksOf(el);
      setItems((prev) => (same(prev, next) ? prev : next));
    };
    read();
    setActive("");
    const mo = new MutationObserver(read);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [pane, page]);
  const many = items.length > 1;
  useEffect(() => {
    const el = pane.current;
    if (!el || !many) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      if (held.current) return;
      const base = el.getBoundingClientRect().top;
      const bar = el.querySelector<HTMLElement>(".pane-top")?.offsetHeight ?? 0;
      const marks = [...el.querySelectorAll<HTMLElement>("[data-sec]")].map((x) => ({ id: x.dataset.sec ?? "", top: x.getBoundingClientRect().top - base }));
      setActive(currentSec(marks, bar + el.clientHeight * 0.12, el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2));
    };
    const on = () => { raf ||= requestAnimationFrame(read); };
    const release = () => { held.current = false; };
    const FREE = ["wheel", "pointerdown", "keydown"] as const;
    on();
    el.addEventListener("scroll", on, { passive: true });
    for (const e of FREE) el.addEventListener(e, release, { passive: true });
    return () => { cancelAnimationFrame(raf); held.current = false; el.removeEventListener("scroll", on); for (const e of FREE) el.removeEventListener(e, release); };
  }, [pane, page, many]);
  if (!many) return null;
  return (
    <div className="seg jump-bar" role="group" aria-label={label}>
      {items.map((x) => (
        <button key={x.id} type="button" data-t={x.label} className={active === x.id ? "on" : ""} aria-pressed={active === x.id}
          onClick={() => { held.current = true; setActive(x.id); if (pane.current) scrollToSec(pane.current, x.id); }}>{x.label}</button>
      ))}
    </div>
  );
}
