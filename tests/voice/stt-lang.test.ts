import { describe, expect, it } from "vitest";
import { MIN_OTHER_LOGPROB, OTHER_LANG_MARGIN, RETRY_OTHER_MS, WEAK_LOGPROB, looksLike, otherLang, preferOther, shouldTryOtherLang } from "../../src/core/stt-lang";

describe("stt-lang: khi nào thử ngôn ngữ thứ hai", () => {
  const ms = 1500;
  it("câu bình thường (có chữ, tin cậy) → KHÔNG tốn thêm lượt nhận dạng", () => {
    expect(shouldTryOtherLang({ text: "Nhắc tôi họp lúc ba giờ chiều", logprob: -0.2 }, ms)).toBe(false);
    expect(shouldTryOtherLang({ text: "Open Notepad", logprob: -0.69 }, ms)).toBe(false);
    expect(shouldTryOtherLang({ text: "Mở lịch", logprob: null }, ms)).toBe(false); // whisper-cli: không có độ tin cậy
  });
  it("rỗng hoặc tự thấy đoán → thử", () => {
    expect(shouldTryOtherLang({ text: "", logprob: -0.1 }, ms)).toBe(true);
    expect(shouldTryOtherLang({ text: "Cái gì đang ở đây?", logprob: -0.75 }, ms)).toBe(true);
    expect(shouldTryOtherLang({ text: "x", logprob: WEAK_LOGPROB - 0.01 }, ms)).toBe(true);
  });
  it("quá ít tiếng nói thì không thử", () => { expect(shouldTryOtherLang({ text: "", logprob: null }, RETRY_OTHER_MS - 1)).toBe(false); });
});

describe("stt-lang: chọn bản nào", () => {
  it("bản chính rỗng + bản kia có chữ → dùng bản kia", () => { expect(preferOther({ text: "", logprob: -0.1 }, { text: "What time is it?", logprob: -0.05 }, "en")).toBe(true); });
  it("cả hai rỗng → không", () => { expect(preferOther({ text: "", logprob: null }, { text: "", logprob: -0.1 }, "en")).toBe(false); });
  it("bản chính có chữ: bản kia phải hơn rõ rệt", () => {
    const first = { text: "Cái gì đang ở đây?", logprob: -0.5 };
    expect(preferOther(first, { text: "What is on my calendar today?", logprob: -0.04 }, "en")).toBe(true);
    expect(preferOther(first, { text: "What is on my calendar today?", logprob: -0.5 + OTHER_LANG_MARGIN - 0.01 }, "en")).toBe(false);
    expect(preferOther(first, { text: "What is on my calendar today?", logprob: -0.5 + OTHER_LANG_MARGIN + 0.01 }, "en")).toBe(true);
  });
  it("bản kia chỉ nhận khi đủ tự tin (không nhận tiếng Anh vô nghĩa đọc từ tiếng Việt ồn)", () => {
    expect(preferOther({ text: "", logprob: null }, { text: "Now we will see the page of the page.", logprob: -0.6 }, "en")).toBe(false);
    expect(preferOther({ text: "", logprob: null }, { text: "What time is it?", logprob: MIN_OTHER_LOGPROB + 0.01 }, "en")).toBe(true);
  });
  it("bản 'tiếng Anh' có chữ Việt thì không nhận (không phải tiếng Anh thật)", () => {
    expect(preferOther({ text: "", logprob: null }, { text: "Cái gì đang ở đây?", logprob: -0.01 }, "en")).toBe(false);
  });
  it("tiện ích", () => {
    expect(otherLang("vi")).toBe("en"); expect(otherLang("en")).toBe("vi");
    expect(looksLike("Open Notepad", "en")).toBe(true); expect(looksLike("Mở Notepad", "en")).toBe(false); expect(looksLike("anything", "vi")).toBe(true);
  });
});
