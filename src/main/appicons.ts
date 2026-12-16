import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";

/**
 * Icon thật của ứng dụng nơi agent đang chạy (VS Code, app Claude, terminal), lấy từ file .exe như Task Manager.
 * Ưu tiên tiến trình đang chạy (đúng bản người dùng đang dùng), sau đó các vị trí cài đặt thường gặp.
 */
export type IconSource = "vscode" | "desktop" | "cli";

const env = (k: string) => process.env[k] ?? "";
const CANDIDATES: Record<IconSource, string[]> = {
  vscode: [join(env("LOCALAPPDATA"), "Programs", "Microsoft VS Code", "Code.exe"), join(env("ProgramFiles"), "Microsoft VS Code", "Code.exe")],
  desktop: [join(env("LOCALAPPDATA"), "AnthropicClaude", "claude.exe"), join(env("LOCALAPPDATA"), "Programs", "Claude", "Claude.exe")],
  cli: [join(env("WINDIR"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), join(env("WINDIR"), "System32", "cmd.exe")],
};

/** Đường dẫn exe của các tiến trình đang chạy: Code, claude (app, không phải CLI), WindowsTerminal. */
function running(): Promise<Partial<Record<IconSource, string>>> {
  if (process.platform !== "win32") return Promise.resolve({});
  const ps = "Get-Process Code,claude,WindowsTerminal -ErrorAction SilentlyContinue | ? Path | select Name,Path -Unique | ConvertTo-Json -Compress";
  return new Promise((res) => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 15_000 }, (e, out) => {
    const r: Partial<Record<IconSource, string>> = {};
    try {
      const raw = JSON.parse(out || "[]") as { Name: string; Path: string } | Array<{ Name: string; Path: string }>;
      for (const p of Array.isArray(raw) ? raw : [raw]) {
        if (/^code$/i.test(p.Name)) r.vscode ??= p.Path;
        // claude.exe của CLI nằm trong .local\bin / npm: không phải app desktop.
        else if (/^claude$/i.test(p.Name) && !/\\\.local\\bin\\|\\npm\\|node_modules/i.test(p.Path)) r.desktop ??= p.Path;
        else if (/^windowsterminal$/i.test(p.Name)) r.cli ??= p.Path;
      }
    } catch { /* không có tiến trình nào */ }
    res(r);
  }));
}

let cache: Partial<Record<IconSource, string>> = {};
let at = 0;
let pending: Promise<Partial<Record<IconSource, string>>> | null = null;

export function appIcons(): Promise<Partial<Record<IconSource, string>>> {
  // Đủ cả ba thì giữ lâu; thiếu thì thử lại sau 1 phút (có thể người dùng vừa mở VS Code / app Claude).
  const ttl = Object.keys(cache).length === 3 ? 30 * 60_000 : 60_000;
  if (Date.now() - at < ttl) return Promise.resolve(cache);
  pending ??= (async () => {
    const live = await running();
    const out: Partial<Record<IconSource, string>> = { ...cache };
    for (const src of ["vscode", "desktop", "cli"] as IconSource[]) {
      if (out[src]) continue;
      const paths = [live[src], ...CANDIDATES[src]].filter((p): p is string => !!p && existsSync(p));
      for (const p of paths) {
        try { const img = await app.getFileIcon(p, { size: "normal" }); if (!img.isEmpty()) { out[src] = img.toDataURL(); break; } } catch { /* thử đường dẫn kế */ }
      }
    }
    cache = out; at = Date.now(); pending = null;
    return out;
  })();
  return pending;
}
