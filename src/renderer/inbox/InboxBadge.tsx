import { useEffect, useState } from "react";
import { Icon } from "../icons";
import type { InboxCounts } from "../../core/inbox-ipc";
import { useTi } from "./i18n";
import { badgeFromCounts, badgeText } from "./model";

/** Số chưa đọc đã thấy lần trước trên viên thuốc. Giữ NGOÀI component: viên thuốc bị gỡ đúng lúc hiện thông báo tin mới. */
let lastUnread: number | undefined;
/** Ghi số mới; true khi số tăng (lần đầu sau khi mở app không tính là tin mới). */
export function noteUnread(n: number): boolean {
  const up = lastUnread !== undefined && n > lastUnread;
  lastUnread = n;
  return up;
}

/**
 * Huy hiệu số tin chưa đọc trên viên thuốc (tối đa "99+"), màu theo mức khẩn cao nhất.
 * Người tích hợp gắn vào App.tsx/Pill.tsx: <InboxBadge counts={snap.data.inbox?.counts} topPriority={snap.data.inbox?.topPriority} />.
 * Không có tin → không dựng gì.
 */
export function InboxBadge({ counts, topPriority, className }: { counts?: InboxCounts; topPriority?: number; className?: string }) {
  const { t } = useTi();
  const b = badgeFromCounts(counts, topPriority);
  const pill = !!className?.includes("inb-pill");
  const total = counts ? b.count : undefined;
  // Tin mới tới: chip nảy một nhịp. Đổi `key` để hoạt ảnh chạy lại mỗi lần số tăng.
  const [arrivals, setArrivals] = useState(0);
  useEffect(() => { if (pill && total !== undefined && noteUnread(total)) setArrivals((n) => n + 1); }, [pill, total]);
  const text = badgeText(b.count);
  if (!text) return null;
  const urgent = b.tone === "urgent" || b.tone === "critical";
  return (
    <span className={`inb-badge ${b.tone}${className ? ` ${className}` : ""}`} role="img" aria-label={t(urgent ? "badgeUrgent" : "badge", { n: b.count })} title={t(urgent ? "badgeUrgent" : "badge", { n: b.count })}>
      {/* Nảy ở lớp TRONG: khối đo bề rộng viên thuốc đọc getBoundingClientRect của chip, scale chip sẽ làm đo lố. */}
      {pill ? <span key={arrivals} className={arrivals ? "inb-in is-new" : "inb-in"}><Icon name="mail" size={14} /><b className="inb-n">{text}</b></span> : text}
    </span>
  );
}
