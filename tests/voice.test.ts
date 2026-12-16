import { describe, expect, it } from "vitest";
import { cleanTranscript } from "../src/main/modules/voice";
describe("cleanTranscript", () => {
  it("giữ câu thật, bỏ thẻ", () => expect(cleanTranscript(" [BLANK_AUDIO] Nhắc tôi 3 giờ chiều (cười) ")).toBe("Nhắc tôi 3 giờ chiều"));
  it("loại câu bịa khi im lặng", () => {
    for (const j of ["Thank you.", "Cảm ơn các bạn đã theo dõi", "Hẹn gặp lại các bạn trong những video sau", "[BLANK_AUDIO]", "..."]) expect(cleanTranscript(j)).toBe("");
  });
  it("không loại câu có chứa 'cảm ơn' trong ý khác", () => expect(cleanTranscript("Cảm ơn, nhắc tôi họp lúc 9 giờ")).not.toBe(""));
  it("loại câu quảng cáo kênh mà whisper bịa khi chỉ có tiếng ồn", () => {
    for (const j of ["Hãy subscribe cho kênh Ghiền Mì Gõ Để không bỏ lỡ những video hấp dẫn", "Obrigado.", "Đăng ký kênh để ủng hộ mình nhé!", "Thank you so much."]) expect(cleanTranscript(j)).toBe("");
  });
  it("giữ câu thật khi lẫn câu rác", () => expect(cleanTranscript("Nhắc tôi họp lúc 9 giờ. Hãy subscribe cho kênh nhé.")).toBe("Nhắc tôi họp lúc 9 giờ."));
  it("gộp câu bị lặp", () => expect(cleanTranscript("Mình có thể quay bầu sâu. Mình có thể quay bầu sâu. Mình có thể quay bầu sâu.")).toBe("Mình có thể quay bầu sâu."));
  it("không động vào câu bình thường", () => {
    for (const ok of ["Thời tiết Hà Nội hôm nay thế nào?", "Đặt hẹn giờ 15 phút để nghỉ giải lao.", "Ghi chú, gửi báo cáo doanh thu quý 4 cho anh Tuấn trước thứ 6."]) expect(cleanTranscript(ok)).toBe(ok);
  });
});
