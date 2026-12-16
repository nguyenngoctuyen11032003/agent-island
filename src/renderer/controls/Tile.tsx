import type React from "react";
import { ChevIcon } from "./icons";

/** Ô bật/tắt lớn kiểu Control Center: phần chính là công tắc, nút mũi tên mở danh sách chi tiết. */
export function Tile({ title, sub, on, busy, disabled, icon, expanded, listId, onToggle, onExpand, toggleLabel, expandLabel }: {
  title: string; sub: string; on: boolean; busy?: boolean; disabled?: boolean; icon: React.ReactNode;
  expanded: boolean; listId: string; onToggle(): void; onExpand(): void; toggleLabel: string; expandLabel: string;
}) {
  return (
    <div className={`ctl-tile ${on ? "on" : ""} ${busy ? "busy" : ""} ${disabled ? "disabled" : ""}`}>
      <button type="button" className="ctl-tile-main" role="switch" aria-checked={on} aria-busy={busy || undefined} disabled={disabled}
        onClick={onToggle} title={toggleLabel} aria-label={`${title}: ${sub}`}>
        <span className="ctl-tile-ic">{icon}</span>
        <span className="ctl-tile-txt"><b>{title}</b><small title={sub}>{sub}</small></span>
      </button>
      <button type="button" className={`ctl-tile-more ${expanded ? "open" : ""}`} aria-expanded={expanded} aria-controls={listId} onClick={onExpand} title={expandLabel} aria-label={`${title}: ${expandLabel}`}>
        <ChevIcon />
      </button>
    </div>
  );
}
