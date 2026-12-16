import { execFile } from "node:child_process";
import type { FocusResult, FocusTarget } from "./index";

/**
 * Best-effort bằng AppleScript. TODO: chưa kiểm chứng trên macOS (dev trên Windows).
 * Đi ngược cây tiến trình của PID Claude để tìm ứng dụng cha (Terminal, iTerm2, Code).
 */
const APPS: Array<[RegExp, string]> = [
  [/iTerm/i, "iTerm"],
  [/Terminal/i, "Terminal"],
  [/Visual Studio Code|\/Code\b|Electron/i, "Visual Studio Code"],
];

function sh(cmd: string, args: string[]): Promise<string> {
  return new Promise((res) => execFile(cmd, args, { timeout: 5000 }, (e, out) => res(e ? "" : out)));
}

export async function focusWindow(t: FocusTarget): Promise<FocusResult> {
  let app = t.vscode ? "Visual Studio Code" : "";
  let pid = t.pid ?? 0;
  for (let i = 0; i < 12 && pid > 1 && !app; i++) {
    const cmd = await sh("ps", ["-o", "comm=", "-p", String(pid)]);
    const hit = APPS.find(([re]) => re.test(cmd));
    if (hit) app = hit[1];
    pid = parseInt((await sh("ps", ["-o", "ppid=", "-p", String(pid)])).trim(), 10) || 0;
  }
  if (!app) return { ok: false, message: "Không tìm thấy ứng dụng terminal của phiên này" };
  await sh("osascript", ["-e", `tell application "${app}" to activate`]);
  return { ok: true, message: `Đã mở ${app}` };
}
