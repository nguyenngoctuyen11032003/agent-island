import { useEffect, useId, useRef, useState } from "react";
import type { SnoozeChoice } from "../../core/calendar-types";
import { Icon } from "../icons";
import { useTc } from "./i18n";
import { SNOOZE_CHOICES, snoozeKey } from "./m3-model";

/**
 * Hàng lựa chọn hoãn: 1, 5, 10 phút hoặc "nhắc lại khi tôi rảnh". Nằm trong luồng (không nổi tuyệt đối) vì island cắt nội dung
 * tràn khung. Chuẩn menu: mũi tên/Home/End di chuyển, Escape đóng và trả focus.
 */
export function SnoozeChoices({ onPick, onClose, autoFocus = true, extra, compact = false }: { onPick(c: SnoozeChoice): void; onClose(): void; autoFocus?: boolean; compact?: boolean; extra?: { label: string; onPick(): void } }) {
  const { t } = useTc();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  useEffect(() => { if (autoFocus) refs.current[0]?.focus(); }, [autoFocus]);
  const onKey = (e: React.KeyboardEvent) => {
    const i = refs.current.findIndex((b) => b === document.activeElement);
    const total = SNOOZE_CHOICES.length + (extra ? 1 : 0);
    const go = (n: number) => { e.preventDefault(); e.stopPropagation(); refs.current[(n + total) % total]?.focus(); };
    if (e.key === "ArrowRight" || e.key === "ArrowDown") go(i + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") go(i - 1);
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(total - 1);
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
  };
  return (
    <div className="cal-menu" role="menu" aria-label={t("snoozeFor")} onKeyDown={onKey}>
      {SNOOZE_CHOICES.map((c, i) => (
        <button key={String(c)} ref={(el) => { refs.current[i] = el; }} type="button" role="menuitem" tabIndex={i === 0 ? 0 : -1} className="cal-menu-item" onClick={(e) => { e.stopPropagation(); onPick(c); }}>
          {c === "free" && compact ? t("snooze_free_short") : t(snoozeKey(c))}
        </button>
      ))}
      {extra && (
        <button ref={(el) => { refs.current[SNOOZE_CHOICES.length] = el; }} type="button" role="menuitem" tabIndex={-1} className="cal-menu-item alt" onClick={(e) => { e.stopPropagation(); extra.onPick(); }}>
          {extra.label}
        </button>
      )}
    </div>
  );
}

/** Nút "Hoãn" mở hàng lựa chọn ngay bên dưới. `defaultOpen` dùng cho test dựng tĩnh. */
export function SnoozeMenu({ onPick, defaultOpen = false }: { onPick(c: SnoozeChoice): void; defaultOpen?: boolean }) {
  const { t } = useTc();
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  return (
    <span className="cal-snooze">
      <button ref={trigger} type="button" className="btn small" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
        <Icon name="timer" size={13} />{t("snooze")}
      </button>
      {open && <div id={id} className="cal-menu-wrap"><SnoozeChoices autoFocus={!defaultOpen} onClose={close} onPick={(c) => { setOpen(false); onPick(c); }} /></div>}
    </span>
  );
}
