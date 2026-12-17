import { app } from "electron";
import type { FeatureContext } from "../ipc-registry";
import { DATA_DIR } from "../paths";
import { mods } from "../app/context";
import { createFocusService, type FocusService, type FocusSettingsView } from "../focus/service";
import { setFocusBridge } from "../focus/suppress";
import { ID_RE, INVALID, parseApps, parseStart } from "../focus/validate";
import { fragmentOf } from "../settings-fragments";
import focusFragment from "../settings-fragments/focus";

/**
 * Feature "focus" (M8, Prompt 12.2): Phiên tập trung gắn tên việc, thống kê theo ngày, chặn THÔNG BÁO theo ứng dụng.
 * Kênh (FOCUS_CHANNELS trong core/m8-types.ts): state · start · stop · setTask · stats · setBlocked. Sự kiện main → renderer: `focus:state` (FocusSessionState).
 * Điều khiển module Pomodoro hiện có (kênh cũ pomodoro:begin / pomodoro:cancel vẫn chạy như cũ). Chi tiết: NOTES/tools-focus.md.
 */
/** Re-export cho tiện: người tích hợp nên import từ "../focus/suppress" (không kéo electron/context) khi gọi từ module khác. */
export { getFocusState as focusState, suppressFocusNotification } from "../focus/suppress";

export function register(f: FeatureContext): void {
  const svc = createFocusService({
    dir: DATA_DIR,
    runtime: () => mods.pomodoroMod,
    settings: (): FocusSettingsView => { const s = f.settings(); return { ...fragmentOf(s, focusFragment), focusMinutes: s.focusMinutes, breakMinutes: s.breakMinutes }; },
    log: (m) => f.log(m),
  });
  setFocusBridge({ suppress: (a) => svc.suppress(a), state: () => svc.state() });
  svc.onState((s) => f.broadcast("focus:state", s));
  if (svc.corruptBackup) f.log(`focus: focus.json hỏng, đã đổi tên thành ${svc.corruptBackup}`);
  app.on("before-quit", () => { svc.flush(); });

  f.handle("focus:state", () => svc.state());
  f.handle("focus:start", (_e, ...args) => {
    const p = parseStart(args[0]);
    if (!p) return INVALID;
    return svc.start(p);
  });
  f.handle("focus:stop", () => ({ ok: true, state: svc.stop() }));
  f.handle("focus:setTask", (_e, ...args) => {
    const [task, taskId] = args;
    if (typeof task !== "string" || task.length > 400) return INVALID;
    if (taskId !== undefined && taskId !== null && !(typeof taskId === "string" && ID_RE.test(taskId))) return INVALID;
    return { ok: true, state: svc.setTask(task, taskId as string | null | undefined) };
  });
  f.handle("focus:stats", () => svc.stats());
  f.handle("focus:setBlocked", (_e, ...args) => {
    const apps = parseApps(args[0]);
    if (!apps) return INVALID;
    return { ok: true, apps: svc.setBlocked(apps) };
  });

  let prevFocus = JSON.stringify(fragmentOf(f.settings(), focusFragment));
  f.onSettings((next) => {
    const cur = JSON.stringify(fragmentOf(next, focusFragment));
    if (cur !== prevFocus) { prevFocus = cur; svc.settingsChanged(); }
  });
}
