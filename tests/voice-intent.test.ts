import { describe, expect, it } from "vitest";
import { voiceDecision, voiceConfirmable } from "../src/core/voice-intent";

describe("voiceDecision", () => {
  it("xác nhận", () => { for (const s of ["Đồng ý.", "ok nhé", "Làm đi!", "Xác nhận", "được rồi ạ", "Yes please"]) expect(voiceDecision(s), s).toBe("confirm"); });
  it("bỏ qua", () => { for (const s of ["Thôi.", "không cần", "Hủy đi", "bỏ qua nhé", "No"]) expect(voiceDecision(s), s).toBe("dismiss"); });
  it("câu dài hay câu khác thì không đoán", () => {
    for (const s of ["không, ý tôi là nhắc lúc 5 giờ", "ok vậy mấy giờ rồi", "được không", "thời tiết hôm nay", ""]) expect(voiceDecision(s), s).toBe(null);
  });
  it("giọng nói không xác nhận được thẻ mở/tìm kiếm/agent", () => {
    expect(voiceConfirmable("open")).toBe(false);
    expect(voiceConfirmable("search")).toBe(false);
    expect(voiceConfirmable("agent")).toBe(false);
    expect(voiceConfirmable("reminder")).toBe(true);
  });
});
