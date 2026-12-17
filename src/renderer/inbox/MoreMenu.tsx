import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "../icons";

/**
 * Menu "…" cho hành động phụ của một dòng/thẻ (M7, Prompt 11.1: mỗi màn hình MỘT hành động chính nổi bật, phần còn lại vào đây).
 * Bản tối thiểu của vùng ui-inbox, dùng chung cho Hộp thư, Lịch, Thông báo; khi design/ có `MoreMenu` thì thay bằng bản đó (cùng props).
 *
 * Bàn phím: Enter/Space/ArrowDown mở; ArrowUp/Down/Home/End di chuyển; Esc đóng và trả focus; Tab đóng. Nút kích hoạt luôn có
 * aria-label + tooltip và vùng bấm 44 px. Menu mở lệch lên nếu bên dưới không đủ chỗ (island cắt phần tràn khung).
 */
export interface MoreMenuItem {
  id: string;
  label: string;
  /** Tên icon trong icons.tsx. */
  icon?: string;
  /** Phím tắt hiển thị bên phải (chỉ để người dùng biết; việc bắt phím do màn hình lo). */
  shortcut?: string;
  tone?: "danger";
  disabled?: boolean;
  onSelect(): void;
}

/** Ba chấm ngang (icons.tsx chưa có "more"). Cùng lưới 24, nét bo tròn. */
function Dots({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <circle cx="5.5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="18.5" cy="12" r="1.8" />
    </svg>
  );
}

export function MoreMenu({ label, items, placement = "down", align = "end", defaultOpen = false }: {
  label: string; items: readonly MoreMenuItem[]; placement?: "up" | "down"; align?: "start" | "end"; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [flip, setFlip] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const close = (back: boolean) => { setOpen(false); if (back) trigger.current?.focus(); };

  // Click ra ngoài / focus rời menu thì đóng (không cướp focus).
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      const n = e.target as Node;
      if (!menu.current?.contains(n) && !trigger.current?.contains(n)) setOpen(false);
    };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);

  // Đặt lại hướng mở: nếu menu tràn đáy cửa sổ thì mở lên trên.
  useEffect(() => {
    if (!open) { setFlip(false); return; }
    const el = menu.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight || 0;
    if (placement === "down" && vh && r.bottom > vh) setFlip(true);
    else if (placement === "up" && r.top < 0) setFlip(true);
  }, [open, placement]);
  useEffect(() => { if (open && !defaultOpen) refs.current.find((b) => b && !b.disabled)?.focus(); }, [open, defaultOpen]);

  const focusAt = (n: number) => { const list = refs.current.filter((b): b is HTMLButtonElement => !!b && !b.disabled); list[(n + list.length) % list.length]?.focus(); };
  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = refs.current.filter((b): b is HTMLButtonElement => !!b && !b.disabled);
    const i = list.findIndex((b) => b === document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); e.stopPropagation(); focusAt(i + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); focusAt(i - 1); }
    else if (e.key === "Home") { e.preventDefault(); e.stopPropagation(); focusAt(0); }
    else if (e.key === "End") { e.preventDefault(); e.stopPropagation(); focusAt(-1); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === "Tab") close(false);
  };
  const dir = (placement === "up") !== flip ? "up" : "down";

  return (
    <span className="inb-mm">
      <button ref={trigger} type="button" className={`ai-ibtn${open ? " is-active" : ""}`} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        onKeyDown={(e) => { if (e.key === "ArrowDown" && !open) { e.preventDefault(); setOpen(true); } }}>
        <Dots />
      </button>
      {open && (
        <div ref={menu} id={id} role="menu" aria-label={label} className={`inb-mm-list ${dir} ${align}`} onKeyDown={onMenuKey}>
          {items.map((x, i) => (
            <button key={x.id} ref={(el) => { refs.current[i] = el; }} type="button" role="menuitem" disabled={x.disabled} tabIndex={-1} className={`inb-mm-item${x.tone ? ` ${x.tone}` : ""}`}
              onClick={(e) => { e.stopPropagation(); close(true); x.onSelect(); }}>
              {x.icon && <Icon name={x.icon} size={14} />}
              <span className="inb-mm-label">{x.label}</span>
              {x.shortcut && <kbd className="inb-mm-key">{x.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}
