import * as win from "./windows";
import * as mac from "./macos";

export interface FocusTarget {
  pid?: number;
  cwd: string;
  projectName: string;
  vscode: boolean;
  /** Tên phiên (agent đặt) để phân biệt nhiều cửa sổ cùng dự án. */
  title?: string;
  /** Nhãn môi trường từ xa ("WSL: Ubuntu"): có thì PID không có nghĩa trên máy này và không được dùng để dò cửa sổ. */
  envLabel?: string;
}

/** `reason` là mã máy ("closed" | "not-found" | "remote" | "blocked" | "unsupported" | "error"); `message` là lời giải thích tiếng Việt (rỗng khi thành công không cần nói gì). */
export interface FocusResult { ok: boolean; message: string; reason?: import("./window-pick").FocusReason }

/** Windows: khởi động sẵn tiến trình focus để lần bấm đầu cũng tức thì. */
export const prewarmFocus = (): void => { if (process.platform === "win32") win.prewarmFocus(); };
export const stopFocus = (): void => { if (process.platform === "win32") win.stopFocusWorker(); };

export const focusWindow: (t: FocusTarget) => Promise<FocusResult> =
  process.platform === "win32" ? win.focusWindow : process.platform === "darwin" ? mac.focusWindow : async () => ({ ok: false, message: "Focus chưa hỗ trợ hệ điều hành này", reason: "unsupported" as const });
