/**
 * Sắp xếp và nhóm việc theo hạn (Prompt 12.2): quá hạn → hôm nay → sắp tới → không hạn; việc xong ở cuối. Lõi thuần.
 * "Ngày" tính theo giờ địa phương. Hạn chỉ có ngày (đúng nửa đêm địa phương, như Google Tasks) chỉ quá hạn khi ngày đã qua;
 * hạn có giờ quá hạn ngay khi qua giờ đó.
 */
import type { TaskItem } from "./m8-types";

export type DueBucket = "overdue" | "today" | "upcoming" | "none" | "done";
export const BUCKET_ORDER: readonly DueBucket[] = ["overdue", "today", "upcoming", "none", "done"];

export const localDayStart = (t: number): number => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const addDays = (dayStart: number, n: number): number => { const d = new Date(dayStart); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };
export const hasTimeOfDay = (due: number): boolean => due !== localDayStart(due);

export function bucketOf(t: Pick<TaskItem, "done" | "due">, now: number): DueBucket {
  if (t.done) return "done";
  if (t.due === undefined) return "none";
  const today = localDayStart(now);
  const overdue = hasTimeOfDay(t.due) ? t.due < now : t.due < today;
  if (overdue) return "overdue";
  return t.due < addDays(today, 1) ? "today" : "upcoming";
}

const byDueThenAge = (a: TaskItem, b: TaskItem): number => (a.due ?? 0) - (b.due ?? 0) || a.createdAt - b.createdAt || a.id.localeCompare(b.id);

export function sortTasks(tasks: readonly TaskItem[], now: number): TaskItem[] {
  const rank = new Map(BUCKET_ORDER.map((b, i) => [b, i] as const));
  const bk = new Map(tasks.map((t) => [t.id, bucketOf(t, now)] as const));
  return [...tasks].sort((a, b) => {
    const ba = bk.get(a.id)!, bb = bk.get(b.id)!;
    if (ba !== bb) return rank.get(ba)! - rank.get(bb)!;
    if (ba === "done") return b.updatedAt - a.updatedAt || a.id.localeCompare(b.id); // vừa xong nằm trên
    if (ba === "none") return b.createdAt - a.createdAt || a.id.localeCompare(b.id); // mới thêm nằm trên
    return byDueThenAge(a, b);
  });
}

export interface TaskGroup { bucket: DueBucket; tasks: TaskItem[] }
/** Chỉ trả nhóm không rỗng, đúng thứ tự hiển thị. */
export function groupTasks(tasks: readonly TaskItem[], now: number): TaskGroup[] {
  const sorted = sortTasks(tasks, now);
  const out: TaskGroup[] = [];
  for (const b of BUCKET_ORDER) {
    const g = sorted.filter((t) => bucketOf(t, now) === b);
    if (g.length) out.push({ bucket: b, tasks: g });
  }
  return out;
}

export const openCount = (tasks: readonly TaskItem[]): number => tasks.filter((t) => !t.done).length;
