import { begin as mBegin, cancel as mCancel, idleState, retag as mRetag, tick as mTick, type BeginInput, type MachineEvent, type MachineState, type Step } from "../../core/focus-session";
import { DEFAULT_FOCUS_SETTINGS } from "../../core/m8-types";
import { fragmentOf } from "../settings-fragments";
import focusFragment from "../settings-fragments/focus";
import type { MainModule, ModuleContext } from "./host";

export interface PomodoroState {
  mode: "idle" | "focus" | "break" | "timer";
  endsAt: number;
  totalMs: number;
  label?: string;
  /** Môn học gắn vào phiên tập trung (id trong StudySubject). */
  subject?: string;
  sessionsToday: number;
  day: string;
  /** M8: tên việc đang làm (chỉ pha tập trung), taskId từ việc cần làm, mốc bắt đầu. Trường THÊM: tương thích ngược. */
  task?: string;
  taskId?: string;
  startedAt?: number;
}

/** Sự kiện cho người nghe (Focus service): sự kiện của máy trạng thái + "changed" mỗi lần trạng thái được công bố. */
export type PomodoroEvent = MachineEvent | { kind: "changed" };

/**
 * Đồng hồ tập trung + hẹn giờ. Phiên tập trung tự bật Không làm phiền (nếu `muteNotifications` của Focus bật, mặc định bật).
 * M8: logic chuyển pha nằm ở lõi thuần core/focus-session.ts; module này chỉ nối đồng hồ thật, Không làm phiền, island và callback.
 * Một nhịp 1 s duy nhất, chỉ tồn tại khi đang chạy một pha (idle = không timer nào, khác bản cũ chạy nhịp cả lúc rảnh).
 */
export interface PomodoroOptions {
  /** Phiên tập trung kết thúc (hết giờ, hủy, bị thay hoặc dừng module): `ms` là thời lượng THỰC. Chỉ gọi khi ms > 0. */
  onFocusDone?: (subject: string | undefined, ms: number) => void;
}

export function createPomodoro(opts: PomodoroOptions = {}) {
  let onFocusDone = opts.onFocusDone;
  let ctx: ModuleContext | undefined;
  let m: MachineState = idleState(Date.now());
  let timer: NodeJS.Timeout | undefined;
  const listeners = new Set<(e: PomodoroEvent) => void>();

  const view = (): PomodoroState => ({
    mode: m.phase, endsAt: m.endsAt, totalMs: m.totalMs, label: m.label, subject: m.subject, sessionsToday: m.sessionsToday, day: m.day,
    ...(m.phase === "focus" ? { task: m.task, taskId: m.taskId, startedAt: m.startedAt } : {}),
  });
  const cfg = () => {
    try {
      const s = ctx?.settings();
      const f = s ? fragmentOf(s, focusFragment) : DEFAULT_FOCUS_SETTINGS;
      const bm = s?.breakMinutes;
      return { autoBreak: !!f.autoBreak, breakMinutes: typeof bm === "number" && bm > 0 ? bm : 5, mute: f.muteNotifications !== false };
    } catch { return { autoBreak: false, breakMinutes: 5, mute: true }; }
  };
  const notify = (e: PomodoroEvent) => { for (const fn of [...listeners]) { try { fn(e); } catch { /* người nghe hỏng không làm hỏng đồng hồ */ } } };

  const publish = () => {
    if (ctx) {
      ctx.setData(view());
      if (m.phase === "idle") { ctx.remove("run"); ctx.setDnd(false); }
      else {
        const focus = m.phase === "focus";
        ctx.emit({ key: "run", priority: 3, persistent: true, summary: { icon: focus ? "focus" : m.phase === "break" ? "coffee" : "timer", text: focus ? m.task || "Tập trung" : m.phase === "break" ? "Nghỉ" : m.label ?? "Hẹn giờ", tone: focus ? "info" : "done", countdownTo: m.endsAt }, data: view() });
        ctx.setDnd(focus && cfg().mute);
      }
    }
    notify({ kind: "changed" });
  };

  const disarm = () => { if (timer) { clearInterval(timer); timer = undefined; } };
  /** Nhịp 1 s CHỈ khi đang chạy một pha (idle = không timer nào). Dùng nhịp thay vì hẹn một lần để máy ngủ / đổi giờ hệ thống vẫn kết thúc đúng lúc. */
  const arm = () => {
    if (m.phase === "idle") { disarm(); return; }
    if (!timer) timer = setInterval(() => apply(mTick(m, Date.now(), cfg())), 1000);
  };

  /** Áp một bước của máy trạng thái: callback môn học, thông báo hết giờ, công bố, đặt lại timer. */
  const apply = (step: Step) => {
    if (step.state === m && step.events.length === 0) return; // không đổi gì (vd phút không hợp lệ): không công bố lại
    const before = m;
    m = step.state;
    let ended = false;
    for (const e of step.events) {
      if (e.kind === "record") { try { onFocusDone?.(e.record.subject, e.record.ms); } catch { /* callback của người tích hợp không được làm hỏng đồng hồ */ } }
      if (e.kind === "ended" && ctx) {
        ctx.emit({ key: "end", priority: 2, persistent: false, expiresAt: Date.now() + 15_000, summary: { icon: "bell", text: e.phase === "focus" ? "Hết phiên tập trung" : e.phase === "break" ? "Hết giờ nghỉ" : `Hết giờ: ${before.label ?? "hẹn giờ"}`, tone: "done" } });
        ended = true;
      }
    }
    arm();
    // Báo sự kiện (record…) TRƯỚC "changed": người nghe nhận trạng thái mới thì thống kê đã cập nhật.
    for (const e of step.events) notify(e);
    publish();
    // Chuông "hết giờ" SAU publish(): publish() mới tắt DND do chính phiên tập trung bật; chuông phát trước đó bị chính DND đó nuốt (người dùng không nghe thấy hết giờ).
    if (ended) ctx?.chime("done");
  };

  const mod: MainModule & {
    start(c: ModuleContext): void;
    begin(mode: "focus" | "break" | "timer", minutes: number, label?: string, subject?: string): void;
    /** M8: bắt đầu phiên tập trung có tên việc (+ taskId/môn). Trả false nếu số phút không hợp lệ. */
    beginFocus(i: { minutes: number; task?: string; taskId?: string; subject?: string }): boolean;
    /** M8: đổi tên việc/taskId của phiên tập trung đang chạy. */
    retag(patch: { task?: string; taskId?: string | null }): void;
    cancel(): void;
    state(): PomodoroState;
    /** Đặt/thay callback ghi thời gian tập trung theo môn (người tích hợp nối vào dịch vụ học tập). */
    setOnFocusDone(fn: PomodoroOptions["onFocusDone"]): void;
    /** M8: nghe sự kiện (record/ended/started/changed). Trả hàm hủy. Không tốn timer. */
    subscribe(fn: (e: PomodoroEvent) => void): () => void;
  } = {
    id: "pomodoro",
    requiredPermissions: [],
    start(c) { ctx = c; arm(); publish(); },
    stop() {
      const step = mCancel(m, Date.now());
      m = step.state;
      for (const e of step.events) if (e.kind === "record") { try { onFocusDone?.(e.record.subject, e.record.ms); } catch { /* bỏ qua */ } }
      disarm();
      ctx?.setDnd(false);
      ctx = undefined;
      for (const e of step.events) notify(e);
    },
    begin(mode, minutes, label, subject) {
      const input: BeginInput = mode === "focus" ? { phase: "focus", minutes, task: typeof label === "string" ? label : undefined, label, subject } : { phase: mode, minutes, label };
      apply(mBegin(m, input, Date.now()));
    },
    beginFocus(i) {
      const step = mBegin(m, { phase: "focus", minutes: i.minutes, task: i.task, taskId: i.taskId, subject: i.subject }, Date.now());
      if (step.state === m) return false;
      apply(step);
      return true;
    },
    retag(patch) { const next = mRetag(m, patch); if (next !== m) { m = next; publish(); } },
    cancel() { apply(mCancel(m, Date.now())); },
    setOnFocusDone(fn) { onFocusDone = fn; },
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    state: view,
  };
  return mod;
}
