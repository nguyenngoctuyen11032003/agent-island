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

/** Electron yêu cầu truyền cùng path/args cho get và set thì openAtLogin mới đúng. */
export function electronAutostart(app: LoginItemApi, opts: { path?: string; args?: string[] } = {}): AutostartAdapter {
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
