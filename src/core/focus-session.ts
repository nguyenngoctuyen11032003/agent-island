/**
 * Máy trạng thái phiên tập trung (M8, Prompt 12.2). Lõi thuần: không timer, không electron, đồng hồ (`now`) truyền vào.
 * Pha: idle · focus · break · timer (hẹn giờ thường của Pomodoro cũ). Mỗi hàm trả trạng thái MỚI + sự kiện; không sửa trạng thái cũ.
 *
 *  - Phiên tập trung gắn TÊN VIỆC (task) + taskId tùy chọn.
 *  - Thời lượng ghi nhận là thời lượng THỰC, kẹp trong [0, totalMs]: máy ngủ qua giờ hoặc đổi giờ hệ thống không làm phình thời gian.
 *  - Hủy / thay phiên giữa chừng vẫn ghi phần đã tập trung (sự kiện "record", completed = false).
 *  - Hết giờ tập trung + autoBreak → tự vào giờ nghỉ (không tự vào phiên tiếp theo).
 * Test: tests/focus/session.test.ts (đồng hồ giả).
 */
import { cleanTaskName } from "./focus-stats";

export type MachinePhase = "idle" | "focus" | "break" | "timer";
export const MAX_ID_CHARS = 300; // = TASK_ID_MAX: id việc từ xa dài
export const MAX_LABEL_CHARS = 80;
/** Sai lệch đồng hồ cho phép trước khi coi là "đồng hồ bị lùi" (ms). */
const CLOCK_SLACK_MS = 5000;

export interface MachineState {
  phase: MachinePhase;
  startedAt: number;
  endsAt: number;
  totalMs: number;
  /** Tên việc (chỉ pha focus). */
  task: string;
  taskId?: string;
  /** Nhãn hiển thị: tên hẹn giờ, hoặc nhãn Pomodoro cũ. */
  label?: string;
  /** Số phiên tập trung HOÀN THÀNH trong ngày (khác thống kê: không tính phiên hủy). */
  sessionsToday: number;
  day: string;
}

export interface FocusRecord {
  task: string;
  taskId?: string;
  startedAt: number;
  /** Thời lượng thực đã tập trung, 0 < ms ≤ plannedMs. */
  ms: number;
  plannedMs: number;
  /** true = chạy hết giờ; false = hủy / bị thay / dừng giữa chừng. */
  completed: boolean;
}
export type MachineEvent =
  | { kind: "record"; record: FocusRecord }
  /** Một pha hết giờ tự nhiên (không phải hủy). */
  | { kind: "ended"; phase: Exclude<MachinePhase, "idle"> }
  /** Một pha mới bắt đầu (kể cả giờ nghỉ tự động). */
  | { kind: "started"; phase: Exclude<MachinePhase, "idle"> };
export interface Step { state: MachineState; events: MachineEvent[] }

export interface BeginInput {
  phase: Exclude<MachinePhase, "idle">;
  minutes: number;
  /** Tên việc (focus). */
  task?: string;
  taskId?: string;
  label?: string;
}
export interface TickConfig { autoBreak?: boolean; breakMinutes?: number }

const pad = (n: number) => String(n).padStart(2, "0");
export const dayOf = (ms: number): string => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export function idleState(now: number): MachineState {
  return { phase: "idle", startedAt: 0, endsAt: 0, totalMs: 0, task: "", sessionsToday: 0, day: dayOf(now) };
}

const cleanId = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, MAX_ID_CHARS) : undefined);
const cleanLabel = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, MAX_LABEL_CHARS) : undefined);

function rollDay(s: MachineState, now: number): MachineState {
  const day = dayOf(now);
  return s.day === day ? s : { ...s, sessionsToday: 0, day };
}

/** Thời lượng thực đã chạy của pha hiện tại, kẹp [0, totalMs] (đồng hồ lùi → 0, máy ngủ → không vượt tổng). */
export function elapsedMs(s: MachineState, now: number): number {
  if (s.phase === "idle") return 0;
  return Math.min(Math.max(0, now - s.startedAt), s.totalMs);
}
export const remainingMs = (s: MachineState, now: number): number => (s.phase === "idle" ? 0 : Math.max(0, s.endsAt - now));

/** Sự kiện ghi nhận cho pha tập trung đang chạy (nếu có phần đáng ghi). */
function settle(s: MachineState, now: number, completed: boolean): MachineEvent[] {
  if (s.phase !== "focus") return [];
  const ms = completed ? s.totalMs : elapsedMs(s, now);
  if (ms <= 0) return [];
  return [{ kind: "record", record: { task: s.task, taskId: s.taskId, startedAt: s.startedAt, ms, plannedMs: s.totalMs, completed } }];
}

/**
 * Bắt đầu một pha. Phút không hợp lệ (NaN, ∞, ≤ 0) → bỏ qua, không đổi gì. Pha tập trung đang chạy bị thay vẫn được ghi phần đã làm.
 */
export function begin(s: MachineState, input: BeginInput, now: number): Step {
  if (typeof input.minutes !== "number" || !Number.isFinite(input.minutes) || input.minutes <= 0) return { state: s, events: [] };
  const events = settle(s, now, false);
  const base = rollDay(s, now);
  const focus = input.phase === "focus";
  const totalMs = input.minutes * 60_000;
  const label = cleanLabel(input.label);
  const task = focus ? cleanTaskName(input.task ?? input.label) : "";
  const state: MachineState = {
    phase: input.phase, startedAt: now, endsAt: now + totalMs, totalMs,
    task, taskId: focus ? cleanId(input.taskId) : undefined,
    label: label ?? (focus && task ? task : undefined),
    sessionsToday: base.sessionsToday, day: base.day,
  };
  events.push({ kind: "started", phase: input.phase });
  return { state, events };
}

/** Hủy pha đang chạy (hoặc dừng module). Phần tập trung đã làm vẫn được ghi. Gọi lần hai không ghi thêm. */
export function cancel(s: MachineState, now: number): Step {
  if (s.phase === "idle") return { state: s, events: [] };
  const events = settle(s, now, false);
  const base = rollDay(s, now);
  return { state: { ...idleState(now), sessionsToday: base.sessionsToday, day: base.day }, events };
}

/** Đổi tên việc / taskId của phiên tập trung đang chạy (không đổi giờ). Không có phiên tập trung → giữ nguyên. */
export function retag(s: MachineState, patch: { task?: string; taskId?: string | null }): MachineState {
  if (s.phase !== "focus") return s;
  const task = patch.task === undefined ? s.task : cleanTaskName(patch.task);
  const taskId = patch.taskId === undefined ? s.taskId : patch.taskId === null ? undefined : cleanId(patch.taskId);
  return { ...s, task, taskId, label: task || undefined };
}

/**
 * Gọi khi có thể đã hết giờ (timer chạy, máy vừa dậy, đổi giờ). Chưa hết → giữ nguyên (nếu đồng hồ bị lùi quá xa thì đặt lại mốc
 * để không treo hàng giờ). Hết giờ → ghi nhận (focus), vào idle, hoặc giờ nghỉ nếu autoBreak.
 */
export function tick(s: MachineState, now: number, cfg: TickConfig = {}): Step {
  if (s.phase === "idle") return { state: s, events: [] };
  if (now < s.endsAt) {
    // Đồng hồ hệ thống bị lùi (còn lại nhiều hơn tổng): đặt lại mốc từ lúc này, không thổi phồng thời lượng.
    if (s.endsAt - now > s.totalMs + CLOCK_SLACK_MS) return { state: { ...s, startedAt: now, endsAt: now + s.totalMs }, events: [] };
    return { state: s, events: [] };
  }
  const events: MachineEvent[] = settle(s, now, true);
  events.push({ kind: "ended", phase: s.phase });
  let base = rollDay(s, now);
  if (s.phase === "focus") base = { ...base, sessionsToday: base.sessionsToday + 1 };
  const idle: MachineState = { ...idleState(now), sessionsToday: base.sessionsToday, day: base.day };
  const breakMin = cfg.breakMinutes;
  if (s.phase === "focus" && cfg.autoBreak && typeof breakMin === "number" && Number.isFinite(breakMin) && breakMin > 0) {
    const nxt = begin(idle, { phase: "break", minutes: breakMin }, now);
    return { state: nxt.state, events: [...events, ...nxt.events] };
  }
  return { state: idle, events };
}

/** Pha đang chạy được cất ra đĩa để sống qua lần khởi động lại app. `savedAt` = lần cuối biết chắc app còn chạy. */
export interface SavedRun { state: MachineState; savedAt: number }
/** Hết giờ trong lúc app tắt mà mở lại trong khoảng này thì vẫn báo; lâu hơn thì lời báo không còn ích gì. */
export const LATE_END_MS = 2 * 3600_000;
const MAX_RUN_MS = 7 * 86_400_000;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Dựng lại từ bản cất (dữ liệu lạ → đứng yên). Còn giờ → chạy tiếp nguyên mốc cũ. Đã hết giờ lúc app tắt → về idle; phiên tập trung
 * chỉ ghi phần tới `savedAt` (app tắt thì không biết người dùng còn làm hay không) và không tính là xong phiên.
 */
export function resume(raw: unknown, now: number): Step {
  const idle = idleState(now), r = raw as Partial<SavedRun> | null | undefined, s = r?.state;
  if (!s || typeof s !== "object" || !num(r?.savedAt)) return { state: idle, events: [] };
  const sessionsToday = s.day === idle.day && Number.isInteger(s.sessionsToday) && s.sessionsToday >= 0 ? s.sessionsToday : 0;
  const rest: MachineState = { ...idle, sessionsToday };
  if ((s.phase !== "focus" && s.phase !== "break" && s.phase !== "timer") || !num(s.startedAt) || !num(s.endsAt) || !num(s.totalMs)
    || s.totalMs <= 0 || s.totalMs > MAX_RUN_MS || Math.abs(s.endsAt - s.startedAt - s.totalMs) > 1000) return { state: rest, events: [] };
  const task = s.phase === "focus" ? cleanTaskName(s.task) : "";
  const run: MachineState = { ...rest, phase: s.phase, startedAt: s.startedAt, endsAt: s.endsAt, totalMs: s.totalMs, task, taskId: s.phase === "focus" ? cleanId(s.taskId) : undefined, label: cleanLabel(s.label) };
  if (now < run.endsAt) return { state: run, events: [] };
  const events = settle(run, Math.min(now, r!.savedAt!), false);
  if (now - run.endsAt <= LATE_END_MS) events.push({ kind: "ended", phase: s.phase });
  return { state: rest, events };
}

/** Lúc nên gọi `tick` tiếp theo (ms epoch), hoặc undefined khi idle (không cần timer). */
export const nextWakeAt = (s: MachineState): number | undefined => (s.phase === "idle" ? undefined : s.endsAt);
