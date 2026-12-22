import { copilotHooks } from "../cli/copilot-hooks-config";
import { permissionExtras, type PermissionExtras } from "../core/permission-info";
import { redact, shorten } from "../core/redact";
import type { AgentEvent, EventType, HostInfo } from "../core/types";
import { claudeStyleDecision, DENY_MESSAGE, detectByCommands, wrapResponseWith, type AgentAdapter, type AdapterNormalizeOptions } from "./agent-adapter";
import { argsOf, editToolName, isAbs, num, obj, str, summarizeArgs, syntheticToolId } from "./common";
import { eventTs, promptSummary, type HookEnvelope } from "./hooks";

/**
 * Adapter GitHub Copilot CLI (mức "hooks"). Nguồn: https://docs.github.com/en/copilot/how-tos/copilot-cli/use-hooks
 * và https://docs.github.com/en/copilot/reference/hooks-configuration (đọc 2026-12-17).
 * Hai dạng payload stdin (tài liệu): camelCase { sessionId, timestamp (ms), cwd, toolName, toolArgs, toolResult { resultType, textResultForLlm }, prompt, reason, stopReason, error }
 * và PascalCase kiểu VS Code { hook_event_name, session_id, timestamp (ISO), cwd, tool_name, tool_input }. camelCase KHÔNG có tên sự kiện trong payload,
 * nên hook/copilot-hook.js nhận `--event <tên>` từ cấu hình rồi gắn vào `hook_event_name`.
 * Hook quyền `permissionRequest` (chỉ Copilot CLI) trả { behavior: "allow"|"deny", message?, interrupt? }; rỗng/{} = quy trình hỏi bình thường.
 * ⚠️ Chưa kiểm chứng với Copilot CLI thật; tài liệu không nêu schema stdin của permissionRequest (đọc toolName/toolArgs hoặc tool_name/tool_input).
 */

export const COPILOT_EVENT_MAP: Record<string, EventType> = {
  sessionStart: "session_start", SessionStart: "session_start",
  sessionEnd: "session_end", SessionEnd: "session_end",
  userPromptSubmitted: "prompt", UserPromptSubmit: "prompt",
  preToolUse: "tool_start", PreToolUse: "tool_start",
  postToolUse: "tool_end", PostToolUse: "tool_end",
  postToolUseFailure: "tool_end", PostToolUseFailure: "tool_end",
  agentStop: "turn_stop", Stop: "turn_stop",
  subagentStart: "subagent_start", SubagentStart: "subagent_start",
  subagentStop: "subagent_stop", SubagentStop: "subagent_stop",
  notification: "notification", Notification: "notification",
  errorOccurred: "notification", ErrorOccurred: "notification",
};

const EDIT_TOOLS: Record<string, string> = { edit: "Edit", create: "Write", str_replace_editor: "Edit", write: "Write" };
const SHELL = new Set(["bash", "powershell", "shell"]);

/** timestamp: số (ms) hoặc chuỗi ISO. */
function tsOf(v: unknown): number | undefined {
  const n = num(v);
  if (n !== undefined) return n;
  const s = str(v);
  const t = s ? Date.parse(s) : NaN;
  return Number.isFinite(t) ? t : undefined;
}

const toolNameOf = (p: Record<string, unknown>) => str(p.toolName) ?? str(p.tool_name);
const toolArgsOf = (p: Record<string, unknown>) => argsOf(p.toolArgs ?? p.tool_args ?? p.toolInput ?? p.tool_input);

export function normalizeCopilot(env: HookEnvelope, opts: AdapterNormalizeOptions = {}): AgentEvent | null {
  const p = obj(env.payload);
  const hook = str(p.hook_event_name);
  const sessionId = str(p.sessionId) ?? str(p.session_id);
  if (!hook || !sessionId) return null;
  const type = COPILOT_EVENT_MAP[hook];
  if (!type) return null;

  const host: HostInfo = { entrypoint: "copilot-cli", termProgram: env.env?.termProgram, wtSession: env.env?.wtSession, vscode: env.env?.vscode };
  const ev: AgentEvent = {
    sessionId, type, agent: "copilot", source: "cli",
    ts: eventTs(env.ts ?? tsOf(p.timestamp)),
    cwd: str(p.cwd),
    transcriptPath: str(p.transcriptPath) ?? str(p.transcript_path),
    host,
  };
  const key = hook.toLowerCase();

  switch (key) {
    case "userpromptsubmitted":
    case "userpromptsubmit":
      ev.message = opts.storePrompt !== false ? shorten(promptSummary(str(p.prompt) ?? "")) : "(prompt ẩn)";
      break;
    case "pretooluse":
    case "posttooluse":
    case "posttoolusefailure": {
      const raw = toolNameOf(p);
      const input = toolArgsOf(p);
      const s = summarizeArgs(input);
      ev.toolName = editToolName(raw, EDIT_TOOLS);
      ev.toolSummary = s.summary;
      ev.toolUseId = syntheticToolId(sessionId, raw, input);
      if (key === "pretooluse" && s.file && isAbs(s.file) && s.file.length <= 1000 && raw && EDIT_TOOLS[raw.toLowerCase()]) ev.toolLink = s.file;
      if (key === "posttoolusefailure") ev.ok = false;
      else if (key === "posttooluse") {
        const rt = str(obj(p.toolResult).resultType);
        if (rt === "success") ev.ok = true;
        else if (rt === "failure" || rt === "error" || rt === "denied") ev.ok = false;
      }
      break;
    }
    case "notification":
      ev.notificationType = str(p.notification_type);
      ev.message = shorten(redact(str(p.message) ?? str(p.title) ?? ""), 120) || undefined;
      break;
    case "erroroccurred": {
      ev.notificationType = "error";
      const e = p.error;
      ev.message = `Lỗi: ${shorten(typeof e === "string" ? e : str(obj(e).message), 200) || "không rõ"}`;
      break;
    }
    case "sessionstart":
      ev.message = shorten(str(p.source), 60) || undefined;
      break;
    case "subagentstart":
    case "subagentstop":
      ev.agentId = str(p.agentId) ?? str(p.agentName);
      ev.agentType = str(p.agentType) ?? str(p.agentName);
      break;
  }
  return ev;
}

/** Hiển thị yêu cầu quyền: lệnh shell hoặc công cụ khác (không có "luôn cho phép"/câu hỏi). */
export function copilotPermissionExtras(payload: Record<string, unknown>): PermissionExtras {
  const name = toolNameOf(payload) ?? "?";
  const input = toolArgsOf(payload);
  const x = SHELL.has(name.toLowerCase())
    ? permissionExtras({ tool_name: "Bash", tool_input: { command: str(input.command) ?? str(input.cmd) ?? "" } })
    : permissionExtras({ tool_name: name, tool_input: input });
  x.always = false;
  x.questions = undefined;
  return x;
}

/** Câu trả lời permissionRequest đúng schema Copilot. "terminal" = không in gì → Copilot hỏi bình thường. */
export function copilotDecisionOutput(decision: "allow" | "deny" | "terminal", message = DENY_MESSAGE): string {
  if (decision === "terminal") return "";
  return JSON.stringify(decision === "deny" ? { behavior: "deny", message: shorten(message, 300) || DENY_MESSAGE } : { behavior: "allow" });
}

/** Lọc câu trả lời kiểu Claude của bộ giữ quyền → schema Copilot (chỉ allow/deny + message). Không hợp lệ → "". */
export function sanitizeCopilotDecision(raw: string): string {
  const d = claudeStyleDecision(raw);
  return d ? copilotDecisionOutput(d.behavior, d.message) : "";
}

export const copilotAdapter: AgentAdapter = {
  id: "copilot",
  name: "GitHub Copilot CLI",
  docsUrl: "https://docs.github.com/en/copilot/reference/hooks-configuration",
  caps: { level: "hooks", permissions: true, usage: false, install: true, limitation: "adapters.limit_copilot" },
  detectCommands: [{ cmd: "copilot", args: ["--version"] }],
  normalize: normalizeCopilot,
  permission: {
    extras: copilotPermissionExtras,
    respond: (decision, _payload, opts) => copilotDecisionOutput(decision, opts?.message),
    wrapResponse: (res) => wrapResponseWith(res, sanitizeCopilotDecision),
  },
  hooks: copilotHooks,
  detect(io) { return detectByCommands(copilotAdapter, io); },
};
