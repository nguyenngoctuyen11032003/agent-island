/** Kiểm chặt tham số IPC của feature focus (tham số tới từ renderer là `unknown`). Thuần, không import electron. */
import { TASK_ID_MAX } from "../../core/task-model";
import { MAX_FOCUS_MINUTES } from "./service";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** Cùng luật với kho việc: id việc từ xa có dạng `google:<list>|<task>`, dài tới TASK_ID_MAX. */
export const isTaskId = (v: unknown): v is string => typeof v === "string" && v.length <= TASK_ID_MAX && /^[\x21-\x7e]+$/.test(v);
export const SUBJECT_RE = /^[a-z0-9_-]{1,32}$/;
export type Invalid = { ok: false; error: "invalid" };
export const INVALID: Invalid = { ok: false, error: "invalid" };

/** Kiểm chặt tham số của focus:start. null = không hợp lệ. */
export function parseStart(raw: unknown): { task: string; minutes?: number; taskId?: string; subject?: string } | null {
  if (raw === undefined || raw === null) return { task: "" };
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = rec(raw);
  const out: { task: string; minutes?: number; taskId?: string; subject?: string } = { task: "" };
  if (r.task !== undefined) { if (typeof r.task !== "string" || r.task.length > 400) return null; out.task = r.task; }
  if (r.minutes !== undefined) { if (typeof r.minutes !== "number" || !Number.isFinite(r.minutes) || r.minutes < 1 || r.minutes > MAX_FOCUS_MINUTES) return null; out.minutes = r.minutes; }
  if (r.taskId !== undefined) { if (!isTaskId(r.taskId)) return null; out.taskId = r.taskId; }
  if (r.subject !== undefined) { if (typeof r.subject !== "string" || !SUBJECT_RE.test(r.subject)) return null; out.subject = r.subject; }
  return out;
}
export function parseApps(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > 64) return null;
  if (!raw.every((x) => typeof x === "string" && x.length <= 120)) return null;
  return raw as string[];
}

