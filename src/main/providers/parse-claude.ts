import type { StreamEvent } from "../../core/provider-types";
import { classifyError, cleanDetail } from "./errors";

/**
 * NDJSON của `claude -p --output-format stream-json --include-partial-messages --verbose` → StreamEvent.
 * Định dạng kiểm chứng trên claude 2.1.348 (tests/providers/fixtures): stream_event{event:content_block_delta{delta:text_delta|thinking_delta}},
 * assistant{message.content[], error?}, rate_limit_event, result{is_error,result,usage,total_cost_usd,api_error_status}.
 * Luôn kết thúc bằng đúng MỘT "done" hoặc "error" (qua feed khi gặp result, hoặc qua end khi tiến trình thoát).
 */
interface Usage { input_tokens?: number; output_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number }
interface Line {
  type?: string;
  event?: { type?: string; delta?: { type?: string; text?: string; thinking?: string }; content_block?: { type?: string } };
  message?: { content?: Array<{ type?: string; text?: string }> };
  error?: string;
  rate_limit_info?: { status?: string };
  is_error?: boolean;
  result?: string;
  usage?: Usage;
  total_cost_usd?: number;
  api_error_status?: number | null;
}

const SEP = "\n\n";

export class ClaudeStreamParser {
  private text = "";
  private sawDelta = false;
  private finished = false;
  private tag: string | undefined;
  private limited = false;
  /** Số đoạn văn bản bắt đầu SAU một đoạn khác (lời dẫn trước khi tra web/gọi công cụ rồi mới tới câu trả lời). */
  private breaks = 0;

  feed(raw: string): StreamEvent[] {
    if (this.finished) return [];
    const line = raw.trim();
    if (!line.startsWith("{")) return [];
    let j: Line;
    try { j = JSON.parse(line) as Line; } catch { return []; }
    switch (j.type) {
      case "stream_event": {
        // Một khối văn bản MỚI bắt đầu khi đã có chữ (lời dẫn "Để tôi tra cứu…" → tra web → câu trả lời): chèn dấu phân cách để chữ không dính vào nhau.
        if (j.event?.type === "content_block_start" && j.event.content_block?.type === "text" && this.text.trim()) {
          this.breaks++;
          this.text += SEP;
          return [{ t: "delta", text: SEP }];
        }
        const d = j.event?.type === "content_block_delta" ? j.event.delta : undefined;
        if (d?.type === "text_delta" && d.text) { this.sawDelta = true; this.text += d.text; return [{ t: "delta", text: d.text }]; }
        if (d?.type === "thinking_delta" && d.thinking) return [{ t: "thinking", text: d.thinking }];
        return [];
      }
      case "assistant": {
        if (j.error) { this.tag = j.error; return []; }
        // Không có tin từng phần (partial tắt / CLI cũ): lấy văn bản của tin đầy đủ.
        if (this.sawDelta) return [];
        const t = (j.message?.content ?? []).filter((c) => c.type === "text" && c.text).map((c) => c.text).join("");
        if (!t) return [];
        const lead = this.text.trim() ? SEP : "";
        if (lead) this.breaks++;
        this.text += lead + t;
        return [{ t: "delta", text: lead + t }];
      }
      case "rate_limit_event":
        if (j.rate_limit_info?.status === "rejected") this.limited = true;
        return [];
      case "result": {
        this.finished = true;
        const u = j.usage ?? {};
        const usage: StreamEvent = {
          t: "usage",
          input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
          output: u.output_tokens ?? 0,
          ...(typeof j.total_cost_usd === "number" ? { costUsd: j.total_cost_usd } : {}),
        };
        if (j.is_error || this.tag) {
          const c = classifyError("claude", { text: j.result, tag: this.tag ?? (this.limited ? "rate_limit" : undefined), status: j.api_error_status });
          return [{ t: "error", ...c }];
        }
        // Có nhiều đoạn (có lời dẫn trước khi tra web): `result` của CLI là câu trả lời CUỐI → ưu tiên, bỏ lời dẫn.
        const final = this.breaks > 0 && j.result?.trim() ? j.result : this.text || j.result || "";
        return [usage, { t: "done", text: final }];
      }
      default:
        return [];
    }
  }

  /** Tiến trình đã thoát. Nếu chưa có result: thoát 0 → done; khác → lỗi từ stderr. */
  end(exit: { code: number | null; stderr: string }): StreamEvent[] {
    if (this.finished) return [];
    this.finished = true;
    if (exit.code === 0 && !this.tag) return [{ t: "done", text: this.text }];
    const c = classifyError("claude", { text: exit.stderr || `claude thoát với mã ${exit.code}`, tag: this.tag ?? (this.limited ? "rate_limit" : undefined) });
    return [{ t: "error", ...c, message: c.message || cleanDetail(exit.stderr) }];
  }
}
