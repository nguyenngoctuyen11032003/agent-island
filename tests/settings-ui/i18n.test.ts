import { describe, expect, it } from "vitest";
import { SETTINGS_STRINGS, st } from "../../src/renderer/settings-i18n";

describe("chuỗi khung Cài đặt", () => {
  it("vi và en cùng khóa, không rỗng, cùng tập biến {…}", () => {
    expect(Object.keys(SETTINGS_STRINGS.en).sort()).toEqual(Object.keys(SETTINGS_STRINGS.vi).sort());
    const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
    for (const k of Object.keys(SETTINGS_STRINGS.vi) as Array<keyof typeof SETTINGS_STRINGS.vi>) {
      expect(SETTINGS_STRINGS.vi[k].trim(), k).not.toBe("");
      expect(SETTINGS_STRINGS.en[k].trim(), k).not.toBe("");
      expect(vars(SETTINGS_STRINGS.en[k]), k).toBe(vars(SETTINGS_STRINGS.vi[k]));
    }
  });
  it("st thay biến, giữ nguyên biến thiếu, không bao giờ undefined", () => {
    expect(st("vi", "search.none", { q: "abc" })).toContain("“abc”");
    expect(st("en", "search.count", { n: 3 })).toBe("3 results");
    expect(st("vi", "search.none")).toContain("{q}");
    expect(st("en", "khong.co" as never)).toBe("khong.co");
  });
});
