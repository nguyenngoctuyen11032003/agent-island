import { describe, expect, it } from "vitest";
import { cleanTranscript } from "../src/main/modules/voice";
describe("cleanTranscript", () => {
  it("giữ câu thật, bỏ thẻ", () => expect(cleanTranscript(" [BLANK_AUDIO] Nhắc tôi 3 giờ chiều (cười) ")).toBe("Nhắc tôi 3 giờ chiều"));
  it("loại câu bịa khi im lặng", () => {
    for (const j of ["Thank you.", "Cảm ơn các bạn đã theo dõi", "Hẹn gặp lại các bạn trong những video sau", "[BLANK_AUDIO]", "..."]) expect(cleanTranscript(j)).toBe("");
  });
  it("không loại câu có chứa 'cảm ơn' trong ý khác", () => expect(cleanTranscript("Cảm ơn, nhắc tôi họp lúc 9 giờ")).not.toBe(""));
});
