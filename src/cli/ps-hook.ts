import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * hook.ps1: hook cho máy Windows không có Node.js (Claude Code và Codex). Ở đây chỉ có: tên tệp, dòng lệnh ghi vào cấu hình, và chép tệp.
 * Dòng lệnh phải chạy được dù công cụ gọi qua Git Bash, cmd hay PowerShell: chỉ dùng ngoặc kép, không biến, không toán tử riêng của shell nào.
 */
export const PS_HOOK_NAME = "hook.ps1";
/** powershell.exe khởi động mất vài trăm ms tới vài giây (diệt virus quét): hạn của hook sự kiện phải rộng hơn hook Node (5 s). */
export const PS_HOOK_TIMEOUT_S = 15;

/** hook.ps1 nằm cạnh tệp hook JS (nguồn trong hook/ cũng như bản chép trong thư mục dữ liệu). */
export const psHookPath = (besideFile: string): string => besideFile.replace(/[^\\/]*$/, PS_HOOK_NAME);

export function powershellCommand(ps1: string): string {
  // UNC (\\máy\chia sẻ): Git Bash nuốt bớt dấu \ trong ngoặc kép, dùng / thì cả ba shell đều hiểu.
  const p = ps1.startsWith("\\\\") ? ps1.replace(/\\/g, "/") : ps1;
  return `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${p.replace(/"/g, "")}"`;
}

export const isPsCommand = (command: string): boolean => /-File\s+"[^"]+\.ps1"/i.test(command);

/** `$` và dấu huyền trong ngoặc kép bị Git Bash/PowerShell diễn giải: không có cách viết nào đúng cho cả ba shell. */
export const psQuotable = (ps1: string): boolean => !/[$`"]/.test(ps1);

/** Dùng được hook.ps1 không: Windows, đã chép, và đường dẫn viết được vào dòng lệnh. */
export const psHookUsable = (ps1: string, platform: NodeJS.Platform = process.platform): boolean => platform === "win32" && psQuotable(ps1) && existsSync(ps1);

/**
 * Chép hook.ps1 (cạnh `jsSource`) vào `dataDir` nếu khác nội dung. Không có nguồn thì bỏ qua. Ghi nội dung thay vì copyFile để không mang theo
 * "đánh dấu tải từ mạng" (Zone.Identifier) của bản zip.
 */
export function deployPsHook(jsSource: string, dataDir: string): boolean {
  const from = psHookPath(jsSource);
  if (!existsSync(from)) return false;
  const to = join(dataDir, PS_HOOK_NAME);
  const next = readFileSync(from);
  try { if (existsSync(to) && readFileSync(to).equals(next)) return false; } catch { /* ghi lại */ }
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, next);
  return true;
}
