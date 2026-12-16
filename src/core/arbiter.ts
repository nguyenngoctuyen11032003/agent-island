import type { Activity, ArbiterInput, ArbiterResult } from "./activity";
import { NOTICE_MS } from "./activity";

/**
 * Trọng tài thuần: một island, nhiều hoạt động.
 * - Ưu tiên cao nhất chiếm chỗ chính; mức thấp hơn không thể cướp chỗ (nằm trong hàng chờ).
 * - Tối đa hai hoạt động compact (trái/phải); phần còn lại gộp thành chấm số.
 * - Không làm phiền: chỉ mức 4, hoạt động của module đang giữ DND và hoạt động breakThrough (tin ưu tiên).
 */
export function arbitrate({ activities, now, dnd, manual = false, noticeMs = NOTICE_MS, dndOwners = [] }: ArbiterInput & {
  /** Module đã bật DND (vd pomodoro, cuộc gọi): hoạt động của chính nó vẫn hiện. */
  dndOwners?: string[];
}): ArbiterResult {
  let live = activities.filter((a) => a.persistent || a.expiresAt === undefined || a.expiresAt > now);
  if (dnd) live = live.filter((a) => a.priority >= 4 || a.breakThrough === true || dndOwners.includes(a.moduleId));
  // Mức 0 (số liệu nền) chỉ hiện khi bung thủ công.
  const visible = live.filter((a) => manual || a.priority >= 1);
  const sorted = [...visible].sort((a, b) => b.priority - a.priority || b.createdAt - a.createdAt);
  const primary = sorted[0];
  if (!primary) return { overflow: 0, mode: "none", queue: [] };

  // Hai chip phải khác module để không lặp (hai agent -> đã gộp bên module).
  const secondary = sorted.slice(1).find((a) => a.moduleId !== primary.moduleId);
  const shown = new Set([primary, secondary]);
  const queue = sorted.filter((a) => !shown.has(a));

  const urgent = primary.priority >= 4;
  const fresh = primary.priority === 2 && now - primary.createdAt < noticeMs;
  return { primary, secondary, overflow: queue.length, mode: urgent || fresh ? "notice" : "compact", queue };
}

/** Thời điểm kế tiếp trạng thái cần được tính lại (hết hạn / hết bung ngắn). */
export function nextWake(activities: Activity[], now: number, noticeMs = NOTICE_MS): number | undefined {
  let t: number | undefined;
  const take = (x: number) => { if (x > now && (t === undefined || x < t)) t = x; };
  for (const a of activities) {
    if (a.expiresAt !== undefined) take(a.expiresAt);
    if (a.priority === 2) take(a.createdAt + noticeMs);
  }
  return t;
}
