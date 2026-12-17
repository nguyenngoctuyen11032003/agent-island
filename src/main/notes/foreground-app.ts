import { execFile as nodeExecFile } from "node:child_process";

/**
 * Tên ứng dụng của một cửa sổ (HWND), cho thẻ tự động của ghi nhanh. CHỈ lấy tên tiến trình, KHÔNG đọc tiêu đề cửa sổ.
 * Chạy một lần khi cần (PowerShell một lệnh, tự thoát): không có tiến trình nền, không tốn CPU lúc rảnh.
 * HWND đến từ foreground tracker (input/foreground-win.ts) lấy lúc bấm phím tắt.
 */

/** Lệnh PowerShell một dòng; HWND đã kiểm là số nguyên dương nên nội suy trực tiếp an toàn. Ra "pid|tên". */
export const appNameCommand = (hwnd: number): string =>
  "Add-Type -Namespace AI -Name W -MemberDefinition '[DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);';" +
  `$p=[uint32]0; [void][AI.W]::GetWindowThreadProcessId([IntPtr]${hwnd},[ref]$p);` +
  "if($p -gt 0){ $r=Get-Process -Id $p -ErrorAction SilentlyContinue; if($r){ [Console]::Out.Write(\"$p|\" + $r.ProcessName) } }";

/** "1234|Code" → "Code"; bỏ nếu là chính Agent Island (selfPid) hoặc dạng sai. */
export function parseAppReply(out: string, selfPid: number): string | null {
  const m = /^(\d{1,10})\|(.{1,100})$/s.exec(out.trim());
  if (!m) return null;
  if (Number(m[1]) === selfPid) return null;
  // eslint-disable-next-line no-control-regex
  const name = m[2]!.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return name || null;
}

export interface AppNameOptions {
  selfPid: number;
  platform?: NodeJS.Platform;
  execFile?: typeof nodeExecFile;
  timeoutMs?: number;
}

export function createAppNameReader(o: AppNameOptions): (hwnd: number) => Promise<string | null> {
  const platform = o.platform ?? process.platform;
  const exec = o.execFile ?? nodeExecFile;
  const timeout = o.timeoutMs ?? 5000;
  return (hwnd) => new Promise((resolve) => {
    if (platform !== "win32" || !Number.isInteger(hwnd) || hwnd <= 0 || hwnd > 0xffffffff) return resolve(null);
    try {
      exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", appNameCommand(hwnd)], { windowsHide: true, timeout, encoding: "utf8" },
        (err, stdout) => resolve(err ? null : parseAppReply(String(stdout), o.selfPid)));
    } catch { resolve(null); }
  });
}
