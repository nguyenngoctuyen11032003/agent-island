import { join } from "node:path";
import type { AdapterHooks } from "../adapters/agent-adapter";
import { ownsByCommand, type HookToAdd } from "./hook-json";
import { createJsonHooks, nodeCommand, type JsonAgentSpec } from "./json-hooks";

/**
 * Hook của Agent Island trong ~/.gemini/settings.json (Gemini CLI).
 * Nguồn: https://geminicli.com/docs/hooks/ và /docs/hooks/reference/ (đọc 2026-12-17). Dạng:
 *   { "hooks": { "<Sự kiện>": [ { "matcher": "*", "hooks": [ { "name", "type": "command", "command", "timeout": <ms> } ] } ] } }
 * Mục của mình nhận diện bằng "agent-island" trong lệnh (file hook chép vào ~/.agent-island/agent-island-gemini-hook.js).
 * Gemini KHÔNG có hook xin quyền (Notification chỉ để quan sát) nên không cài hook quyền.
 */

/** Sự kiện cần theo dõi. BeforeModel/AfterModel/BeforeToolSelection/PreCompress bỏ qua: chạy rất dày, không đổi trạng thái phiên. */
export const GEMINI_EVENTS = ["SessionStart", "SessionEnd", "BeforeAgent", "AfterAgent", "BeforeTool", "AfterTool", "Notification"] as const;
export const GEMINI_HOOK_FILE = "agent-island-gemini-hook.js";
export const GEMINI_NAME = "agent-island";

/** Hạn chờ (mili-giây, đơn vị của Gemini). SessionEnd chạy "tốt nhất có thể" nên ngắn. */
const timeoutOf = (ev: string) => (ev === "SessionEnd" ? 3000 : 5000);

export const geminiHookCommand = (hookJs: string): string => nodeCommand(hookJs, "--source gemini");

export function geminiEntries(hookJs: string): HookToAdd[] {
  return GEMINI_EVENTS.map((event) => ({
    event,
    matcher: "*",
    entry: { name: GEMINI_NAME, type: "command", command: geminiHookCommand(hookJs), timeout: timeoutOf(event) },
  }));
}

export const geminiSpec: JsonAgentSpec = {
  hookFileName: GEMINI_HOOK_FILE,
  hookSourceName: "gemini-hook.js",
  hookSourceEnv: "AGENT_ISLAND_GEMINI_HOOK",
  label: "settings.json của Gemini CLI",
  missingDirMessage: "Không thấy thư mục Gemini CLI (~/.gemini). Hãy cài và chạy Gemini CLI một lần trước.",
  shape: "grouped",
  configDir: (p) => p.geminiDir,
  configFile: (p) => join(p.geminiDir, "settings.json"),
  isOurs: ownsByCommand(["command"]),
  entries: (hookJs) => geminiEntries(hookJs),
};

export const geminiHooks: AdapterHooks = createJsonHooks(geminiSpec);
