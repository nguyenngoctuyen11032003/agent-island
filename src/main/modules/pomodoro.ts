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
}

/** Ngày theo giờ địa phương (yyyy-mm-dd), không theo UTC. */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Đồng hồ tập trung + hẹn giờ. Phiên tập trung tự bật Không làm phiền. */
export interface PomodoroOptions {
  /** Phiên tập trung kết thúc (hết giờ, hủy, bị thay hoặc dừng module): `ms` là thời lượng THỰC. Chỉ gọi khi ms > 0. */
  onFocusDone?: (subject: string | undefined, ms: number) => void;
}

export function createPomodoro(opts: PomodoroOptions = {}) {
  let onFocusDone = opts.onFocusDone;
  let focusStartedAt = 0;
  let ctx: ContextRef | undefined;
  type ContextRef = ModuleContext;
  let st: PomodoroState = { mode: "idle", endsAt: 0, totalMs: 0, sessionsToday: 0, day: today() };
  let timer: NodeJS.Timeout | undefined;

  const publish = () => {
    if (!ctx) return;
    if (st.day !== today()) st = { ...st, sessionsToday: 0, day: today() };
    ctx.setData(st);
    if (st.mode === "idle") { ctx.remove("run"); ctx.setDnd(false); return; }
    const focus = st.mode === "focus";
    ctx.emit({ key: "run", priority: 3, persistent: true, summary: { icon: focus ? "focus" : st.mode === "break" ? "coffee" : "timer", text: focus ? "Tập trung" : st.mode === "break" ? "Nghỉ" : st.label ?? "Hẹn giờ", tone: focus ? "info" : "done", countdownTo: st.endsAt }, data: st });
    ctx.setDnd(focus);
  };

  /** Ghi thời lượng thực của phiên tập trung đang chạy (nếu có) rồi quên mốc bắt đầu. */
  const settleFocus = () => {
    if (st.mode !== "focus" || !focusStartedAt) return;
    const ms = Math.min(Math.max(0, Date.now() - focusStartedAt), st.totalMs);
    focusStartedAt = 0;
    if (ms <= 0) return;
    try { onFocusDone?.(st.subject, ms); } catch { /* callback của người tích hợp không được làm hỏng đồng hồ */ }
  };

  const finish = () => {
    if (!ctx) return;
    const was = st.mode;
    settleFocus();
    if (was === "focus") st = { ...st, sessionsToday: st.sessionsToday + 1 };
    ctx.emit({ key: "end", priority: 2, persistent: false, expiresAt: Date.now() + 15_000, summary: { icon: "bell", text: was === "focus" ? "Hết phiên tập trung" : was === "break" ? "Hết giờ nghỉ" : `Hết giờ: ${st.label ?? "hẹn giờ"}`, tone: "done" } });
    ctx.chime("done");
    st = { ...st, mode: "idle", endsAt: 0, subject: undefined };
    publish();
  };

  const mod: MainModule & {
    start(c: ModuleContext): void;
    begin(mode: "focus" | "break" | "timer", minutes: number, label?: string, subject?: string): void;
    cancel(): void;
    state(): PomodoroState;
    /** Đặt/thay callback ghi thời gian tập trung theo môn (người tích hợp nối vào dịch vụ học tập). */
    setOnFocusDone(fn: PomodoroOptions["onFocusDone"]): void;
  } = {
    id: "pomodoro",
    requiredPermissions: [],
    start(c) {
      ctx = c;
      timer = setInterval(() => { if (st.mode !== "idle" && Date.now() >= st.endsAt) finish(); }, 1000);
      publish();
    },
    stop() { settleFocus(); if (timer) clearInterval(timer); timer = undefined; ctx?.setDnd(false); ctx = undefined; st = { ...st, mode: "idle", endsAt: 0, subject: undefined }; },
    begin(mode, minutes, label, subject) {
      // NaN/Infinity/≤0 thì không bao giờ hết giờ: bỏ qua.
      if (!Number.isFinite(minutes) || minutes <= 0) return;
      settleFocus(); // phiên tập trung đang chạy bị thay: vẫn ghi phần đã tập trung
      const sub = mode === "focus" && typeof subject === "string" && subject.trim() ? subject.trim().slice(0, 40) : undefined;
      const now = Date.now();
      focusStartedAt = mode === "focus" ? now : 0;
      st = { ...st, mode, totalMs: minutes * 60_000, endsAt: now + minutes * 60_000, label, subject: sub };
      publish();
    },
    cancel() { settleFocus(); st = { ...st, mode: "idle", endsAt: 0, subject: undefined }; publish(); },
    setOnFocusDone(fn) { onFocusDone = fn; },
    state: () => st,
  };
  return mod;
}
