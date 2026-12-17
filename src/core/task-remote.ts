/**
 * Ánh xạ thuần giữa việc của Google Tasks / Microsoft To Do (JSON của API) và `TaskItem` cục bộ, kèm thân PATCH.
 * Không mạng, không đồng hồ thật. Hạn của cả hai dịch vụ chỉ là NGÀY: đọc về thành nửa đêm địa phương của ngày đó;
 * đẩy lên chỉ gửi phần ngày (giờ trong hạn cục bộ không đồng bộ được, xem NOTES/tools-tasks.md).
 */
import type { TaskItem } from "./m8-types";
import { cleanTitle, remoteLocalId, type RemoteSource } from "./task-model";

export const REMOTE_SEP = "|";
export const remoteKey = (listId: string, taskId: string): string => `${listId}${REMOTE_SEP}${taskId}`;
export function splitRemoteKey(key: string): [string, string] | null {
  const i = key.indexOf(REMOTE_SEP);
  return i > 0 && i < key.length - 1 ? [key.slice(0, i), key.slice(i + 1)] : null;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 300): string | undefined => (typeof v === "string" && v.length > 0 && v.length <= max && !/[\u0000-\u001f]/.test(v) ? v : undefined);

/** "2026-12-18" (hoặc đầu chuỗi ISO) → nửa đêm địa phương, hoặc undefined nếu ngày không hợp lệ. */
export function ymdToLocal(s: unknown): number | undefined {
  if (typeof s !== "string") return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return undefined;
  const y = +m[1]!, mo = +m[2]!, d = +m[3]!;
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? dt.getTime() : undefined;
}
export function localToYmd(ts: number): string {
  const d = new Date(ts);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getFullYear(), 4)}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const ts = (v: unknown): number | undefined => { if (typeof v !== "string") return undefined; const n = Date.parse(v); return Number.isFinite(n) && n >= 0 ? n : undefined; };

function build(source: RemoteSource, listId: string, taskId: string, title: string, done: boolean, due: number | undefined, created: number | undefined, updated: number | undefined, now: number): TaskItem {
  const key = remoteKey(listId, taskId);
  const u = updated ?? created ?? now;
  const t: TaskItem = { id: remoteLocalId(source, key), source, remoteId: key, title, done, createdAt: created ?? u, updatedAt: u };
  if (due !== undefined) t.due = due;
  return t;
}

/** Google Tasks `tasks#task`. Bỏ qua việc đã xóa; id thiếu/lạ → null. */
export function mapGoogleTask(listId: unknown, raw: unknown, now: number): TaskItem | null {
  const l = str(listId, 200);
  if (!l || !isObj(raw) || raw.deleted === true) return null;
  const id = str(raw.id, 200);
  if (!id || l.includes(REMOTE_SEP) || id.includes(REMOTE_SEP)) return null;
  return build("google", l, id, cleanTitle(raw.title), raw.status === "completed", ymdToLocal(raw.due), undefined, ts(raw.updated), now);
}

/** Microsoft Graph `todoTask`. */
export function mapGraphTask(listId: unknown, raw: unknown, now: number): TaskItem | null {
  const l = str(listId, 200);
  if (!l || !isObj(raw)) return null;
  const id = str(raw.id, 200);
  if (!id || l.includes(REMOTE_SEP) || id.includes(REMOTE_SEP)) return null;
  const due = isObj(raw.dueDateTime) ? ymdToLocal(raw.dueDateTime.dateTime) : undefined;
  return build("microsoft", l, id, cleanTitle(raw.title), raw.status === "completed", due, ts(raw.createdDateTime), ts(raw.lastModifiedDateTime), now);
}

/** Thân PATCH Google: tiêu đề, trạng thái, hạn (null xóa hạn); bỏ `completed` khi mở lại việc (API yêu cầu). */
export function googlePatchBody(t: Pick<TaskItem, "title" | "done" | "due">): Record<string, unknown> {
  return {
    title: t.title,
    status: t.done ? "completed" : "needsAction",
    ...(t.done ? {} : { completed: null }),
    due: t.due === undefined ? null : `${localToYmd(t.due)}T00:00:00.000Z`,
  };
}
/** Thân PATCH Graph To Do. */
export function graphPatchBody(t: Pick<TaskItem, "title" | "done" | "due">): Record<string, unknown> {
  return {
    title: t.title,
    status: t.done ? "completed" : "notStarted",
    dueDateTime: t.due === undefined ? null : { dateTime: `${localToYmd(t.due)}T00:00:00.0000000`, timeZone: "UTC" },
  };
}
