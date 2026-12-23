import { begin as mBegin, cancel as mCancel, idleState, resume as mResume, retag as mRetag, tick as mTick, type BeginInput, type MachineEvent, type MachineState, type SavedRun, type Step } from "../../core/focus-session";
import { DEFAULT_FOCUS_SETTINGS } from "../../core/m8-types";
import { fragmentOf } from "../settings-fragments";
import focusFragment from "../settings-fragments/focus";
import type { MainModule, ModuleContext } from "./host";

export interface PomodoroState {
  mode: "idle" | "focus" | "break" | "timer";
  endsAt: number;
  totalMs: number;
  label?: string;
  sessionsToday: number;
  day: string;
  /** M8: tên việc đang làm (chỉ pha tập trung), taskId từ việc cần làm, mốc bắt đầu. Trường THÊM: tương thích ngược. */
  task?: string;
  taskId?: string;
  startedAt?: number;
}

/** Sự kiện cho người nghe (Focus service): sự kiện của máy trạng thái + "changed" mỗi lần trạng thái được công bố. */
export type PomodoroEvent = MachineEvent | { kind: "changed" };

/** Nơi cất pha đang chạy (thiếu = không cất, như trong test). `save` không được ném. */
export interface RunStore { load(): unknown; save(v: SavedRun): void }
/** Đang tập trung thì cất lại theo nhịp này: app chết đột ngột chỉ mất tối đa chừng ấy trong thống kê. */
const HEARTBEAT_MS = 5 * 60_000;
const cleanLabelOf = (saved: unknown): string | undefined => { const l = (saved as Partial<SavedRun> | null)?.state?.label; return typeof l === "string" && l.trim() ? l.trim().slice(0, 80) : undefined; };
const TEXT = {
  vi: { focus: "Tập trung", break: "Nghỉ", timer: "Hẹn giờ", focusEnd: "Hết phiên tập trung", breakEnd: "Hết giờ nghỉ", timerEnd: (l?: string) => `Hết giờ: ${l ?? "hẹn giờ"}` },
  en: { focus: "Focus", break: "Break", timer: "Timer", focusEnd: "Focus session over", breakEnd: "Break is over", timerEnd: (l?: string) => `Time's up: ${l ?? "timer"}` },
};

/**
 * Đồng hồ tập trung + hẹn giờ. Phiên tập trung tự bật Không làm phiền (nếu `muteNotifications` của Focus bật, mặc định bật).
 * M8: logic chuyển pha nằm ở lõi thuần core/focus-session.ts; module này chỉ nối đồng hồ thật, Không làm phiền, island và callback.
 * Pha đang chạy được cất ra đĩa (`runs`): app khởi động lại (cập nhật, treo, tắt máy) thì chạy tiếp nguyên mốc cũ.
 * Một nhịp 1 s duy nhất, chỉ tồn tại khi đang chạy một pha (idle = không timer nào, khác bản cũ chạy nhịp cả lúc rảnh).
 */
export function createPomodoro(runs?: RunStore) {
  let ctx: ModuleContext | undefined;
  let m: MachineState = idleState(Date.now());
  let timer: NodeJS.Timeout | undefined;
  const listeners = new Set<(e: PomodoroEvent) => void>();
  /** Sự kiện sinh ra lúc dựng lại phiên cũ, khi dịch vụ Focus chưa kịp nối: giao cho người nghe đầu tiên. */
  let early: PomodoroEvent[] = [];
  let suspended = false, savedAt = 0;
  const persist = () => { if (suspended) return; savedAt = Date.now(); runs?.save({ state: m, savedAt }); };
  const text = () => { try { return ctx?.settings().language === "en" ? TEXT.en : TEXT.vi; } catch { return TEXT.vi; } };

  const view = (): PomodoroState => ({
    mode: m.phase, endsAt: m.endsAt, totalMs: m.totalMs, label: m.label, sessionsToday: m.sessionsToday, day: m.day,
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
        ctx.emit({ key: "run", priority: 3, persistent: true, summary: { icon: focus ? "timer" : m.phase === "break" ? "coffee" : "timer", text: focus ? m.task || text().focus : m.phase === "break" ? text().break : m.label ?? text().timer, tone: focus ? "info" : "done", countdownTo: m.endsAt }, data: view() });
        ctx.setDnd(focus && cfg().mute);
      }
    }
    notify({ kind: "changed" });
  };

  const disarm = () => { if (timer) { clearInterval(timer); timer = undefined; } };
  /** Nhịp 1 s CHỈ khi đang chạy một pha (idle = không timer nào). Dùng nhịp thay vì hẹn một lần để máy ngủ / đổi giờ hệ thống vẫn kết thúc đúng lúc. */
  const arm = () => {
    if (m.phase === "idle") { disarm(); return; }
    if (!timer) timer = setInterval(() => { apply(mTick(m, Date.now(), cfg())); if (m.phase === "focus" && Math.abs(Date.now() - savedAt) >= HEARTBEAT_MS) persist(); }, 1000);
  };

  /** Áp một bước của máy trạng thái: callback môn học, thông báo hết giờ, công bố, đặt lại timer. */
  const apply = (step: Step) => {
    if (step.state === m && step.events.length === 0) return; // không đổi gì (vd phút không hợp lệ): không công bố lại
    const before = m;
    m = step.state;
    persist();
    let ended = false;
    for (const e of step.events) {
      if (e.kind === "ended" && ctx) {
        ctx.emit({ key: "end", priority: 2, persistent: false, expiresAt: Date.now() + 15_000, summary: { icon: "bell", text: e.phase === "focus" ? text().focusEnd : e.phase === "break" ? text().breakEnd : text().timerEnd(before.label), tone: "done" } });
        ended = true;
      }
    }
    arm();
    // Báo sự kiện (record…) TRƯỚC "changed": người nghe nhận trạng thái mới thì thống kê đã cập nhật.
    if (listeners.size) for (const e of step.events) notify(e); else early.push(...step.events);
    publish();
    // Chuông "hết giờ" SAU publish(): publish() mới tắt DND do chính phiên tập trung bật; chuông phát trước đó bị chính DND đó nuốt (người dùng không nghe thấy hết giờ).
    if (ended) ctx?.chime("done");
  };

  const mod: MainModule & {
    start(c: ModuleContext): void;
    /** Trả false khi module đang tắt hoặc số phút không hợp lệ (không có gì chạy). */
    begin(mode: "focus" | "break" | "timer", minutes: number, label?: string): boolean;
    running(): boolean;
    /** Gọi khi app sắp thoát, trước `stop()`: cất pha đang chạy để lần mở sau chạy tiếp, không coi là hủy. */
    suspend(): void;
    /** M8: bắt đầu phiên tập trung có tên việc (+ taskId/môn). Trả false nếu số phút không hợp lệ. */
    beginFocus(i: { minutes: number; task?: string; taskId?: string }): boolean;
    /** M8: đổi tên việc/taskId của phiên tập trung đang chạy. */
    retag(patch: { task?: string; taskId?: string | null }): void;
    cancel(): void;
    state(): PomodoroState;
    /** M8: nghe sự kiện (record/ended/started/changed). Trả hàm hủy. Không tốn timer. */
    subscribe(fn: (e: PomodoroEvent) => void): () => void;
  } = {
    id: "pomodoro",
    requiredPermissions: [],
    start(c) {
      ctx = c;
      const saved = m.phase === "idle" ? runs?.load() : undefined;
      const back = saved === undefined ? undefined : mResume(saved, Date.now());
      if (!back) { arm(); publish(); return; }
      m = { ...m, label: cleanLabelOf(saved) }; // chỉ để lời báo "Hết giờ: …" có đúng tên
      apply(back);
    },
    running: () => ctx !== undefined,
    suspend() { persist(); suspended = true; },
    stop() {
      if (suspended) { disarm(); ctx?.setDnd(false); ctx = undefined; return; }
      const step = mCancel(m, Date.now());
      m = step.state;
      persist();
      disarm();
      ctx?.setDnd(false);
      ctx = undefined;
      for (const e of step.events) notify(e);
    },
    begin(mode, minutes, label) {
      const input: BeginInput = mode === "focus" ? { phase: "focus", minutes, task: typeof label === "string" ? label : undefined, label } : { phase: mode, minutes, label };
      if (!ctx) return false;
      const step = mBegin(m, input, Date.now());
      if (step.state === m) return false;
      apply(step);
      return true;
    },
    beginFocus(i) {
      if (!ctx) return false;
      const step = mBegin(m, { phase: "focus", minutes: i.minutes, task: i.task, taskId: i.taskId }, Date.now());
      if (step.state === m) return false;
      apply(step);
      return true;
    },
    retag(patch) { const next = mRetag(m, patch); if (next !== m) { m = next; persist(); publish(); } },
    cancel() { apply(mCancel(m, Date.now())); },
    subscribe(fn) { listeners.add(fn); const q = early; early = []; for (const e of q) { try { fn(e); } catch { /* người nghe hỏng */ } } return () => { listeners.delete(fn); }; },
    state: view,
  };
  return mod;
}
