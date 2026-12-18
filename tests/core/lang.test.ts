import { describe, expect, it } from "vitest";
import { languageSettingOf, langFromLocales, resolveLanguage } from "../../src/core/lang";

describe("resolveLanguage (auto | vi | en)", () => {
  it("auto theo locale Windows", () => {
    expect(resolveLanguage("auto", "vi-VN")).toBe("vi");
    expect(resolveLanguage("auto", "en-US")).toBe("en");
    expect(resolveLanguage("auto", "en-GB")).toBe("en");
    expect(resolveLanguage("auto", "fr-FR")).toBe("en");
    expect(resolveLanguage("auto", "")).toBe("en");
    expect(resolveLanguage("auto", [])).toBe("en");
    expect(resolveLanguage("auto", undefined)).toBe("en");
    expect(resolveLanguage("auto", ["fr-FR", "vi"])).toBe("vi");
    expect(resolveLanguage("auto", "VI_vn")).toBe("vi");
  });
  it("lựa chọn tường minh thắng locale", () => {
    expect(resolveLanguage("vi", "en-US")).toBe("vi");
    expect(resolveLanguage("en", "vi-VN")).toBe("en");
  });
  it("giá trị lạ coi như auto", () => {
    expect(resolveLanguage("xx", "vi-VN")).toBe("vi");
    expect(resolveLanguage(undefined, "ja-JP")).toBe("en");
  });
  it("ánh xạ lưu trữ ↔ 3 trạng thái", () => {
    expect(languageSettingOf(true, "vi")).toBe("auto");
    expect(languageSettingOf(false, "en")).toBe("en");
    expect(langFromLocales(undefined)).toBe("en");
  });
});
