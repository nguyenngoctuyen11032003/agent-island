import { describe, expect, it } from "vitest";
import { plainForSpeech, SentenceChunker } from "../../src/core/speech";

describe("rv2: plainForSpeech — dấu * của phép nhân không phải in nghiêng", () => {
  it("'5 * 3 * 2' giữ nguyên ba số và hai dấu nhân (không nuốt dấu rồi dính số)", () => {
    expect(plainForSpeech("5 * 3 * 2 = 30")).toBe("5 * 3 * 2 = 30");
    expect(plainForSpeech("Kết quả của a * b * c là gì")).toBe("Kết quả của a * b * c là gì");
  });
  it("in nghiêng thật vẫn được gỡ", () => {
    expect(plainForSpeech("*không phải* in nghiêng")).toBe("không phải in nghiêng");
    expect(plainForSpeech("đây là _quan trọng_ nhé")).toBe("đây là quan trọng nhé");
  });
});

describe("rv2: plainForSpeech — nhãn đọc theo ngôn ngữ giọng", () => {
  it("mặc định tiếng Việt như cũ", () => {
    expect(plainForSpeech("```js\nx\n```")).toContain("(đoạn mã)");
    expect(plainForSpeech("vào https://example.com/x nhé")).toBe("vào liên kết nhé");
  });
  it("giọng tiếng Anh không bị chèn chữ Việt", () => {
    const code = plainForSpeech("see:\n```js\nx\n```", "en");
    expect(code).toContain("(code block)");
    expect(code).not.toContain("đoạn mã");
    expect(plainForSpeech("go to https://example.com/x now", "en")).toBe("go to link now");
  });
  it("SentenceChunker truyền ngôn ngữ xuống", () => {
    const c = new SentenceChunker(8, 120, 8, "en");
    const out = [...c.push("Here is the code block below.\n```js\nlet a = 1\n```\n"), ...c.flush()].join(" ");
    expect(out).toContain("(code block)");
    expect(out).not.toContain("đoạn mã");
  });
});
