/**
 * Tự khởi động cùng Windows qua adapter (Electron ghi HKCU\Software\Microsoft\Windows\CurrentVersion\Run,
 * tên giá trị mặc định = AppUserModelId "vn.ics.agent-island"). Logic tách khỏi Electron để test bằng adapter giả;
 * trình gỡ cài đặt NSIS (packaging/installer.nsh) xóa đúng giá trị đó.
 */
import { AUTOSTART_FLAG } from "../core/startup-delay";

export interface AutostartAdapter {
  isEnabled(): boolean;
  setEnabled(on: boolean): void;
}

/** Phần của Electron `app` mà adapter dùng. */
export interface LoginItemApi {
  getLoginItemSettings(o?: { path?: string; args?: string[] }): { openAtLogin: boolean; executableWillLaunchAtLogin?: boolean; launchItems?: unknown[] };
  setLoginItemSettings(o: { openAtLogin: boolean; path?: string; args?: string[] }): void;
}

/**
 * Tham số mặc định của mục tự khởi động: kèm cờ AUTOSTART_FLAG để app biết lần mở này do Windows đăng nhập (hàng đợi khởi động áp độ trễ
 * khởi động cấu hình được, core/startup-plan.ts). Mở bằng tay (menu Start, shortcut) KHÔNG có cờ nên không bị trễ.
 */
export const AUTOSTART_LOGIN_OPTS: { path?: string; args?: string[] } = { args: [AUTOSTART_FLAG] };

/** Electron yêu cầu truyền cùng path/args cho get và set thì openAtLogin mới đúng. */
export function electronAutostart(app: LoginItemApi, opts: { path?: string; args?: string[] } = AUTOSTART_LOGIN_OPTS): AutostartAdapter {
  return {
    isEnabled: () => { const s = app.getLoginItemSettings({ ...opts }); return s.executableWillLaunchAtLogin ?? s.openAtLogin; },
    setEnabled: (on) => app.setLoginItemSettings({ openAtLogin: on, ...opts }),
  };
}

const msg = (e: unknown) => (e as Error)?.message ?? String(e);

export type ReconcileResult = { ok: true; changed: boolean; enabled: boolean } | { ok: false; error: string };

/** Đưa trạng thái hệ thống về đúng cài đặt; chỉ ghi khi lệch. */
export function reconcileAutostart(a: AutostartAdapter, wanted: boolean): ReconcileResult {
  try {
    if (a.isEnabled() === wanted) return { ok: true, changed: false, enabled: wanted };
    a.setEnabled(wanted);
    return { ok: true, changed: true, enabled: a.isEnabled() };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}

export interface AutostartStatus { wanted: boolean; actual: boolean | null; inSync: boolean; error?: string }

export function autostartStatus(a: AutostartAdapter, wanted: boolean): AutostartStatus {
  try {
    const actual = a.isEnabled();
    return { wanted, actual, inSync: actual === wanted };
  } catch (e) {
    return { wanted, actual: null, inSync: false, error: msg(e) };
  }
}

// ---------------------------------------------------------------- Đăng ký thật cho bản đóng gói

/** Cờ gắn vào lệnh Run: app biết mình được Windows mở lúc đăng nhập (hoãn việc nặng theo độ trễ cấu hình, xem core/startup-plan.ts). */
export const AUTOSTART_ARGS: readonly string[] = [AUTOSTART_FLAG];

/**
 * Trạng thái mục đăng nhập trong hệ thống (đọc từ Electron):
 *  - registered: có mục Run cho exe này (dù đúng hay khác cờ, dù người dùng đã tắt trong Windows Settings › Startup apps);
 *  - enabled: mục đó đang BẬT (không bị tắt trong Startup apps);
 *  - current: mục đúng đường dẫn hiện tại + cờ --autostart.
 */
export interface LoginState { registered: boolean; enabled: boolean; current: boolean }

export function readLoginState(app: LoginItemApi, opts: { path?: string; args?: string[] }): LoginState {
  const s = app.getLoginItemSettings({ ...opts });
  const current = !!s.openAtLogin;
  const items = Array.isArray(s.launchItems) ? s.launchItems.length : 0;
  const registered = current || s.executableWillLaunchAtLogin === true || items > 0;
  const enabled = s.executableWillLaunchAtLogin ?? current;
  return { registered, enabled, current };
}

export type AutostartAction =
  | { type: "none" }
  | { type: "enable" }
  | { type: "disable" }
  /** Người dùng đã tắt trong Windows Settings › Startup apps: KHÔNG bật lại, chỉ cập nhật cài đặt của app cho khớp. */
  | { type: "adopt-off" };

/**
 * Quyết định khi khởi động (THUẦN). `canRegister` = bản đóng gói (dev/portable không đăng ký exe của Electron).
 * Chỉ ghi khi cần: chưa đăng ký (cài mới / đường dẫn đổi sau cập nhật), hoặc mục cũ thiếu cờ --autostart.
 */
export function planAutostart(i: { wanted: boolean; canRegister: boolean; state: LoginState }): AutostartAction {
  if (!i.canRegister) return { type: "none" };
  const { registered, enabled, current } = i.state;
  if (!i.wanted) return registered ? { type: "disable" } : { type: "none" };
  if (!registered) return { type: "enable" };
  if (!enabled) return { type: "adopt-off" };
  return current ? { type: "none" } : { type: "enable" };
}

/** Chỉ bản NSIS đã cài mới đăng ký: không dev (exe electron.exe), không portable (đường dẫn tạm đổi mỗi lần chạy). */
export function canRegisterAutostart(o: { isPackaged: boolean; env: NodeJS.ProcessEnv; platform: string }): boolean {
  return o.isPackaged && o.platform === "win32" && !o.env.PORTABLE_EXECUTABLE_FILE;
}

export interface BootAutostartResult { action: AutostartAction["type"]; settingsAutostart: boolean; error?: string }

/** Chạy khi khởi động (sau khi island đã hiện). Trả giá trị `autostart` mà cài đặt nên có sau đó. */
export function applyBootAutostart(app: LoginItemApi, o: { wanted: boolean; canRegister: boolean; execPath?: string }): BootAutostartResult {
  const opts = { ...(o.execPath ? { path: o.execPath } : {}), args: [...AUTOSTART_ARGS] };
  try {
    const action = planAutostart({ wanted: o.wanted, canRegister: o.canRegister, state: o.canRegister ? readLoginState(app, opts) : { registered: false, enabled: false, current: false } });
    if (action.type === "enable") app.setLoginItemSettings({ openAtLogin: true, ...opts });
    else if (action.type === "disable") {
      app.setLoginItemSettings({ openAtLogin: false, ...opts });
      app.setLoginItemSettings({ openAtLogin: false }); // mục cũ không có cờ
    }
    return { action: action.type, settingsAutostart: action.type === "adopt-off" ? false : o.wanted };
  } catch (e) { return { action: "none", settingsAutostart: o.wanted, error: msg(e) }; }
}

/** Người dùng đổi công tắc trong app: ghi ngay (chỉ khi được phép đăng ký). */
export function setUserAutostart(app: LoginItemApi, on: boolean, canRegister: boolean, execPath?: string): void {
  if (!canRegister) return;
  const opts = { ...(execPath ? { path: execPath } : {}), args: [...AUTOSTART_ARGS] };
  app.setLoginItemSettings({ openAtLogin: on, ...opts });
  if (!on) app.setLoginItemSettings({ openAtLogin: false });
}
