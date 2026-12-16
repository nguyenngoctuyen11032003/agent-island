import { execFile } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

/**
 * Adapter app Claude desktop. KHẢO SÁT (Windows, MSIX):
 *  - Không có hook công khai cho app.
 *  - Phiên "Code" của app lưu ở  %LOCALAPPDATA%\Claude-Data\<pkg>\claude-code-sessions\<acct>\<org>\local_*.json
 *    với: cliSessionId (= session_id của hook), cwd, title, lastActivityAt, lastTurnEdgeAt, isArchived.
 *  - Chỉ đọc đúng các trường đó (file chứa cả cấu hình MCP, không đọc/lưu các phần khác).
 * Adapter KHÔNG suy ra trạng thái running/waiting: chỉ gắn nhãn nguồn + tiêu đề cho phiên đã thấy qua hook.
 * TODO: chưa kiểm chứng khi app đang chạy (lúc khảo sát app đã đóng); macOS: ~/Library/Application Support/Claude chưa khảo sát.
 */
export interface DesktopSessionInfo {
  cliSessionId: string;
  cwd: string;
  title?: string;
  lastActivityAt: number;
}

function roots(): string[] {
  const out: string[] = [];
  if (process.platform === "win32") {
    const local = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
    const data = join(local, "Claude-Data");
    if (existsSync(data)) for (const d of safeDir(data)) out.push(join(data, d, "claude-code-sessions"));
  } else if (process.platform === "darwin") {
    out.push(join(homedir(), "Library", "Application Support", "Claude", "claude-code-sessions"));
  }
  return out.filter(existsSync);
}

const safeDir = (p: string): string[] => { try { return readdirSync(p); } catch { return []; } };

const mtimes = new Map<string, number>();
const cache = new Map<string, DesktopSessionInfo>();

/** Đọc các phiên desktop thay đổi trong `sinceMs` gần đây (mặc định 24 giờ). */
export function readDesktopSessions(sinceMs = 24 * 3600_000, now = Date.now(), rootDirs: string[] = roots()): DesktopSessionInfo[] {
  const found: DesktopSessionInfo[] = [];
  const live = new Set<string>();
  for (const root of rootDirs) {
    for (const acct of safeDir(root)) for (const org of safeDir(join(root, acct))) {
      const dir = join(root, acct, org);
      for (const f of safeDir(dir)) {
        if (!f.startsWith("local_") || !f.endsWith(".json")) continue;
        const p = join(dir, f);
        try {
          const m = statSync(p).mtimeMs;
          if (now - m > sinceMs) continue;
          live.add(p);
          if (mtimes.get(p) !== m) {
            const j = JSON.parse(readFileSync(p, "utf8"));
            mtimes.set(p, m);
            if (typeof j.cliSessionId === "string" && !j.isArchived) {
              cache.set(p, { cliSessionId: j.cliSessionId, cwd: String(j.cwd ?? ""), title: typeof j.title === "string" ? j.title : undefined, lastActivityAt: Number(j.lastActivityAt) || m });
            } else cache.delete(p);
          }
          const c = cache.get(p);
          if (c) found.push(c);
        } catch { /* file đang được ghi: bỏ qua lượt này */ }
      }
    }
  }
  // File đã xóa/hết hạn: bỏ khỏi cache để không phình theo thời gian chạy.
  for (const p of mtimes.keys()) if (!live.has(p)) { mtimes.delete(p); cache.delete(p); }
  return found;
}

/** Cho kiểm thử rò rỉ. */
export const desktopCacheSize = () => mtimes.size;

/** App desktop có đang mở không (qua tiến trình). Trả null nếu không xác định được. */
export function isDesktopAppRunning(): Promise<boolean | null> {
  return new Promise((resolve) => {
    if (process.platform === "win32") {
      // Claude.exe của app (Electron); các tiến trình `claude` của CLI/VS Code có tên khác đường dẫn.
      execFile("powershell.exe", ["-NoProfile", "-Command", "(Get-Process -Name Claude -ErrorAction SilentlyContinue | Where-Object { $_.Path -match 'WindowsApps|AnthropicClaude|Programs.Claude' } | Measure-Object).Count"], { timeout: 5000, windowsHide: true }, (e, out) => {
        if (e) return resolve(null);
        resolve(parseInt(out.trim(), 10) > 0);
      });
    } else if (process.platform === "darwin") {
      execFile("pgrep", ["-x", "Claude"], { timeout: 3000 }, (e) => resolve(!e));
    } else resolve(null);
  });
}
