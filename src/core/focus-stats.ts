/**
 * Thống kê tập trung theo ngày (M8, Prompt 12.2). Lõi thuần: không import electron/node, đồng hồ truyền vào.
 * Khóa ngày YYYY-MM-DD theo GIỜ ĐỊA PHƯƠNG. Dữ liệu cũ hơn FOCUS_KEEP_DAYS ngày bị dọn khi ghi.
 * Phiên vắt qua nửa đêm được chia theo từng ngày địa phương. Test: tests/focus/stats.test.ts.
 */
import type { FocusStats } from "./m8-types";

export const FOCUS_KEEP_DAYS = 90;
/** Phiên bị hủy giữa chừng chỉ được đếm là "một phiên" khi tập trung ít nhất chừng này (tránh bấm nhầm). Thời gian vẫn luôn được cộng. */
export const MIN_SESSION_MS = 5 * 60_000;
/** Dưới mức này coi như không có gì để ghi. */
export const MIN_RECORD_MS = 1000;
export const MAX_TASK_NAME = 80;
const MAX_TASKS_PER_DAY = 50;
const MAX_DAYS = 400;
const DAY_MS = 86_400_000;
const BY_TASK_LIMIT = 10;

export interface DayEntry { ms: number; sessions: number; tasks: Record<string, number> }
export interface FocusLog { v: 1; days: Record<string, DayEntry> }
export const emptyLog = (): FocusLog => ({ v: 1, days: {} });

const pad = (n: number) => String(n).padStart(2, "0");
/** Ngày địa phương dạng YYYY-MM-DD. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/** 00:00 địa phương của ngày chứa `ms`, lùi `back` ngày (đúng cả khi qua giờ mùa hè). */
function startOfDay(ms: number, back = 0): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
}
const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
function validKey(k: string): boolean {
  const m = KEY_RE.exec(k);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
}

const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
/** Tên việc đưa vào thống kê: bỏ ký tự điều khiển, gộp khoảng trắng, cắt độ dài. Rỗng = việc chưa đặt tên. */
export function cleanTaskName(v: unknown): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TASK_NAME);
}

export interface RecordInput {
  task: string;
  startedAt: number;
  /** Thời lượng tập trung THỰC (ms). */
  ms: number;
  /** Có tính là một phiên (hoàn thành, hoặc hủy nhưng đủ MIN_SESSION_MS). */
  counted: boolean;
}

/** Quy tắc "đếm một phiên": hoàn thành, hoặc hủy nhưng đã tập trung đủ MIN_SESSION_MS. */
export const countsAsSession = (completed: boolean, ms: number): boolean => completed || ms >= MIN_SESSION_MS;

/** Cộng một đoạn tập trung vào nhật ký (chia theo ngày địa phương), rồi dọn dữ liệu cũ. Không sửa log cũ. */
export function addRecord(log: FocusLog, r: RecordInput, now: number): FocusLog {
  const ms = Math.min(Math.max(0, Math.floor(r.ms)), DAY_MS * 2);
  if (!Number.isFinite(r.ms) || !Number.isFinite(r.startedAt) || ms < MIN_RECORD_MS) return log;
  const task = cleanTaskName(r.task);
  const days: Record<string, DayEntry> = { ...log.days };
  const end = r.startedAt + ms;
  let cursor = r.startedAt;
  let lastKey = dayKey(cursor);
  while (cursor < end) {
    const key = dayKey(cursor);
    const next = Math.min(end, startOfDay(cursor, -1));
    const part = Math.max(0, next - cursor);
    lastKey = key;
    if (part > 0) {
      const prev = days[key];
      const tasks = { ...(prev?.tasks ?? {}) };
      if (!BAD_KEYS.has(task) && (task in tasks || Object.keys(tasks).length < MAX_TASKS_PER_DAY)) tasks[task] = (tasks[task] ?? 0) + part;
      days[key] = { ms: Math.min(DAY_MS, (prev?.ms ?? 0) + part), sessions: prev?.sessions ?? 0, tasks };
    }
    if (next <= cursor) break; // phòng ngừa vòng lặp vô hạn nếu đồng hồ hệ thống lạ
    cursor = next;
  }
  if (r.counted) {
    const e = days[lastKey];
    if (e) days[lastKey] = { ...e, sessions: Math.min(1000, e.sessions + 1) };
  }
  return pruneLog({ v: 1, days }, now);
}

/** Bỏ các ngày cũ hơn FOCUS_KEEP_DAYS (so với `now`). */
export function pruneLog(log: FocusLog, now: number): FocusLog {
  const cutoff = dayKey(startOfDay(now, FOCUS_KEEP_DAYS));
  const out: Record<string, DayEntry> = {};
  let changed = false;
  for (const [k, v] of Object.entries(log.days)) {
    if (k < cutoff) { changed = true; continue; }
    out[k] = v;
  }
  return changed ? { v: 1, days: out } : log;
}

const nonNeg = (v: unknown, max: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0);
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Dữ liệu đọc từ đĩa (không tin cậy) → FocusLog hợp lệ. Không ném lỗi. */
export function sanitizeLog(raw: unknown, now: number): FocusLog {
  const r = rec(raw);
  if (r.v !== 1) return emptyLog();
  const days: Record<string, DayEntry> = {};
  let n = 0;
  for (const [k, v] of Object.entries(rec(r.days))) {
    if (!validKey(k) || n >= MAX_DAYS) continue;
    const e = rec(v);
    const tasks: Record<string, number> = {};
    for (const [tk, tv] of Object.entries(rec(e.tasks))) {
      const name = cleanTaskName(tk);
      if (BAD_KEYS.has(name) || Object.keys(tasks).length >= MAX_TASKS_PER_DAY) continue;
      const ms = nonNeg(tv, DAY_MS);
      if (ms > 0) tasks[name] = (tasks[name] ?? 0) + ms;
    }
    days[k] = { ms: nonNeg(e.ms, DAY_MS), sessions: nonNeg(e.sessions, 1000), tasks };
    n++;
  }
  return pruneLog({ v: 1, days }, now);
}

/** Thống kê hiển thị. Tuần = 7 ngày gần nhất tính cả hôm nay (cuốn chiếu, không theo thứ Hai). byTask: 7 ngày đó, tối đa 10 việc. */
export function buildStats(log: FocusLog, now: number): FocusStats {
  const keys: string[] = [];
  for (let i = 6; i >= 0; i--) keys.push(dayKey(startOfDay(now, i)));
  const last7 = keys.map((k) => log.days[k]?.ms ?? 0);
  const today = log.days[keys[6]!];
  const agg = new Map<string, number>();
  for (const k of keys) for (const [t, ms] of Object.entries(log.days[k]?.tasks ?? {})) agg.set(t, (agg.get(t) ?? 0) + ms);
  const byTask = [...agg.entries()].map(([task, ms]) => ({ task, ms })).sort((a, b) => b.ms - a.ms || a.task.localeCompare(b.task)).slice(0, BY_TASK_LIMIT);
  const days: Record<string, number> = {};
  for (const [k, v] of Object.entries(log.days)) days[k] = v.ms;
  return { days, sessionsToday: today?.sessions ?? 0, todayMs: last7[6] ?? 0, weekMs: last7.reduce((a, b) => a + b, 0), last7, byTask };
}
