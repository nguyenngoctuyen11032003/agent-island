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

describe("cleanTranscript: lời cảm ơn/chào thật của người dùng (có bằng chứng chắc) vs ảo giác trên tiếng ồn", () => {
  it("không có bằng chứng → như cũ (bỏ)", () => {
    for (const j of ["Cảm ơn.", "Cảm ơn rất nhiều", "Hẹn gặp lại", "Thank you."]) expect(cleanTranscript(j), j).toBe("");
  });
  it("confident → giữ khi là câu duy nhất", () => {
    for (const j of ["Cảm ơn.", "Cảm ơn rất nhiều", "Hẹn gặp lại.", "Thank you"]) expect(cleanTranscript(j, { confident: true }), j).toBe(j);
    for (const j of ["Cảm ơn bạn nhé", "Tạm biệt."]) expect(cleanTranscript(j), j).toBe(j); // chưa từng bị coi là rác
  });
  it("confident vẫn bỏ câu quảng cáo/phụ đề kiểu YouTube và 'cảm ơn các bạn đã theo dõi'", () => {
    for (const j of ["Hãy subscribe cho kênh Ghiền Mì Gõ Để không bỏ lỡ những video hấp dẫn", "Cảm ơn các bạn đã theo dõi", "Cảm ơn các bạn đã xem video", "Phụ đề được thực hiện bởi cộng đồng Amara.org", "Subtitles by the Amara.org community"]) expect(cleanTranscript(j, { confident: true }), j).toBe("");
  });
  it("câu rác nằm lẫn trong câu thật vẫn bị bỏ dù confident", () => {
    expect(cleanTranscript("Nhắc tôi họp lúc 9 giờ. Cảm ơn.", { confident: true })).toBe("Nhắc tôi họp lúc 9 giờ.");
  });
});
