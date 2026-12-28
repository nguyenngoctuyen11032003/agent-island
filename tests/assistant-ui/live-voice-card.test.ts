import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LiveView, type VoiceStatus } from "../../src/renderer/assistant/LiveView";
import { LangContext } from "../../src/renderer/i18n";

const html = (voice: VoiceStatus, lang: "vi" | "en" = "vi", hint?: string) =>
  renderToStaticMarkup(createElement(LangContext.Provider, { value: lang }, createElement(LiveView, {
    voice, hint, phase: "waiting", caption: { you: "", ai: "" }, canSpeak: true, ttsLoading: null, barge: true, last: undefined, lang,
    onOrb() {}, onEnd() {}, onDecide() {},
  })));

describe("thẻ Live khi chưa nghe được", () => {
  it("thiếu Visual C++: nói rõ lý do và có nút sửa, không đứng ở 'Đang chuẩn bị…'", () => {
    const vi = html({ ready: false, installing: false, runtime: { state: "missing", code: "0xC0000135" } });
    expect(vi).toContain("Visual C++");
    expect(vi).toContain("Sửa ngay");
    expect(vi).not.toContain("Đang chuẩn bị");
    const en = html({ ready: false, installing: false, runtime: { state: "missing" } }, "en");
    expect(en).toContain("Fix now");
    expect(en).not.toContain("Getting ready");
  });
  it("đang sửa: có dòng tiến độ, không còn nút bấm lần nữa", () => {
    const h = html({ ready: false, installing: false, runtime: { state: "missing", repairing: { step: "install", pct: 0 } } });
    expect(h).toContain("Bấm “Có”");
    expect(h).not.toContain("Sửa ngay");
  });
  it("chưa sẵn sàng mà không có lỗi nào: vẫn có nút để tự bắt đầu tải (không kẹt vô hạn)", () => {
    const h = html({ ready: false, installing: false });
    expect(h).toContain("Đang chuẩn bị");
    expect(h).toContain("Tải và cài");
  });
  it("sẵn sàng: hiện lời nhắc micro khi có", () => {
    expect(html({ ready: true, installing: false }, "vi", "Mình chưa nghe thấy bạn")).toContain("Mình chưa nghe thấy bạn");
  });
});
