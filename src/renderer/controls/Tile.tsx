import type React from "react";
import { ChevIcon } from "./icons";

/**
 * Ô bấm lớn kiểu Control Center. Hai kiểu:
 *  - công tắc (mặc định): phần chính là role="switch"; nếu có `onExpand` thì thêm nút mũi tên mở danh sách chi tiết;
 *  - hành động (`action`): nút thường cho việc một lần (chụp, quay), không có trạng thái bật/tắt.
 */
export function Tile({ title, sub, on, busy, disabled, icon, expanded, listId, onToggle, onExpand, toggleLabel, expandLabel, action, skeleton }: {
  title: string; sub: string; on?: boolean; busy?: boolean; disabled?: boolean; icon: React.ReactNode;
  expanded?: boolean; listId?: string; onToggle(): void; onExpand?(): void; toggleLabel: string; expandLabel?: string;
  action?: boolean; skeleton?: boolean;
}) {
  if (skeleton) return <div className="ctl-tile skel" aria-hidden="true" />;
  const isOn = !!on && !action;
  return (
    <div className={`ctl-tile ${isOn ? "on" : ""} ${busy ? "busy" : ""} ${disabled ? "disabled" : ""} ${action ? "action" : ""}`}>
      <button type="button" className="ctl-tile-main" role={action ? undefined : "switch"} aria-checked={action ? undefined : isOn} aria-busy={busy || undefined} disabled={disabled}
        onClick={onToggle} title={toggleLabel} aria-label={`${title}: ${sub}`}>
        <span className="ctl-tile-ic">{icon}</span>
        <span className="ctl-tile-txt"><b>{title}</b><small title={sub}>{sub}</small></span>
      </button>
      {onExpand && (
        <button type="button" className={`ctl-tile-more ${expanded ? "open" : ""}`} aria-expanded={!!expanded} aria-controls={listId} onClick={onExpand} title={expandLabel} aria-label={`${title}: ${expandLabel ?? ""}`}>
          <ChevIcon />
        </button>
      )}
    </div>
  );
}
