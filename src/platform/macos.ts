import { execFile } from "node:child_process";
import type { FocusResult, FocusTarget } from "./index";

/**
 * Best-effort bằng AppleScript. TODO: chưa kiểm chứng trên macOS (dev trên Windows).
 * Đi ngược cây tiến trình của PID Claude để tìm ứng dụng cha (Terminal, iTerm2, Code).
 */
const APPS: Array<[RegExp, string]> = [
  [/\/iTerm\.app\/|iTerm2?$/i, "iTerm"],
  [/\/Terminal\.app\/|\/Terminal$/i, "Terminal"],
  // Binary chính của VS Code tên là "Electron"; chỉ nhận khi nằm trong Visual Studio Code.app (không bắt nhầm app Electron khác).
  [/Visual Studio Code\.app\/|\/Code Helper/i, "Visual Studio Code"],
  [/\/Cursor\.app\//i, "Cursor"],
  [/\/Warp\.app\//i, "Warp"],
  [/\/Ghostty\.app\//i, "Ghostty"],
  [/\/WezTerm\.app\//i, "WezTerm"],
  [/\/Claude\.app\//i, "Claude"],
];

/** Tên ứng dụng (dùng cho AppleScript `activate`) từ đường dẫn `ps -o comm=`; null nếu không phải app đã biết. */
export function appFor(comm: string): string | null {
  return APPS.find(([re]) => re.test(comm.trim()))?.[1] ?? null;
}

function sh(cmd: string, args: string[]): Promise<string> {
  return new Promise((res) => execFile(cmd, args, { timeout: 5000 }, (e, out) => res(e ? "" : out)));
}

export async function focusWindow(t: FocusTarget): Promise<FocusResult> {
  if (t.envLabel) return { ok: false, message: "Phiên này chạy ở môi trường khác (WSL/SSH/container) nên không tìm được cửa sổ của nó trên máy này.", reason: "remote" };
  let app = t.vscode ? "Visual Studio Code" : "";
  let pid = t.pid ?? 0;
  for (let i = 0; i < 12 && pid > 1 && !app; i++) {
    const cmd = await sh("ps", ["-o", "comm=", "-p", String(pid)]);
    app = appFor(cmd) ?? "";
    pid = parseInt((await sh("ps", ["-o", "ppid=", "-p", String(pid)])).trim(), 10) || 0;
  }
  if (!app) return { ok: false, message: "Không tìm thấy ứng dụng terminal của phiên này", reason: "not-found" };
  await sh("osascript", ["-e", `tell application "${app}" to activate`]);
  return { ok: true, message: `Đã mở ${app}` };
}
