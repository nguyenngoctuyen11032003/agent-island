import { join } from "node:path";
import type { AdapterHooks } from "../adapters/agent-adapter";
import { ownsByCommand, type HookToAdd } from "./hook-json";
import { createJsonHooks, nodeCommand, type JsonAgentSpec } from "./json-hooks";

/**
 * Hook của Agent Island trong ~/.cursor/hooks.json (Cursor).
 * Nguồn: tài liệu hooks mà https://cursor.com/docs/hooks chuyển hướng tới (đọc 2026-12-17). Dạng:
 *   { "version": 1, "hooks": { "<sự kiện>": [ { "command": "...", "timeout": <giây> } ] } }
 * ⚠️ Chưa kiểm chứng với Cursor thật (không có trên máy). Chỉ đăng ký hook QUAN SÁT; KHÔNG đăng ký beforeShellExecution/preToolUse
 * (hook quyền: JSON sai/rỗng có thể chặn lệnh) nên không có duyệt quyền từ island.
 */

export const CURSOR_EVENTS = ["sessionStart", "sessionEnd", "beforeSubmitPrompt", "afterShellExecution", "afterFileEdit", "stop"] as const;
export const CURSOR_HOOK_FILE = "agent-island-cursor-hook.js";

export const cursorHookCommand = (hookJs: string): string => nodeCommand(hookJs, "--source cursor");

export function cursorEntries(hookJs: string): HookToAdd[] {
  return CURSOR_EVENTS.map((event) => ({ event, entry: { command: cursorHookCommand(hookJs), timeout: 5 } }));
}

export const cursorSpec: JsonAgentSpec = {
  hookFileName: CURSOR_HOOK_FILE,
  hookSourceName: "cursor-hook.js",
  hookSourceEnv: "AGENT_ISLAND_CURSOR_HOOK",
  label: "hooks.json của Cursor",
  missingDirMessage: "Không thấy thư mục Cursor (~/.cursor). Hãy cài và mở Cursor một lần trước.",
  shape: "flat",
  configDir: (p) => p.cursorDir,
  configFile: (p) => join(p.cursorDir, "hooks.json"),
  base: { version: 1 },
  deleteWhenEmpty: ["version"],
  isOurs: ownsByCommand(["command"]),
  entries: (hookJs) => cursorEntries(hookJs),
};

export const cursorHooks: AdapterHooks = createJsonHooks(cursorSpec);
