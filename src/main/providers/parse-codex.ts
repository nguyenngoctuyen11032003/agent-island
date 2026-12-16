import type { StreamEvent } from "../../core/provider-types";
import { classifyError } from "./errors";

/**
 * JSONL của `codex exec --json` → StreamEvent.
 * Kiểm chứng: codex-cli 0.166.0 (lỗi thật trong fixtures) + learn.chatgpt.com/docs/non-interactive-mode (thread.started, turn.started,
 * item.started|updated|completed{item:{id,type,text}}, turn.completed{usage}, turn.failed{error:{message}}, error{message}).
 * Sự kiện "error" cấp ngoài KHÔNG kết thúc lượt (vd "Reconnecting… 2/5"): chỉ ghi lại để báo nếu lượt hỏng.
 * Văn bản agent_message có thể chỉ tới ở item.completed; nếu CLI gửi item.updated thì phát phần mới (diff theo tiền tố).
 */
interface Item { id?: string; type?: string; text?: string; message?: string }
interface Line {
  type?: string;
  item?: Item;
  usage?: { input_tokens?: number; cached_input_tokens?: number; output_tokens?: number; reasoning_output_tokens?: number };
  error?: { message?: string };
  message?: string;
}

export class CodexStreamParser {
  private text = "";
  private seen = new Map<string, string>();
  private messages = 0;
  private finished = false;
  private lastError: string | undefined;

  private grow(item: Item, kind: "delta" | "thinking"): StreamEvent[] {
    const id = item.id ?? "";
    const next = item.text ?? "";
    const prev = this.seen.get(id);
    if (prev === undefined && kind === "delta" && next === "") { this.seen.set(id, ""); return []; }
    let add: string;
    if (prev === undefined || prev === "") {
      add = next;
      if (kind === "delta" && add && this.messages++ > 0) add = "\n\n" + add;
    } else if (next.startsWith(prev)) add = next.slice(prev.length);
    else return []; // CLI viết lại nội dung (hiếm): bỏ qua, văn bản cuối lấy từ item.completed qua this.text
    this.seen.set(id, next);
    if (!add) return [];
    if (kind === "delta") { this.text += add; return [{ t: "delta", text: add }]; }
    return [{ t: "thinking", text: add }];
  }

  feed(raw: string): StreamEvent[] {
    if (this.finished) return [];
    const line = raw.trim();
    if (!line.startsWith("{")) return [];
    let j: Line;
    try { j = JSON.parse(line) as Line; } catch { return []; }
    switch (j.type) {
      case "item.started": case "item.updated": case "item.completed": {
        const it = j.item;
        if (it?.type === "agent_message") return this.grow(it, "delta");
        if (it?.type === "reasoning" && j.type !== "item.started") return this.grow(it, "thinking");
        return []; // "error" (cảnh báo), command_execution… : không phải nội dung trả lời
      }
      case "error":
        this.lastError = j.message;
        return [];
      case "turn.completed": {
        this.finished = true;
        const u = j.usage ?? {};
        return [{ t: "usage", input: u.input_tokens ?? 0, output: u.output_tokens ?? 0 }, { t: "done", text: this.text }];
      }
      case "turn.failed": {
        this.finished = true;
        return [{ t: "error", ...classifyError("codex", { text: j.error?.message ?? this.lastError }) }];
      }
      default:
        return [];
    }
  }

  end(exit: { code: number | null; stderr: string }): StreamEvent[] {
    if (this.finished) return [];
    this.finished = true;
    if (exit.code === 0) return [{ t: "done", text: this.text }];
    return [{ t: "error", ...classifyError("codex", { text: this.lastError || exit.stderr || `codex thoát với mã ${exit.code}` }) }];
  }
}
