import { join } from "node:path";
import type { AdapterHooks } from "../adapters/agent-adapter";
import { ownsByCommand, type HookToAdd } from "./hook-json";
import { createJsonHooks, nodeCommand, type JsonAgentSpec } from "./json-hooks";

/**
 * Hook của Agent Island cho GitHub Copilot CLI: một file RIÊNG ~/.copilot/hooks/agent-island.json (hoặc $COPILOT_HOME/hooks/).
 * Nguồn: https://docs.github.com/en/copilot/how-tos/copilot-cli/use-hooks và .../reference/hooks-configuration (đọc 2026-12-17). Dạng:
 *   { "version": 1, "hooks": { "<sự kiện>": [ { "type": "command", "bash": "...", "powershell": "...", "timeoutSec": N } ] } }
 * Gỡ = xóa mục của mình; file chỉ còn { "version": 1 } thì sao lưu rồi xóa hẳn.
 * KHÔNG đăng ký preToolUse: tài liệu nói preToolUse "fail closed" (lỗi hook = chặn công cụ) — hook quan sát không được phép chặn.
 * ⚠️ Chưa kiểm chứng với Copilot CLI thật; schema stdin của permissionRequest tài liệu chưa nêu.
 */

export const COPILOT_EVENTS = ["sessionStart", "sessionEnd", "userPromptSubmitted", "postToolUse", "postToolUseFailure", "agentStop", "notification"] as const;
export const COPILOT_PERMISSION_EVENT = "permissionRequest";
export const COPILOT_HOOK_FILE = "agent-island-copilot-hook.js";

const timeoutOf = (ev: string) => (ev === COPILOT_PERMISSION_EVENT ? 600 : ev === "sessionEnd" ? 3 : 10);

/** Dòng PowerShell: đọc hết stdin (UTF-8) rồi pipe vào node (PowerShell không chắc chuyển stdin cho tiến trình con). */
export function copilotPowershell(hookJs: string, event: string): string {
  const p = hookJs.replace(/"/g, "");
  return `[Console]::InputEncoding = [Text.UTF8Encoding]::new($false); $d = [Console]::In.ReadToEnd(); $OutputEncoding = [Text.UTF8Encoding]::new($false); $d | & node "${p}" --source copilot --event ${event}`;
}

export function copilotEntries(hookJs: string, permissions: boolean): HookToAdd[] {
  const events: string[] = [...COPILOT_EVENTS, ...(permissions ? [COPILOT_PERMISSION_EVENT] : [])];
  return events.map((event) => ({
    event,
    entry: {
      type: "command",
      bash: nodeCommand(hookJs, `--source copilot --event ${event}`),
      powershell: copilotPowershell(hookJs, event),
      timeoutSec: timeoutOf(event),
    },
  }));
}

export const copilotSpec: JsonAgentSpec = {
  hookFileName: COPILOT_HOOK_FILE,
  hookSourceName: "copilot-hook.js",
  hookSourceEnv: "AGENT_ISLAND_COPILOT_HOOK",
  label: "tệp hook của GitHub Copilot CLI",
  missingDirMessage: "Không thấy thư mục GitHub Copilot CLI (~/.copilot). Hãy cài và chạy Copilot CLI một lần trước.",
  shape: "flat",
  configDir: (p) => p.copilotDir,
  configFile: (p) => join(p.copilotDir, "hooks", "agent-island.json"),
  base: { version: 1 },
  deleteWhenEmpty: ["version"],
  isOurs: ownsByCommand(["bash", "powershell"]),
  entries: (hookJs, _platform, permissions) => copilotEntries(hookJs, permissions),
  permissionEvent: COPILOT_PERMISSION_EVENT,
};

export const copilotHooks: AdapterHooks = createJsonHooks(copilotSpec);
