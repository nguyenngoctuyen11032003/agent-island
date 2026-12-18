import { useEffect, useState } from "react";
import { scrollToSec } from "./settings-tabs/sec";

interface Item { id: string; label: string }
const same = (a: Item[], b: Item[]) => a.length === b.length && a.every((x, i) => x.id === b[i]!.id && x.label === b[i]!.label);

/**
 * Thanh nhảy cố định trong trang (dạng `.seg`): tự liệt kê các mốc `sec()` đang có trong vùng trang, bấm là cuộn tới mục.
 * Chỉ hiện khi trang có từ 2 mốc trở lên. Đọc DOM (MutationObserver) nên không phụ thuộc cách tab vẽ nội dung.
 */
export function JumpBar({ pane, page, label }: { pane: React.RefObject<HTMLElement | null>; page: string; label: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState("");
  useEffect(() => {
    const el = pane.current;
    if (!el) return;
    const read = () => {
      const next = [...el.querySelectorAll<HTMLElement>("[data-sec]")].map((x) => ({ id: x.dataset.sec ?? "", label: x.dataset.label ?? "" })).filter((x) => x.id && x.label);
      setItems((prev) => (same(prev, next) ? prev : next));
    };
    read();
    setActive("");
    const mo = new MutationObserver(read);
    mo.observe(el, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [pane, page]);
  if (items.length < 2) return null;
  return (
    <div className="seg jump-bar" role="group" aria-label={label} style={{ flexWrap: "wrap", maxWidth: "100%" }}>
      {items.map((x) => (
        <button key={x.id} type="button" className={active === x.id ? "on" : ""} aria-pressed={active === x.id}
          onClick={() => { setActive(x.id); if (pane.current) scrollToSec(pane.current, x.id); }}>{x.label}</button>
      ))}
    </div>
  );
}
