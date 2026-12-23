/**
 * Bộ phân tích luồng của CHẾ ĐỘ LÀM VIỆC (thuần): dòng NDJSON của `claude -p --output-format stream-json --input-format stream-json` và JSONL của
 * `codex exec --json` → sự kiện "wire" thống nhất. KHÔNG tin dữ liệu: mọi trường đọc qua kiểm kiểu; văn bản đã bị giới hạn độ dài ở đây
 * (làm sạch ký tự điều khiển/bidi + che bí mật do lớp phiên làm bằng cleanAgentText khi đưa lên giao diện).
 *
 * Định dạng Claude KIỂM THẬT trên claude 2.1.348 (chạy thật, haiku, thư mục tạm): system/init, stream_event{message_start|content_block_delta},
 * assistant{message{id,content[text|tool_use|thinking]}}, user{message.content[tool_result]}, control_request{request_id,request{subtype:"can_use_tool",
 * tool_name,input,tool_use_id,description,permission_suggestions,blocked_path}}, result{is_error,result,num_turns,total_cost_usd,usage,stop_reason}.
 * Codex theo learn.chatgpt.com/docs/non-interactive-mode + parse-codex.ts đã có (thread.started, item.*, turn.completed|failed, error).
 */

export interface AgentImage { mime: string; data: string }

export type AgentWire =
  | { w: "init"; sessionId?: string; model?: string }
  | { w: "text"; text: string; delta: boolean; sub: boolean }
  | { w: "tool"; id: string; tool: string; input: Record<string, unknown>; sub: boolean }
  | { w: "tool_result"; id: string; error: boolean; text: string; images: AgentImage[] }
  | { w: "perm"; requestId: string; tool: string; input: Record<string, unknown>; toolUseId?: string }
  | { w: "perm_cancel"; requestId: string }
  | { w: "turn_end"; ok: boolean; text: string; turns?: number; tokens?: number; costUsd?: number; errorTag?: string; status?: number | null; stopReason?: string; /** Còn yêu cầu chen thêm chưa được xử lý: CLI sẽ chạy tiếp một lượt nữa, đây chưa phải kết quả cuối. */ more?: boolean }
  /** app-server của Codex không mở được phiên (trước khi có lượt nào): service lùi về `codex exec`. */
  | { w: "server_failed"; text: string }
  | { w: "warn"; code: string };

const MAX_TEXT = 20_000;
const MAX_IMAGES = 4;
const MAX_IMAGE_B64 = 6 * 1024 * 1024;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function parseJson(line: string): Record<string, unknown> | null {
  const l = line.trim();
  if (!l.startsWith("{")) return null;
  try { const j = JSON.parse(l) as unknown; return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : null; } catch { return null; }
}

/** Nội dung tool_result (chuỗi hoặc mảng khối text/image) → văn bản + ảnh. */
export function resultContent(content: unknown): { text: string; images: AgentImage[] } {
  if (typeof content === "string") return { text: content.slice(0, MAX_TEXT), images: [] };
  const texts: string[] = [];
  const images: AgentImage[] = [];
  if (Array.isArray(content)) {
    for (const b of content) {
      const o = rec(b);
      if (o.type === "text") texts.push(str(o.text));
      else if (o.type === "image") {
        const src = rec(o.source);
        const data = str(src.data);
        // MCP qua Codex trả ảnh dạng {type:"image", data, mimeType} (Claude: {source:{type:"base64",…}}).
        const raw = str(o.data);
        if (raw && raw.length <= MAX_IMAGE_B64 && images.length < MAX_IMAGES) images.push({ mime: str(o.mimeType) || "image/png", data: raw });
        else if (src.type === "base64" && data && data.length <= MAX_IMAGE_B64 && images.length < MAX_IMAGES) images.push({ mime: str(src.media_type) || "image/png", data });
      }
    }
  }
  return { text: texts.join("\n").slice(0, MAX_TEXT), images };
}

/** Claude Code: stream-json (hai chiều). */
export class ClaudeAgentParser {
  private curMsg = "";
  private streamed = new Set<string>();
  private seenTool = new Set<string>();
  private limited = false;
  private tag: string | undefined;
  private written = 0;
  private acked = 0;

  /**
   * Đã ghi thêm một tin người dùng vào stdin. CLI phát lại tin (`--replay-user-messages`) đúng lúc NHẬN nó vào ngữ cảnh: tin chen giữa lượt được nhận trước
   * `result` (một kết quả chung); tin tới sát lúc trả lời xong thì `result` ra trước rồi mới tới lượt của nó (kiểm thật trên claude 2.1.354).
   */
  sent(): void { this.written++; }

  feed(line: string): AgentWire[] {
    const j = parseJson(line);
    if (!j) return [];
    const type = str(j.type);
    const sub = typeof j.parent_tool_use_id === "string" && j.parent_tool_use_id !== "";
    switch (type) {
      case "system":
        return j.subtype === "init" ? [{ w: "init", sessionId: str(j.session_id) || undefined, model: str(j.model) || undefined }] : [];
      case "stream_event": {
        const e = rec(j.event);
        if (e.type === "message_start") { this.curMsg = str(rec(e.message).id); return []; }
        if (e.type === "content_block_delta") {
          const d = rec(e.delta);
          if (d.type === "text_delta" && str(d.text)) { if (this.curMsg) this.streamed.add(this.curMsg); return [{ w: "text", text: str(d.text), delta: true, sub }]; }
        }
        return [];
      }
      case "assistant": {
        const m = rec(j.message);
        if (typeof j.error === "string" && j.error) this.tag = j.error;
        const id = str(m.id);
        const out: AgentWire[] = [];
        for (const b of Array.isArray(m.content) ? m.content : []) {
          const o = rec(b);
          if (o.type === "text" && str(o.text) && !(id && this.streamed.has(id))) out.push({ w: "text", text: str(o.text), delta: false, sub });
          else if (o.type === "tool_use") {
            const tid = str(o.id);
            if (!tid || this.seenTool.has(tid)) continue;
            this.seenTool.add(tid);
            out.push({ w: "tool", id: tid, tool: str(o.name) || "?", input: rec(o.input), sub });
          }
        }
        return out;
      }
      case "user": {
        if (j.isReplay === true) { this.acked++; return []; }
        const out: AgentWire[] = [];
        for (const b of Array.isArray(rec(j.message).content) ? (rec(j.message).content as unknown[]) : []) {
          const o = rec(b);
          if (o.type !== "tool_result") continue;
          const { text, images } = resultContent(o.content);
          out.push({ w: "tool_result", id: str(o.tool_use_id), error: o.is_error === true, text, images });
        }
        return out;
      }
      case "control_request": {
        const r = rec(j.request);
        if (r.subtype !== "can_use_tool") return [];
        const requestId = str(j.request_id);
        if (!requestId) return [];
        return [{ w: "perm", requestId, tool: str(r.tool_name) || "?", input: rec(r.input), toolUseId: str(r.tool_use_id) || undefined }];
      }
      case "control_cancel_request": {
        const requestId = str(j.request_id);
        return requestId ? [{ w: "perm_cancel", requestId }] : [];
      }
      case "rate_limit_event":
        if (rec(j.rate_limit_info).status === "rejected") { this.limited = true; return [{ w: "warn", code: "rate_limited" }]; }
        return [];
      case "result": {
        const u = rec(j.usage);
        const tokens = (num(u.input_tokens) ?? 0) + (num(u.cache_creation_input_tokens) ?? 0) + (num(u.cache_read_input_tokens) ?? 0) + (num(u.output_tokens) ?? 0);
        const isErr = j.is_error === true || !!this.tag;
        return [{
          w: "turn_end", ok: !isErr, text: str(j.result).slice(0, MAX_TEXT), turns: num(j.num_turns), tokens: tokens || undefined, costUsd: num(j.total_cost_usd),
          ...(isErr ? { errorTag: this.tag ?? (this.limited ? "rate_limit" : undefined), status: typeof j.api_error_status === "number" ? j.api_error_status : null } : {}),
          stopReason: str(j.stop_reason) || undefined,
          // acked = 0: CLI không phát lại tin (bản cũ) → không biết, coi như xong để không treo.
          ...(!isErr && this.acked > 0 && this.written > this.acked ? { more: true } : {}),
        }];
      }
      default:
        return [];
    }
  }
}

/** Codex: `codex exec --json`. */
export class CodexAgentParser {
  private lastError = "";
  private done = false;
  private started = new Set<string>();

  feed(line: string): AgentWire[] {
    const j = parseJson(line);
    if (!j) return [];
    switch (str(j.type)) {
      case "thread.started":
        return [{ w: "init", sessionId: str(j.thread_id) || undefined }];
      case "item.started":
      case "item.completed": {
        const it = rec(j.item);
        const id = str(it.id);
        const t = str(it.type);
        const finished = j.type === "item.completed";
        if (t === "agent_message") return finished && str(it.text) ? [{ w: "text", text: str(it.text).slice(0, MAX_TEXT), delta: false, sub: false }] : [];
        const mk = (): { tool: string; input: Record<string, unknown> } | null => {
          if (t === "command_execution") return { tool: "shell", input: { command: str(it.command) } };
          if (t === "file_change") return { tool: "edit", input: { file_path: Array.isArray(it.changes) ? it.changes.map((c) => str(rec(c).path)).filter(Boolean).join(", ") : "" } };
          if (t === "mcp_tool_call") return { tool: `mcp__${str(it.server) || "mcp"}__${str(it.tool) || "tool"}`, input: rec(it.arguments) };
          if (t === "web_search") return { tool: "WebSearch", input: { query: str(it.query) } };
          return null;
        };
        const m = mk();
        if (!m || !id) return [];
        const out: AgentWire[] = [];
        if (!this.started.has(id)) { this.started.add(id); out.push({ w: "tool", id, tool: m.tool, input: m.input, sub: false }); }
        if (finished) {
          if (t === "mcp_tool_call") {
            const r = rec(it.result);
            const { text, images } = resultContent(r.content);
            out.push({ w: "tool_result", id, error: str(it.status) === "failed" || !!str(rec(it.error).message), text: text || str(rec(it.error).message), images });
          } else {
            const code = num(it.exit_code);
            out.push({ w: "tool_result", id, error: str(it.status) === "failed" || (code !== undefined && code !== 0), text: str(it.aggregated_output).slice(-MAX_TEXT), images: [] });
          }
        }
        return out;
      }
      case "error":
        this.lastError = str(j.message);
        return [];
      case "turn.completed": {
        this.done = true;
        const u = rec(j.usage);
        return [{ w: "turn_end", ok: true, text: "", tokens: (num(u.input_tokens) ?? 0) + (num(u.output_tokens) ?? 0) || undefined }];
      }
      case "turn.failed":
        this.done = true;
        return [{ w: "turn_end", ok: false, text: str(rec(j.error).message) || this.lastError }];
      default:
        return [];
    }
  }

  /** Tiến trình thoát mà chưa có kết thúc lượt. */
  finished(): boolean { return this.done; }
  lastErrorText(): string { return this.lastError; }
}
