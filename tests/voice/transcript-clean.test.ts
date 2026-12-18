import { describe, expect, it } from "vitest";
import { cleanTranscript } from "../../src/main/modules/voice";

describe("cleanTranscript: lọc ảo giác Whisper (bổ sung chống lặp từ)", () => {
  it("từ lặp ≥ 4 lần liên tiếp gộp thành một, câu thường giữ nguyên", () => {
    expect(cleanTranscript("à à à à à à")).toBe("à");
    expect(cleanTranscript("Mở lịch hôm nay. ừ ừ ừ ừ")).toBe("Mở lịch hôm nay. ừ");
    expect(cleanTranscript("no no no no no, I said no")).toBe("no, I said no");
  });
  it("lặp ít hơn 4 lần (lời nói thật: 'rất rất đẹp', 'đi đi đi') không bị đụng", () => {
    expect(cleanTranscript("rất rất đẹp")).toBe("rất rất đẹp");
    expect(cleanTranscript("đi đi đi nào")).toBe("đi đi đi nào");
  });
  it("vẫn bỏ câu rác quen thuộc và thẻ [..]", () => {
    expect(cleanTranscript("Thank you for watching")).toBe("");
    expect(cleanTranscript("[Music] Bật nhạc đi")).toBe("Bật nhạc đi");
  });
});
