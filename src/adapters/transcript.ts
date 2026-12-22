import { closeSync, fstatSync, openSync, readSync } from "node:fs";

/** Thống kê đọc từ transcript JSONL. Chỉ đọc, đọc tăng dần theo offset. TODO: định dạng có thể đổi theo phiên bản Claude Code. */
export interface TranscriptStats {
  tokens: number;
  /** Tên phiên: tên bạn tự đặt (/rename, "custom-title") nếu có, không thì tên Claude tự đặt ("ai-title", cập nhật theo phiên). */
  title?: string;
}

interface Cursor {
  offset: number;
  carry: string;
  tokens: number;
  seenMsg: Set<string>;
  title?: string;
  customTitle?: string;
}

/** Mỗi lần `read` chỉ xử lý tối đa chừng này byte mới (transcript hàng trăm MB không được chặn luồng chính); lần quét sau đọc tiếp. */
export const READ_BUDGET_BYTES = 8 << 20;

export class TranscriptReader {
  private cursors = new Map<string, Cursor>();

  read(path: string, opts: { maxBytes?: number } = {}): TranscriptStats | null {
    const it = this.chunks(path, opts);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  }

  /** Như `read` nhưng nhường vòng lặp sự kiện giữa các khối 1 MB (lần đọc đầu của transcript lớn không làm đơ tiến trình chính). */
  async readAsync(path: string, opts: { maxBytes?: number } = {}): Promise<TranscriptStats | null> {
    const it = this.chunks(path, opts);
    let r = it.next();
    while (!r.done) { await new Promise<void>((res) => setImmediate(res)); r = it.next(); }
    return r.value;
  }

  private *chunks(path: string, opts: { maxBytes?: number }): Generator<void, TranscriptStats | null> {
    let fd: number;
    try { fd = openSync(path, "r"); } catch { return null; }
    try {
      const size = fstatSync(fd).size;
      const c = this.cursors.get(path) ?? { offset: 0, carry: "", tokens: 0, seenMsg: new Set<string>() };
      this.cursors.set(path, c);
      if (size < c.offset) { c.offset = 0; c.carry = ""; c.tokens = 0; c.seenMsg.clear(); }
      let budget = opts.maxBytes ?? READ_BUDGET_BYTES;
      while (c.offset < size && budget > 0) {
        const len = Math.min(1 << 20, size - c.offset, budget);
        budget -= len;
        const buf = Buffer.alloc(len);
        readSync(fd, buf, 0, len, c.offset);
        c.offset += len;
        const text = c.carry + buf.toString("utf8");
        const lines = text.split("\n");
        c.carry = lines.pop() ?? "";
        for (const line of lines) parseLine(line, c);
        if (c.offset < size) yield;
      }
      const title = c.customTitle ?? c.title;
      return { tokens: c.tokens, ...(title ? { title } : {}) };
    } catch {
      return null;
    } finally {
      closeSync(fd);
    }
  }

  forget(path: string) { this.cursors.delete(path); }
  /** Giữ con trỏ của đúng các transcript còn dùng; bỏ phần còn lại (phiên đã kết thúc/bị xóa). */
  retain(paths: ReadonlySet<string>) { for (const p of [...this.cursors.keys()]) if (!paths.has(p)) this.cursors.delete(p); }
  size(): number { return this.cursors.size; }
}

function parseLine(line: string, c: Cursor) {
  if (!line.includes('"usage"') && !line.includes('"ai-title"') && !line.includes('"custom-title"')) return; // tránh parse thừa
  let o: any;
  try { o = JSON.parse(line); } catch { return; }
  if (o?.type === "ai-title" && typeof o.aiTitle === "string" && o.aiTitle.trim()) c.title = o.aiTitle.trim().slice(0, 80);
  if (o?.type === "custom-title" && typeof o.customTitle === "string") c.customTitle = o.customTitle.trim().slice(0, 80) || undefined;
  if (o?.type === "assistant" && o.message?.usage) {
    const id: string = o.message.id ?? o.uuid ?? "";
    // Một message API có thể xuất hiện nhiều dòng (mỗi content block): chỉ tính một lần.
    if (id && c.seenMsg.has(id)) return;
    if (id) c.seenMsg.add(id);
    const u = o.message.usage;
    c.tokens += (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  }
}
