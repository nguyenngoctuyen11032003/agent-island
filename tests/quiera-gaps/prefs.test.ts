import { describe, expect, it } from "vitest";
import { moveTab, orderTabs, resolveLanguage, sanitizeMotion, sanitizeTabIds, shouldReduceMotion, tabVisible } from "../../src/core/prefs";

describe("thứ tự và ẩn tab", () => {
  const tabs = ["assistant", "agents", "timer", "notes", "calendar"].map((id) => ({ id }));
  it("không có thứ tự: giữ mặc định", () => expect(orderTabs(tabs, []).map((t) => t.id)).toEqual(["assistant", "agents", "timer", "notes", "calendar"]));
  it("tab được nêu đứng trước, còn lại giữ thứ tự mặc định; id lạ bị bỏ qua", () => {
    expect(orderTabs(tabs, ["calendar", "ghost", "timer"]).map((t) => t.id)).toEqual(["calendar", "timer", "assistant", "agents", "notes"]);
  });
  it("làm sạch id: bỏ home, trùng, kiểu sai, ký tự lạ; giữ id chưa biết", () => {
    expect(sanitizeTabIds(["timer", "timer", "home", 3, "", "a b", "../x", "future-tab"])).toEqual(["timer", "future-tab"]);
    expect(sanitizeTabIds("timer")).toEqual([]);
  });
  it("tab ẩn không hiện, trừ tab đang mở", () => {
    expect(tabVisible("timer", "home", true, ["timer"])).toBe(false);
    expect(tabVisible("timer", "timer", true, ["timer"])).toBe(true);
    expect(tabVisible("clip", "home", false, [])).toBe(false);
  });
  it("đổi chỗ lên/xuống, không vượt biên", () => {
    expect(moveTab(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveTab(["a", "b", "c"], "c", 1)).toEqual(["a", "b", "c"]);
    expect(moveTab(["a", "b"], "z", 1)).toEqual(["a", "b"]);
  });
});

describe("ngôn ngữ và chuyển động", () => {
  it("theo Windows: vi-VN → vi, en/fr → en, không biết → giữ lựa chọn", () => {
    expect(resolveLanguage(true, "en", ["vi-VN", "en-US"])).toBe("vi");
    expect(resolveLanguage(true, "vi", ["fr-FR", "en-US"])).toBe("en");
    expect(resolveLanguage(true, "vi", ["ja-JP"])).toBe("en");
    expect(resolveLanguage(true, "vi", [])).toBe("en");
    expect(resolveLanguage(false, "vi", ["en-US"])).toBe("vi");
  });
  it("mức chuyển động", () => {
    expect(sanitizeMotion("bogus")).toBe("system");
    expect(shouldReduceMotion("system", true)).toBe(true);
    expect(shouldReduceMotion("full", true)).toBe(false);
    expect(shouldReduceMotion("reduced", false)).toBe(true);
  });
});
