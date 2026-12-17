import type { WebPreferences } from "electron";

/**
 * `webPreferences` AN TOÀN dùng chung cho MỌI BrowserWindow (M10 / 14.6). Test quét mã (tests/security/window-prefs.test.ts) bắt buộc mọi
 * `new BrowserWindow` đi qua `secureWebPreferences(...)`; cờ nguy hiểm bị ghi đè lại giá trị an toàn kể cả khi `extra` cố đặt.
 *
 * Preload của app chỉ import `electron` (contextBridge/ipcRenderer/webUtils) nên `sandbox: true` dùng được cho mọi cửa sổ: KHÔNG có ngoại lệ.
 */
export const SECURE_FLAGS = {
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  experimentalFeatures: false,
  safeDialogs: true,
  navigateOnDragDrop: false,
} as const;

/** Tùy chọn cửa sổ được phép chỉnh (hiệu năng/đường preload); mọi cờ trong SECURE_FLAGS luôn thắng. */
export interface WindowPrefsExtra {
  preload?: string;
  backgroundThrottling?: boolean;
}

export function secureWebPreferences(extra: WindowPrefsExtra = {}): WebPreferences {
  const out: WebPreferences = {};
  if (extra.preload !== undefined) out.preload = extra.preload;
  if (extra.backgroundThrottling !== undefined) out.backgroundThrottling = extra.backgroundThrottling;
  return { ...out, ...SECURE_FLAGS };
}

/** Kiểm một đối tượng webPreferences đã dựng: trả danh sách cờ sai (rỗng = đạt). Dùng trong test và ở lúc chạy để cảnh báo. */
export function insecurePrefs(p: WebPreferences | undefined): string[] {
  const bad: string[] = [];
  const o = (p ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(SECURE_FLAGS)) if (o[k] !== v) bad.push(k);
  return bad;
}
