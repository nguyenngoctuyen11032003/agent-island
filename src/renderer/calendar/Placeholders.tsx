import type { ReactNode } from "react";
import { Icon } from "../icons";

/** Trạng thái rỗng / lỗi / cần thiết lập (dùng chung cho tab Lịch và tab Hôm nay). */
export function Empty({ icon, tone, title, hint, action }: { icon: string; tone?: "warn"; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="cal-empty" role="status">
      <span className={`gicon${tone ? ` ${tone}` : ""}`} aria-hidden="true"><Icon name={icon} size={18} /></span>
      <p className="cal-empty-title">{title}</p>
      {hint && <p className="cal-empty-hint">{hint}</p>}
      {action}
    </div>
  );
}

/** Khung chờ tĩnh, cao bằng một dòng sự kiện để dữ liệu về không làm nhảy bố cục. */
export function Skeleton({ label }: { label: string }) {
  return (
    <div className="cal-skel" role="status" aria-busy="true" aria-label={label}>
      {[0, 1, 2].map((i) => <div key={i} className="cal-skel-row"><i /><i /></div>)}
    </div>
  );
}
