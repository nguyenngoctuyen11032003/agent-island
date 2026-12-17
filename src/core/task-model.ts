/**
 * Mô hình "Việc cần làm" (M8, Prompt 12.2). Lõi THUẦN: không electron/fs/đồng hồ thật (thời gian, id ngẫu nhiên truyền vào).
 * Mọi hàm không sửa mảng/đối tượng đầu vào, trả bản mới. Kiểu `TaskItem` ở core/m8-types.ts (hợp đồng chung).
 */
import type { TaskItem, TaskSource } from "./m8-types";

export type { TaskItem, TaskSource } from "./m8-types";
export type RemoteSource = Exclude<TaskSource, "local">;

export const TASK_TITLE_MAX = 200;
export const TASK_ID_MAX = 300;
export const TASK_LINK_MAX = 700;
export const TASK_MAX_COUNT = 2000;
export const TASK_SOURCES: readonly TaskSource[] = ["local", "google", "microsoft"];
export const REMOTE_SOURCES: readonly RemoteSource[] = ["google", "microsoft"];

const TS_MAX = 8.64e15;
const isTs = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= TS_MAX;
const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v);

/** Gọn một dòng: bỏ ký tự điều khiển, gộp khoảng trắng, cắt độ dài. */
export function cleanTitle(s: unknown, max = TASK_TITLE_MAX): string {
  if (typeof s !== "string") return "";
  const t = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max).trimEnd() : t;
}

/** Kiểm hình dạng một phần tử đọc từ đĩa/IPC. Trả bản sạch (chỉ trường đã biết) hoặc null nếu hỏng. Tiêu đề rỗng chỉ được phép với việc nguồn ngoài. */
export function normalizeTask(raw: unknown): TaskItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (!isStr(r.id, TASK_ID_MAX)) return null;
  if (typeof r.source !== "string" || !TASK_SOURCES.includes(r.source as TaskSource)) return null;
  const source = r.source as TaskSource;
  if (typeof r.title !== "string" || typeof r.done !== "boolean") return null;
  if (!isTs(r.createdAt) || !isTs(r.updatedAt)) return null;
  const title = cleanTitle(r.title);
  if (title === "" && source === "local") return null;
  const t: TaskItem = { id: r.id, source, title, done: r.done, createdAt: r.createdAt, updatedAt: r.updatedAt };
  if (r.due !== undefined && r.due !== null) { if (!isTs(r.due)) return null; t.due = r.due; }
  if (r.calendarEventId !== undefined && r.calendarEventId !== null) { if (!isStr(r.calendarEventId, TASK_LINK_MAX)) return null; t.calendarEventId = r.calendarEventId; }
  if (r.remoteId !== undefined && r.remoteId !== null) { if (!isStr(r.remoteId, TASK_ID_MAX)) return null; t.remoteId = r.remoteId; }
  if (source !== "local" && !t.remoteId) return null;
  return t;
}

/** Id việc cục bộ. `rnd` trả số trong [0,1). */
export function makeTaskId(now: number, rnd: () => number): string {
  return `l_${Math.floor(now).toString(36)}_${Math.floor(rnd() * 36 ** 5).toString(36).padStart(5, "0")}`;
}
/** Id cục bộ ổn định của bản sao một việc nguồn ngoài. */
export const remoteLocalId = (source: RemoteSource, remoteId: string): string => `${source}:${remoteId}`;

export interface Clock { now: number; rnd: () => number }

export function createTask(input: { title: unknown; due?: number | null }, c: Clock): TaskItem | null {
  const title = cleanTitle(input.title);
  if (!title) return null;
  const t: TaskItem = { id: makeTaskId(c.now, c.rnd), source: "local", title, done: false, createdAt: c.now, updatedAt: c.now };
  if (isTs(input.due)) t.due = input.due;
  return t;
}

export interface Changed { tasks: TaskItem[]; task: TaskItem }
const swap = (tasks: readonly TaskItem[], next: TaskItem): TaskItem[] => tasks.map((x) => (x.id === next.id ? next : x));
export const findTask = (tasks: readonly TaskItem[], id: string): TaskItem | undefined => tasks.find((t) => t.id === id);

export function addTask(tasks: readonly TaskItem[], task: TaskItem): TaskItem[] | null {
  if (tasks.length >= TASK_MAX_COUNT || tasks.some((t) => t.id === task.id)) return null;
  return [...tasks, task];
}

/** `due: null` xóa hạn. Không đổi gì thì KHÔNG tăng updatedAt (tránh đánh dấu "chưa đồng bộ" oan). */
export function editTask(tasks: readonly TaskItem[], id: string, patch: { title?: unknown; due?: number | null }, now: number): Changed | null {
  const cur = findTask(tasks, id);
  if (!cur) return null;
  let next: TaskItem = { ...cur };
  if (patch.title !== undefined) {
    const title = cleanTitle(patch.title);
    if (!title) return null;
    next.title = title;
  }
  if (patch.due === null) delete next.due;
  else if (patch.due !== undefined) { if (!isTs(patch.due)) return null; next.due = patch.due; }
  if (next.title === cur.title && next.due === cur.due) return { tasks: [...tasks], task: cur };
  next = { ...next, updatedAt: Math.max(now, cur.updatedAt + 1) };
  return { tasks: swap(tasks, next), task: next };
}

/** `done` bỏ trống = đảo trạng thái. */
export function toggleTask(tasks: readonly TaskItem[], id: string, now: number, done?: boolean): Changed | null {
  const cur = findTask(tasks, id);
  if (!cur) return null;
  const want = done ?? !cur.done;
  if (want === cur.done) return { tasks: [...tasks], task: cur };
  const next: TaskItem = { ...cur, done: want, updatedAt: Math.max(now, cur.updatedAt + 1) };
  return { tasks: swap(tasks, next), task: next };
}

export function removeTask(tasks: readonly TaskItem[], id: string): { tasks: TaskItem[]; removed: TaskItem } | null {
  const cur = findTask(tasks, id);
  return cur ? { tasks: tasks.filter((t) => t.id !== id), removed: cur } : null;
}

// ───────────────────────── Liên kết với sự kiện lịch / phiên focus ─────────────────────────
// Hợp đồng chỉ có một trường `calendarEventId` ("sự kiện lịch hoặc phiên focus gắn kèm"): phiên focus mã hóa bằng tiền tố "focus:".
export type TaskLink = { kind: "event"; id: string } | { kind: "focus"; id: string };
export const FOCUS_LINK_PREFIX = "focus:";

export function encodeLink(l: TaskLink): string | null {
  if (!isStr(l.id, TASK_LINK_MAX - FOCUS_LINK_PREFIX.length)) return null;
  if (l.kind === "focus") return FOCUS_LINK_PREFIX + l.id;
  return l.id.startsWith(FOCUS_LINK_PREFIX) ? null : l.id;
}
export function linkOf(t: Pick<TaskItem, "calendarEventId">): TaskLink | null {
  const v = t.calendarEventId;
  if (!v) return null;
  return v.startsWith(FOCUS_LINK_PREFIX) ? { kind: "focus", id: v.slice(FOCUS_LINK_PREFIX.length) } : { kind: "event", id: v };
}
/** Gắn/gỡ (null) liên kết. KHÔNG tăng updatedAt: liên kết chỉ có ở máy này, không được đẩy lên nguồn ngoài. */
export function linkTask(tasks: readonly TaskItem[], id: string, link: TaskLink | null): Changed | null {
  const cur = findTask(tasks, id);
  if (!cur) return null;
  const next: TaskItem = { ...cur };
  if (link === null) delete next.calendarEventId;
  else { const enc = encodeLink(link); if (enc === null) return null; next.calendarEventId = enc; }
  return { tasks: swap(tasks, next), task: next };
}
export const tasksForEvent = (tasks: readonly TaskItem[], eventId: string): TaskItem[] => tasks.filter((t) => t.calendarEventId === eventId);
export const tasksForFocus = (tasks: readonly TaskItem[], focusId: string): TaskItem[] => tasks.filter((t) => t.calendarEventId === FOCUS_LINK_PREFIX + focusId);
/** Dữ liệu để module focus bắt đầu phiên cho một việc (khớp FocusSessionState.task/taskId). */
export const focusTarget = (t: Pick<TaskItem, "id" | "title">): { task: string; taskId: string } => ({ task: t.title, taskId: t.id });
