import { Icon } from "../icons";
import type { InboxCounts } from "../../core/inbox-ipc";
import { useTi } from "./i18n";
import { badgeFromCounts, badgeText } from "./model";

/**
 * Huy hiệu số tin chưa đọc trên viên thuốc (tối đa "99+"), màu theo mức khẩn cao nhất.
 * Người tích hợp gắn vào App.tsx/Pill.tsx: <InboxBadge counts={snap.data.inbox?.counts} topPriority={snap.data.inbox?.topPriority} />.
 * Không có tin → không dựng gì.
 */
export function InboxBadge({ counts, topPriority, className }: { counts?: InboxCounts; topPriority?: number; className?: string }) {
  const { t } = useTi();
  const b = badgeFromCounts(counts, topPriority);
  const text = badgeText(b.count);
  if (!text) return null;
  const urgent = b.tone === "urgent" || b.tone === "critical";
  return (
    <span className={`inb-badge ${b.tone}${className ? ` ${className}` : ""}`} role="img" aria-label={t(urgent ? "badgeUrgent" : "badge", { n: b.count })} title={t(urgent ? "badgeUrgent" : "badge", { n: b.count })}>
      {className?.includes("inb-pill") ? <><Icon name="mail" size={14} /><b className="inb-n">{text}</b></> : text}
    </span>
  );
}
