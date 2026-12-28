import { redact, shorten } from "../core/redact";
import { detectFollowUp } from "../core/notify-class";
import { basename } from "../core/path";
import type { AgentEvent, AgentSource, BackgroundTask, EventType, HostInfo } from "../core/types";

/** Phong bì hook.js gửi tới server (và ghi vào spool). */
export interface HookEnvelope {
  v: 1;
  /** epoch ms lúc hook chạy */
  ts: number;
  /** Agent đã gọi hook: mặc định "claude". */
  agent?: import("../core/agent-types").AgentId;
  /** Hook từ xa (WSL/SSH/container): id môi trường; island kiểm token riêng rồi gắn nhãn. Không bao giờ tin nhãn do hook tự khai. */
  envId?: string;
  claudePid?: number;
  ppid?: number;
  env?: { entrypoint?: string; termProgram?: string; wtSession?: boolean; vscode?: boolean; attended?: boolean };
  payload: Record<string, unknown>;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
/** Mã/tên do hook gửi: có trần để một phong bì hỏng (vài trăm KB trong một trường) không nằm lại trong bộ nhớ và tệp phiên. Giá trị thật ngắn hơn nhiều. */
const ident = (v: unknown, max = 200): string | undefined => str(v)?.slice(0, max);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * Gắn nhãn nguồn. CLAUDE_CODE_ENTRYPOINT thực tế quan sát được: "claude-vscode" (extension VS Code).
 * Giá trị cho CLI là "cli"; giá trị của app Desktop chưa kiểm chứng nên khớp theo chuỗi "desktop".
 */
export function detectSource(env: HookEnvelope["env"]): AgentSource {
  const ep = (env?.entrypoint ?? "").toLowerCase();
  if (ep.includes("vscode")) return "vscode";
  if (ep.includes("desktop")) return "desktop";
  if (ep === "cli" || ep.endsWith("-cli")) return "cli"; // "cli" (tương tác) và "sdk-cli" (claude -p), đã quan sát
  if (!ep) {
    // Không có biến entrypoint: đoán yếu bằng môi trường terminal.
    if (env?.wtSession || env?.termProgram) return "cli";
    return "unknown";
  }
  return "unknown";
}

const EVENT_MAP: Record<string, EventType> = {
  SessionStart: "session_start",
  UserPromptSubmit: "prompt",
  PreToolUse: "tool_start",
  PostToolUse: "tool_end",
  PostToolUseFailure: "tool_end",
  Notification: "notification",
  Stop: "turn_stop",
  StopFailure: "turn_stop",
  Interrupt: "interrupt",
  SubagentStart: "subagent_start",
  SubagentStop: "subagent_stop",
  SessionEnd: "session_end",
};

/** Tóm tắt đầu vào của tool thành một dòng ngắn, đã che dữ liệu nhạy cảm. */
/** Khối chữ DÁN vào ô nhập. Claude Code gắn thuộc tính ở cả thẻ mở lẫn thẻ đóng: `<pasted_content id="…">…</pasted_content id="…">`. */
const PASTED = /<pasted_content\b[^>]*>([\s\S]*?)<\/pasted_content\b[^>]*>/g;
/** Ưu tiên câu người dùng gõ quanh khối dán; chỉ dán không thì lấy phần dán. Thẻ (kể cả thẻ lẻ do bị cắt) bỏ hết. */
export function unpaste(raw: string): string {
  const typed = raw.replace(PASTED, " ").trim();
  return (typed || raw.replace(PASTED, "$1")).replace(/<\/?pasted_content\b[^>]*>/g, " ").trim();
}

/** Prompt do hệ thống chèn (thông báo tác vụ nền, system-reminder...) không phải việc người dùng giao: tóm tắt gọn, bỏ thẻ. */
export function promptSummary(raw: string): string {
  const t = unpaste(raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, " "));
  if (/^<task-notification>/.test(t)) return "Tác vụ nền báo kết quả";
  return t.replace(/<\/?[a-z][\w-]*>/gi, " ").replace(/\s+/g, " ").trim() || raw.trim();
}

export function summarizeTool(name: string | undefined, input: Record<string, unknown>): string {
  const file = str(input.file_path) ?? str(input.notebook_path) ?? str(input.path);
  switch (name) {
    case "Bash":
    case "PowerShell":
      return shorten(str(input.command) ?? str(input.description));
    case "Read":
    case "Edit":
    case "Write":
    case "MultiEdit":
    case "NotebookEdit":
      return file ? shorten(tail(file)) : "";
    case "Grep":
    case "Glob":
      return shorten(str(input.pattern));
    case "WebFetch":
      return shorten(str(input.url));
    case "WebSearch":
      return shorten(str(input.query));
    case "Task":
    case "Agent":
      return shorten(str(input.description) ?? str(input.subagent_type));
    default:
      return shorten(str(input.description) ?? file ?? str(input.command) ?? str(input.query) ?? str(input.url));
  }
}

const tail = (p: string) => p.split(/[\\/]/).slice(-2).join("/");

/** Thứ một bước có thể mở: file, URL (đã che bí mật) hoặc truy vấn tìm kiếm. */
export function toolLink(name: string | undefined, input: Record<string, unknown>): string | undefined {
  const file = str(input.file_path) ?? str(input.notebook_path);
  switch (name) {
    case "Read": case "Edit": case "Write": case "MultiEdit": case "NotebookEdit":
      return file && file.length <= 1000 ? file : undefined;
    case "WebFetch": { const u = str(input.url); return u && u.length <= 2000 ? redact(u) : undefined; }
    case "WebSearch": { const q = str(input.query); return q ? `https://duckduckgo.com/?q=${encodeURIComponent(shorten(q, 300))}` : undefined; }
    default: return undefined;
  }
}

export interface NormalizeOptions {
  /** false = không lưu nội dung prompt. */
  storePrompt: boolean;
}

/** Chuyển phong bì hook thành AgentEvent. Trả null nếu sự kiện không liên quan. */
export function normalizeHook(env: HookEnvelope, opts: NormalizeOptions = { storePrompt: true }): AgentEvent | null {
  const p = obj(env.payload);
  const hook = str(p.hook_event_name);
  const sessionId = str(p.session_id);
  if (!hook || !sessionId) return null;
  const type = EVENT_MAP[hook];
  if (!type) return null;

  const toolName = ident(p.tool_name);
  const input = obj(p.tool_input);
  const host: HostInfo = {
    entrypoint: env.env?.entrypoint,
    termProgram: env.env?.termProgram,
    wtSession: env.env?.wtSession,
    vscode: env.env?.vscode,
    ...(typeof env.env?.attended === "boolean" ? { attended: env.env.attended } : {}),
  };

  const ev: AgentEvent = {
    sessionId,
    type,
    ts: eventTs(env.ts),
    cwd: ident(p.cwd, 1000),
    source: env.agent === "codex" ? "codex" : detectSource(env.env),
    // Codex chạy hook qua PowerShell rồi thoát ngay: ppid không phải tiến trình agent, dùng sẽ làm phiên "kết thúc" sai.
    pid: env.agent === "codex" ? undefined : num(env.claudePid) ?? num(env.ppid),
    transcriptPath: str(p.transcript_path),
    agentId: ident(p.agent_id),
    agentType: ident(p.agent_type, 80),
    title: shorten(str(p.session_title), 60) || undefined,
    host,
  };

  switch (hook) {
    case "UserPromptSubmit":
      ev.message = opts.storePrompt ? shorten(promptSummary(str(p.prompt) ?? "")) : "(prompt ẩn)";
      if (/^\s*(<system-reminder>[\s\S]*?<\/system-reminder>\s*)*<task-notification>/.test(str(p.prompt) ?? "")) {
        ev.synthetic = true;
        const done = finishedInNotice(str(p.prompt)!);
        if (done.length) ev.finishedTasks = done;
      }
      break;
    case "PreToolUse":
    case "PostToolUse":
    case "PostToolUseFailure":
      ev.toolName = toolName;
      ev.toolUseId = ident(p.tool_use_id);
      ev.toolSummary = summarizeTool(toolName, input);
      if (hook === "PreToolUse") ev.toolLink = toolLink(toolName, input);
      if (type === "tool_end") {
        ev.durationMs = num(p.duration_ms);
        ev.ok = hook === "PostToolUseFailure" ? false : toolFailed(obj(p.tool_response)) ? false : true;
        if (hook === "PostToolUseFailure" && p.is_interrupt === true) ev.interrupted = true;
        const stopped = toolName === "TaskStop" && ev.ok ? ident(input.task_id) ?? ident(input.shell_id) : undefined;
        if (stopped) ev.finishedTasks = [stopped];
      }
      break;
    case "Notification":
      ev.message = shorten(str(p.message), 120);
      ev.notificationType = str(p.notification_type);
      if (p.agent_known === true) ev.agentKnown = true;
      break;
    case "Stop":
      ev.message = shorten(str(p.last_assistant_message), 120) || undefined;
      // Tin nhắn cuối đang hỏi/đề nghị bước tiếp? (chỉ lượt của agent chính; chỉ giữ câu trích ngắn đã che bí mật, không giữ cả tin)
      if (!ev.agentId) { const f = detectFollowUp(str(p.last_assistant_message)); if (f) ev.followUp = f; }
      // Claude Code kèm danh sách việc nền còn chạy (đã quan sát trên bản 2.1.348): nguồn sự thật để đối chiếu subagent bị mất sự kiện.
      ev.backgroundTasks = parseBackgroundTasks(p.background_tasks);
      break;
    case "StopFailure":
      ev.message = `Lỗi: ${shorten(str(p.reason) ?? str(p.error), 200) || "không rõ"}`;
      ev.ok = false; // lượt kết thúc vì lỗi (API/giới hạn): reducer gắn `failure` để island báo "cần bạn".
      break;
    case "SessionStart":
      ev.message = shorten(str(p.source), 60) || undefined;
      break;
  }
  // Subagent: agent_id trên các hook khác cũng đánh dấu bên trong subagent.
  return ev;
}

/** Id của các khối `<task-notification>` có status KẾT THÚC. Khối chỉ có `<event>` (việc vẫn chạy) bị bỏ qua. */
function finishedInNotice(prompt: string): string[] {
  const out: string[] = [];
  for (const [, block] of prompt.matchAll(/<task-notification>([\s\S]*?)<\/task-notification>/g)) {
    const id = /<task-id>\s*([^<\s]+)\s*<\/task-id>/.exec(block!)?.[1];
    if (id && id.length <= 200 && /<status>\s*(completed|failed|stopped|killed)\s*<\/status>/.test(block!)) out.push(id);
  }
  return out;
}

/** Tối đa số việc nền đọc từ một hook Stop (chống payload khổng lồ). */
const MAX_BACKGROUND_TASKS = 200;

/** `background_tasks` của hook Stop → danh sách đã làm sạch; không phải mảng → undefined (không đối chiếu gì). */
export function parseBackgroundTasks(v: unknown): BackgroundTask[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: BackgroundTask[] = [];
  for (const raw of v.slice(0, MAX_BACKGROUND_TASKS)) {
    const o = obj(raw);
    const id = str(o.id);
    if (!id || id.length > 200) continue;
    out.push({ id, type: str(o.type), status: str(o.status), description: shorten(str(o.description), 80) || undefined, agentType: str(o.agent_type) });
  }
  return out;
}

/** Thời điểm sự kiện: ts của hook, trừ khi thiếu/hỏng hoặc ở tương lai xa (đồng hồ lệch) thì dùng giờ hiện tại. */
export function eventTs(ts: unknown, now = Date.now()): number {
  const t = num(ts);
  return t === undefined || t <= 0 || t > now + 60_000 ? now : t;
}

/** Chỉ đánh dấu lỗi khi payload nói rõ; không đoán. */
function toolFailed(resp: Record<string, unknown>): boolean {
  if (resp.is_error === true || resp.success === false) return true;
  if (typeof resp.error === "string" && resp.error) return true;
  return false;
}

/** Dùng cho đặt tên dự án trùng. */
export const projectOf = (cwd: string) => basename(cwd);
