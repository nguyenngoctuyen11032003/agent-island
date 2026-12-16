import type { MainModule, ModuleContext } from "./host";

export interface PomodoroState {
  mode: "idle" | "focus" | "break" | "timer";
  endsAt: number;
  totalMs: number;
  label?: string;
  sessionsToday: number;
  day: string;
}

/** Ngày theo giờ địa phương (yyyy-mm-dd), không theo UTC. */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Đồng hồ tập trung + hẹn giờ. Phiên tập trung tự bật Không làm phiền. */
export function createPomodoro() {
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

  const finish = () => {
    if (!ctx) return;
    const was = st.mode;
    if (was === "focus") st = { ...st, sessionsToday: st.sessionsToday + 1 };
    ctx.emit({ key: "end", priority: 2, persistent: false, expiresAt: Date.now() + 15_000, summary: { icon: "bell", text: was === "focus" ? "Hết phiên tập trung" : was === "break" ? "Hết giờ nghỉ" : `Hết giờ: ${st.label ?? "hẹn giờ"}`, tone: "done" } });
    ctx.chime("done");
    st = { ...st, mode: "idle", endsAt: 0 };
    publish();
  };

  const mod: MainModule & { start(c: ModuleContext): void; begin(mode: "focus" | "break" | "timer", minutes: number, label?: string): void; cancel(): void; state(): PomodoroState } = {
    id: "pomodoro",
    requiredPermissions: [],
    start(c) {
      ctx = c;
      timer = setInterval(() => { if (st.mode !== "idle" && Date.now() >= st.endsAt) finish(); }, 1000);
      publish();
    },
    stop() { if (timer) clearInterval(timer); timer = undefined; ctx?.setDnd(false); ctx = undefined; st = { ...st, mode: "idle", endsAt: 0 }; },
    begin(mode, minutes, label) {
      // NaN/Infinity/≤0 thì không bao giờ hết giờ: bỏ qua.
      if (!Number.isFinite(minutes) || minutes <= 0) return;
      st = { ...st, mode, totalMs: minutes * 60_000, endsAt: Date.now() + minutes * 60_000, label };
      publish();
    },
    cancel() { st = { ...st, mode: "idle", endsAt: 0 }; publish(); },
    state: () => st,
  };
  return mod;
}
