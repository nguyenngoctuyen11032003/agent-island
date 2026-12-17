import type { ReactNode } from "react";
import { Skeleton as DsSkeleton } from "../design";
import { Icon } from "../icons";

/**
 * Trạng thái rỗng / lỗi / cần thiết lập (dùng chung cho tab Lịch và tab Hôm nay). Cùng khung `ai-state` với design/ (EmptyState/ErrorState);
 * `action` là phần tử tự dựng (Button) vì nơi gọi có nút phụ. `tone="warn"` = lỗi: role="alert" để Narrator đọc ngay.
 */
export function Empty({ icon, tone, title, hint, action }: { icon: string; tone?: "warn"; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className={`ai-state ${tone ? "ai-error" : "ai-empty"}`} role={tone ? "alert" : "status"}>
      <span className={`ai-state-icon${tone ? " ai-tone-danger" : ""}`} aria-hidden="true"><Icon name={icon} size={24} /></span>
      <p className="ai-state-title">{title}</p>
      {hint && <p className="ai-state-hint">{hint}</p>}
      {action}
    </div>
  );
}

/** Khung chờ (design Skeleton): không spinner chung chung; nhấp nháy chỉ opacity và tắt khi giảm chuyển động. */
export function Skeleton({ label }: { label: string }) {
  return <div className="cal-skel"><DsSkeleton rows={3} label={label} /></div>;
}
