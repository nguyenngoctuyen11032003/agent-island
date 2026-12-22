import { describe, expect, it } from "vitest";
import { ClaudeStreamParser } from "../../src/main/providers/parse-claude";
import type { StreamEvent } from "../../src/core/provider-types";

const L = (o: unknown) => JSON.stringify(o);
const blockStart = L({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text" } } });
const toolStart = L({ type: "stream_event", event: { type: "content_block_start", content_block: { type: "tool_use" } } });
const d = (text: string) => L({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
const run = (lines: string[]) => { const p = new ClaudeStreamParser(); const out: StreamEvent[] = []; for (const l of lines) out.push(...p.feed(l)); return out; };
const text = (evs: StreamEvent[]) => evs.filter((e) => e.t === "delta").map((e) => (e as { text: string }).text).join("");

describe("G3 C-G1: lời dẫn trước khi tra web", () => {
  const lines = [
    blockStart, d("Để tôi tra cứu."), toolStart,
    blockStart, d("Hôm nay trời nắng."),
    L({ type: "result", subtype: "success", is_error: false, result: "Hôm nay trời nắng.", usage: {} }),
  ];
  it("chữ lời dẫn và câu trả lời không dính nhau khi stream", () => {
    const evs = run(lines);
    expect(text(evs)).toBe("Để tôi tra cứu.\n\nHôm nay trời nắng.");
  });
  it("done ưu tiên `result` cuối (bỏ lời dẫn) khi có nhiều đoạn", () => {
    const evs = run(lines);
    expect(evs.at(-1)).toEqual({ t: "done", text: "Hôm nay trời nắng." });
  });
  it("một đoạn duy nhất: giữ nguyên, không chèn gì", () => {
    const evs = run([blockStart, d("Xin "), d("chào"), L({ type: "result", is_error: false, result: "Xin chào", usage: {} })]);
    expect(text(evs)).toBe("Xin chào");
    expect(evs.at(-1)).toEqual({ t: "done", text: "Xin chào" });
  });
  it("không có tin từng phần: các tin assistant đầy đủ nối bằng dấu phân cách", () => {
    const a = (t: string) => L({ type: "assistant", message: { content: [{ type: "text", text: t }] } });
    const evs = run([a("Tra cứu nhé."), a("Kết quả."), L({ type: "result", is_error: false, result: "Kết quả.", usage: {} })]);
    expect(text(evs)).toBe("Tra cứu nhé.\n\nKết quả.");
    expect(evs.at(-1)).toEqual({ t: "done", text: "Kết quả." });
  });
});
