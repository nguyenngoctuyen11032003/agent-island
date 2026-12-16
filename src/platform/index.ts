import * as win from "./windows";
import * as mac from "./macos";

export interface FocusTarget {
  pid?: number;
  cwd: string;
  projectName: string;
  vscode: boolean;
}

export interface FocusResult { ok: boolean; message: string }

/** Windows: khởi động sẵn tiến trình focus để lần bấm đầu cũng tức thì. */
export const prewarmFocus = (): void => { if (process.platform === "win32") win.prewarmFocus(); };
export const stopFocus = (): void => { if (process.platform === "win32") win.stopFocusWorker(); };

export const focusWindow: (t: FocusTarget) => Promise<FocusResult> =
  process.platform === "win32" ? win.focusWindow : process.platform === "darwin" ? mac.focusWindow : async () => ({ ok: false, message: "Focus chưa hỗ trợ hệ điều hành này" });
