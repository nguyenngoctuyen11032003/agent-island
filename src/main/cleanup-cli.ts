import { app } from "electron";
import { uninstall } from "../cli/hooks-config";
import { uninstallCodexHooks } from "../cli/codex-hooks-config";
import { CLAUDE_SETTINGS, CODEX_HOOKS } from "./paths";

/** Cờ mà trình gỡ NSIS truyền cho chính Agent Island.exe (fuse RunAsNode TẮT nên không còn chạy script Node bằng exe). */
export const CLEANUP_HOOKS_FLAG = "--agent-island-cleanup-hooks";

/**
 * Trình gỡ chạy: "Agent Island.exe" --agent-island-cleanup-hooks
 * Chỉ gỡ ĐÚNG các mục hook của Agent Island khỏi ~/.claude/settings.json và ~/.codex/hooks.json (có sao lưu),
 * rồi thoát NGAY (không mở cửa sổ, không lấy khóa một-bản). Trả true nếu đã xử lý cờ này.
 * Mã thoát: 0 = xong, 1 = có tệp lỗi.
 */
export function runCleanupIfRequested(argv: readonly string[]): boolean {
  if (!argv.includes(CLEANUP_HOOKS_FLAG)) return false;
  let code = 0;
  const jobs: Array<[string, (file: string) => unknown]> = [[CLAUDE_SETTINGS, uninstall], [CODEX_HOOKS, uninstallCodexHooks]];
  for (const [file, fn] of jobs) {
    try { fn(file); } catch { code = 1; }
  }
  app.exit(code);
  return true;
}
