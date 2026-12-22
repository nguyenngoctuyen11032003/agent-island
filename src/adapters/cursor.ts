import { cursorHooks } from "../cli/cursor-hooks-config";
import { shorten } from "../core/redact";
import type { AgentEvent, EventType, HostInfo } from "../core/types";
import { detectByCommands, type AgentAdapter, type AdapterNormalizeOptions } from "./agent-adapter";
import { argsOf, isAbs, obj, str, summarizeArgs, syntheticToolId, tail } from "./common";
import { eventTs, promptSummary, type HookEnvelope } from "./hooks";

/**
 * Adapter Cursor (mức "hooks", CHỈ quan sát). Nguồn: tài liệu hooks của Cursor (https://cursor.com/docs/hooks chuyển hướng
 * vĩnh viễn tới docs.grok.com/build/agents-window/hooks, đọc 2026-12-17) và https://blog.gitbutler.com/cursor-hooks-deep-dive (Cursor 1.7 beta).
 * Payload chung: { conversation_id, generation_id, hook_event_name, workspace_roots, cursor_version, transcript_path, … }.
 *   beforeSubmitPrompt { prompt } · afterShellExecution { command, output, duration } · afterFileEdit { file_path, edits[] }
 *   stop { status: completed|aborted|error, loop_count } · sessionStart/End { session_id, … } · preToolUse/postToolUse { tool_name, tool_input, tool_use_id, cwd }.
 * Không cài hook quyền (beforeShellExecution/preToolUse): tài liệu nói JSON sai/rỗng của hook quyền chặn hành động.
 * ⚠️ Chưa kiểm chứng với Cursor thật; đường dẫn tài liệu đã chuyển sang trang của Grok Build nên khác biệt phiên bản có thể xảy ra.
 */

export const CURSOR_EVENT_MAP: Record<string, EventType> = {
  sessionStart: "session_start",
  sessionEnd: "session_end",
  beforeSubmitPrompt: "prompt",
  beforeShellExecution: "tool_start",
  preToolUse: "tool_start",
  afterShellExecution: "tool_end",
  afterFileEdit: "tool_end",
  postToolUse: "tool_end",
  postToolUseFailure: "tool_end",
  stop: "turn_stop",
  subagentStart: "subagent_start",
  subagentStop: "subagent_stop",
};

export function normalizeCursor(env: HookEnvelope, opts: AdapterNormalizeOptions = {}): AgentEvent | null {
  const p = obj(env.payload);
  const hook = str(p.hook_event_name);
  const sessionId = str(p.conversation_id) ?? str(p.session_id);
  if (!hook || !sessionId) return null;
  let type = CURSOR_EVENT_MAP[hook];
  if (!type) return null;
  // stop: "aborted" = bạn nhấn dừng (không phải xong).
  if (hook === "stop" && str(p.status) === "aborted") type = "interrupt";

  const roots = Array.isArray(p.workspace_roots) ? p.workspace_roots.filter((x): x is string => typeof x === "string") : [];
  const host: HostInfo = { entrypoint: "cursor", termProgram: env.env?.termProgram, wtSession: env.env?.wtSession, vscode: env.env?.vscode };
  const ev: AgentEvent = {
    sessionId, type, agent: "cursor", source: "unknown",
    ts: eventTs(env.ts),
    cwd: str(p.cwd) ?? roots[0],
    transcriptPath: str(p.transcript_path),
    host,
  };

  switch (hook) {
    case "beforeSubmitPrompt":
      ev.message = opts.storePrompt !== false ? shorten(promptSummary(str(p.prompt) ?? "")) : "(prompt ẩn)";
      break;
    case "afterShellExecution":
    case "beforeShellExecution":
      ev.toolName = "Shell";
      ev.toolSummary = shorten(str(p.command));
      ev.toolUseId = syntheticToolId(sessionId, "Shell", p.command);
      break;
    case "afterFileEdit": {
      const f = str(p.file_path);
      ev.toolName = "Edit";
      ev.toolSummary = f ? shorten(tail(f)) : "";
      ev.toolUseId = syntheticToolId(sessionId, "Edit", f);
      if (f && isAbs(f) && f.length <= 1000) ev.toolLink = f;
      break;
    }
    case "preToolUse":
    case "postToolUse":
    case "postToolUseFailure": {
      const input = argsOf(p.tool_input);
      ev.toolName = str(p.tool_name);
      ev.toolSummary = summarizeArgs(input).summary;
      ev.toolUseId = str(p.tool_use_id);
      if (hook === "postToolUseFailure") ev.ok = false;
      break;
    }
    case "stop":
      // ok=false: reducer mới gắn `failure` (island báo "lỗi"); chỉ có chữ "Lỗi" trong message thì lượt lỗi vẫn hiện như "xong".
      if (str(p.status) === "error") { ev.message = "Lỗi: agent dừng vì lỗi"; ev.ok = false; }
      break;
    case "subagentStart":
    case "subagentStop":
      ev.agentId = str(p.subagent_id) ?? str(p.tool_call_id);
      ev.agentType = str(p.subagent_type);
      break;
  }
  return ev;
}

export const cursorAdapter: AgentAdapter = {
  id: "cursor",
  name: "Cursor",
  docsUrl: "https://cursor.com/docs/hooks",
  caps: { level: "hooks", permissions: false, usage: false, install: true, limitation: "adapters.limit_cursor" },
  detectCommands: [{ cmd: "cursor-agent", args: ["--version"] }, { cmd: "cursor", args: ["--version"] }],
  normalize: normalizeCursor,
  hooks: cursorHooks,
  detect(io) { return detectByCommands(cursorAdapter, io); },
};
