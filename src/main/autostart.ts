import { AUTOSTART_FLAG } from "../core/startup-delay";

/**
 * Tự khởi động cùng Windows qua adapter (Electron ghi HKCU\Software\Microsoft\Windows\CurrentVersion\Run,
 * tên giá trị mặc định = AppUserModelId "vn.ics.agent-island"). Logic tách khỏi Electron để test bằng adapter giả;
 * trình gỡ cài đặt NSIS (packaging/installer.nsh) xóa đúng giá trị đó.
 */
export interface AutostartAdapter {
  isEnabled(): boolean;
  setEnabled(on: boolean): void;
}

/** Phần của Electron `app` mà adapter dùng. */
export interface LoginItemApi {
  getLoginItemSettings(o?: { path?: string; args?: string[] }): { openAtLogin: boolean };
  setLoginItemSettings(o: { openAtLogin: boolean; path?: string; args?: string[] }): void;
}

/**
 * Tham số mặc định của mục tự khởi động: kèm cờ AUTOSTART_FLAG để app biết lần mở này do Windows đăng nhập (g12-install: khởi động trễ,
 * src/main/startup/). Mở bằng tay (menu Start, shortcut) KHÔNG có cờ nên không bị trễ.
 */
export const AUTOSTART_LOGIN_OPTS: { path?: string; args?: string[] } = { args: [AUTOSTART_FLAG] };

/** Electron yêu cầu truyền cùng path/args cho get và set thì openAtLogin mới đúng. */
export function electronAutostart(app: LoginItemApi, opts: { path?: string; args?: string[] } = AUTOSTART_LOGIN_OPTS): AutostartAdapter {
  return {
    isEnabled: () => app.getLoginItemSettings({ ...opts }).openAtLogin,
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

/**
 * Áp cài đặt "tự khởi động" cùng cờ trễ. Bật → luôn ghi lại (sửa cả mục cũ không có cờ do bản trước hoặc do chỗ khác ghi không kèm cờ;
 * chỉ tốn một lần ghi nhỏ mỗi lần mở app của người đã bật). Tắt → chỉ ghi khi hệ thống đang bật (không đụng registry khi không cần).
 */
export function applyAutostart(a: AutostartAdapter, wanted: boolean): ReconcileResult {
  if (!wanted) return reconcileAutostart(a, false);
  try {
    a.setEnabled(true);
    return { ok: true, changed: true, enabled: a.isEnabled() };
  } catch (e) {
    return { ok: false, error: msg(e) };
  }
}
