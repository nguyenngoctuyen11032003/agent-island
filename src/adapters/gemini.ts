import { geminiHooks } from "../cli/gemini-hooks-config";
import { redact, shorten } from "../core/redact";
import type { AgentEvent, EventType, HostInfo } from "../core/types";
import { detectByCommands, type AgentAdapter, type AdapterNormalizeOptions } from "./agent-adapter";
import { editToolName, isAbs, obj, str, summarizeArgs, syntheticToolId } from "./common";
import { eventTs, promptSummary, type HookEnvelope } from "./hooks";

/**
 * Adapter Gemini CLI (mức "hooks"). Nguồn: https://geminicli.com/docs/hooks/ và /docs/hooks/reference/ (đọc 2026-12-17).
 * Payload stdin chung: { session_id, transcript_path, cwd, hook_event_name, timestamp (ISO) } + trường riêng từng sự kiện:
 *   BeforeAgent { prompt } · AfterAgent { prompt, prompt_response, stop_hook_active } · BeforeTool { tool_name, tool_input }
 *   AfterTool { tool_name, tool_input, tool_response: { llmContent, returnDisplay, error? } } · Notification { notification_type: "ToolPermission", message, details }
 *   SessionStart { source } · SessionEnd { reason }.
 * Không có hook xin quyền: Notification "chỉ để quan sát, không thể cấp quyền" → caps.permissions = false.
 * ⚠️ Chưa kiểm chứng với Gemini CLI thật (không có trên máy); test dựa trên ví dụ trong tài liệu.
 */

export const GEMINI_EVENT_MAP: Record<string, EventType> = {
  SessionStart: "session_start",
  SessionEnd: "session_end",
  BeforeAgent: "prompt",
  AfterAgent: "turn_stop",
  BeforeTool: "tool_start",
  AfterTool: "tool_end",
  Notification: "notification",
};

/** Tên công cụ sửa file của Gemini → tên Claude tương đương (chỉ để thống kê số file đổi). */
const EDIT_TOOLS: Record<string, string> = { write_file: "Write", replace: "Edit" };

export function normalizeGemini(env: HookEnvelope, opts: AdapterNormalizeOptions = {}): AgentEvent | null {
  const p = obj(env.payload);
  const hook = str(p.hook_event_name);
  const sessionId = str(p.session_id);
  if (!hook || !sessionId) return null;
  const type = GEMINI_EVENT_MAP[hook];
  if (!type) return null;

  const host: HostInfo = { entrypoint: "gemini-cli", termProgram: env.env?.termProgram, wtSession: env.env?.wtSession, vscode: env.env?.vscode };
  const ev: AgentEvent = {
    sessionId, type, agent: "gemini", source: "cli",
    ts: eventTs(env.ts),
    cwd: str(p.cwd),
    transcriptPath: str(p.transcript_path),
    host,
  };

  switch (hook) {
    case "BeforeAgent":
      ev.message = opts.storePrompt !== false ? shorten(promptSummary(str(p.prompt) ?? "")) : "(prompt ẩn)";
      break;
    case "AfterAgent":
      ev.message = shorten(str(p.prompt_response), 60) || undefined;
      break;
    case "BeforeTool":
    case "AfterTool": {
      const raw = str(p.tool_name);
      const input = obj(p.tool_input);
      const s = summarizeArgs(input);
      ev.toolName = editToolName(raw, EDIT_TOOLS);
      ev.toolSummary = s.summary;
      ev.toolUseId = syntheticToolId(sessionId, raw, input);
      if (hook === "BeforeTool" && s.file && isAbs(s.file) && s.file.length <= 1000 && raw && EDIT_TOOLS[raw.toLowerCase()]) ev.toolLink = s.file;
      if (hook === "AfterTool") {
        const r = obj(p.tool_response);
        ev.ok = !(typeof r.error === "string" ? r.error.length > 0 : r.error !== undefined && r.error !== null && r.error !== false);
      }
      break;
    }
    case "Notification": {
      const t = str(p.notification_type);
      // "ToolPermission" = Gemini cần bạn duyệt công cụ → island hiện trạng thái chờ.
      ev.notificationType = t === "ToolPermission" ? "permission_prompt" : t;
      ev.message = shorten(redact(str(p.message) ?? ""), 120) || undefined;
      break;
    }
    case "SessionStart":
      ev.message = shorten(str(p.source), 60) || undefined;
      break;
  }
  return ev;
}

export const geminiAdapter: AgentAdapter = {
  id: "gemini",
  name: "Gemini CLI",
  docsUrl: "https://geminicli.com/docs/hooks/",
  caps: { level: "hooks", permissions: false, usage: false, install: true, limitation: "adapters.limit_gemini" },
  detectCommands: [{ cmd: "gemini", args: ["--version"] }],
  normalize: normalizeGemini,
  hooks: geminiHooks,
  detect(io) { return detectByCommands(geminiAdapter, io); },
};
