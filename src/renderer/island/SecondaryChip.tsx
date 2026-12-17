import type { MouseEvent } from "react";
import type { Activity } from "../../core/activity";
import { Icon } from "../icons";
import { fmt, useIvLabels, type IvLabels } from "./labels";

export interface SecondaryChipProps {
  /** Hoạt động phụ. Thiếu thì chỉ hiện chip "+N" (cần `count`). */
  activity?: Activity;
  /** Số hoạt động nữa không có chỗ hiện riêng: hiện thêm "+N". */
  count?: number;
  /** Chỉ icon (pill hẹp). Mặc định hiện cả chữ ngắn. */
  compact?: boolean;
  onActivate?: (a: Activity | undefined, e: MouseEvent<HTMLButtonElement>) => void;
  labels?: Partial<IvLabels>;
  className?: string;
}

const TONE = new Set(["run", "wait", "done", "warn", "danger", "info"]);

/**
 * Chip của hoạt động phụ (11.1: hoạt động khác thu về chip). Một nút thật: bàn phím Enter/Space, vùng bấm đủ lớn nhờ CSS,
 * `aria-label` luôn có (kể cả khi chỉ có icon). Màu theo `tone` nhưng LUÔN kèm icon/chữ, không chỉ dựa vào màu.
 */
export function SecondaryChip({ activity, count = 0, compact = false, onActivate, labels, className }: SecondaryChipProps) {
  const L = useIvLabels(labels);
  if (!activity && !(count > 0)) return null;
  const text = activity?.summary.text ?? "";
  const tone = activity?.summary.tone && TONE.has(activity.summary.tone) ? activity.summary.tone : "info";
  const aria = activity ? fmt(L.chipOpen, { text: text || activity.summary.icon }) + (count > 0 ? `. ${fmt(L.chipMore, { n: count })}` : "") : fmt(L.chipMore, { n: count });
  return (
    <button
      type="button"
      className={`iv-chip iv-tone-${tone}${compact ? " is-compact" : ""}${className ? ` ${className}` : ""}`}
      aria-label={aria}
      title={aria}
      data-count={count > 0 ? count : undefined}
      onClick={(e) => onActivate?.(activity, e)}
    >
      {activity && <Icon name={activity.summary.icon} size={14} />}
      {activity && !compact && text && <span className="iv-chip-text">{text}</span>}
      {count > 0 && <span className="iv-chip-count ai-num" aria-hidden="true">+{count}</span>}
    </button>
  );
}
