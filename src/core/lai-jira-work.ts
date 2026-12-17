/**
 * Dựng hai activity chung cho "việc được giao cho tôi" (Jira, Linear): danh sách + cảnh báo đến hạn (13.4).
 * Thuần: mọi đầu vào đã được ánh xạ về { key, title, due }. Mọi chuỗi ra đều là văn bản thuần, đã cắt độ dài.
 * Tiêu đề việc là dữ liệu công việc → privacy "private".
 */
import { LA_LIMITS, type LiveActivityInput } from "./m9-types";
import { cleanText, dayNumber, todayIn } from "./lai-jira-text";

export interface WorkItem {
  key: string;
  title: string;
  /** "YYYY-MM-DD" đã hợp lệ (parseDay) hoặc null. */
  due: string | null;
}
export interface WorkActivities { list: LiveActivityInput | null; due: LiveActivityInput | null }
export interface WorkOptions {
  /** Tiền tố id: "jira" → "jira:assigned", "jira:due". */
  prefix: string;
  /** Tên hiển thị: "Jira". */
  name: string;
  items: readonly WorkItem[];
  /** Còn trang sau (số việc thực tế lớn hơn số đã lấy) → hiện "N+". */
  more: boolean;
  now: number;
  tzOffsetMin: number;
  /** Giây, kẹp 1..86400. */
  expiresIn: number;
}

export const WORK_KEY_MAX = 20;
export const WORK_LABEL_MAX = 60;
export const WORK_VALUE_MAX = 20;

export const clampExpires = (s: number): number => (Number.isFinite(s) ? Math.max(LA_LIMITS.minExpiresInSec, Math.min(LA_LIMITS.maxExpiresInSec, Math.round(s))) : 600);

/** -n = quá hạn n ngày, 0 = hôm nay, +n = còn n ngày; null = không có hạn. */
function daysLeft(due: string | null, today: string): number | null {
  return due === null ? null : dayNumber(due) - dayNumber(today);
}

function dueText(d: number | null, due: string | null): string | undefined {
  if (d === null || due === null) return undefined;
  if (d < 0) return `quá hạn ${-d} ngày`;
  if (d === 0) return "hôm nay";
  if (d === 1) return "ngày mai";
  return `${due.slice(8, 10)}/${due.slice(5, 7)}`;
}

export function buildWorkActivities(o: WorkOptions): WorkActivities {
  const expiresIn = clampExpires(o.expiresIn);
  const today = todayIn(o.now, o.tzOffsetMin);
  const rows = o.items.map((it, i) => ({ it, i, d: daysLeft(it.due, today) }));
  if (rows.length === 0) return { list: null, due: null };

  // Có hạn thì lên trước (gần nhất/quá hạn trước), không hạn giữ nguyên thứ tự gốc ở cuối.
  const sorted = [...rows].sort((a, b) => {
    if (a.d === null && b.d === null) return a.i - b.i;
    if (a.d === null) return 1;
    if (b.d === null) return -1;
    return a.d - b.d || a.i - b.i;
  });
  const overdue = rows.filter((r) => r.d !== null && r.d < 0);
  const todays = rows.filter((r) => r.d === 0);

  const n = rows.length;
  const summaryParts: string[] = [];
  if (overdue.length) summaryParts.push(`${overdue.length} quá hạn`);
  if (todays.length) summaryParts.push(`${todays.length} hôm nay`);

  const list: LiveActivityInput = {
    id: `${o.prefix}:assigned`,
    kind: "list",
    title: cleanText(`${o.name}: ${n}${o.more ? "+" : ""} việc`, LA_LIMITS.titleMax),
    ...(summaryParts.length ? { subtitle: summaryParts.join(" · ") } : {}),
    items: sorted.slice(0, LA_LIMITS.maxListItems).map(({ it, d }) => {
      const label = cleanText(`${cleanText(it.key, WORK_KEY_MAX)} ${it.title}`, WORK_LABEL_MAX) || "(không tiêu đề)";
      const value = dueText(d, it.due);
      return value ? { label, value: cleanText(value, WORK_VALUE_MAX) } : { label };
    }),
    tone: overdue.length ? "danger" : todays.length ? "warn" : "info",
    priority: "normal",
    privacy: "private",
    expiresIn,
  };

  let due: LiveActivityInput | null = null;
  const urgent = [...overdue, ...todays].sort((a, b) => (a.d as number) - (b.d as number) || a.i - b.i);
  if (urgent.length) {
    const title = overdue.length && todays.length ? `${overdue.length} việc quá hạn, ${todays.length} đến hạn hôm nay`
      : overdue.length ? `${overdue.length} việc quá hạn`
      : `${todays.length} việc đến hạn hôm nay`;
    const first = (urgent[0] as (typeof urgent)[number]).it;
    due = {
      id: `${o.prefix}:due`,
      kind: "alert",
      title: cleanText(title, LA_LIMITS.titleMax),
      subtitle: cleanText(`${cleanText(first.key, WORK_KEY_MAX)} ${first.title}`, 80),
      tone: overdue.length ? "danger" : "warn",
      priority: "normal",
      privacy: "private",
      expiresIn,
    };
  }
  return { list, due };
}
