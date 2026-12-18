import { describe, expect, it } from "vitest";
import { CORE, NAMESPACES, t } from "../../src/renderer/i18n";

const REQUIRED_NS = ["assistant", "models", "codex", "calendar", "controls", "peeks", "notifications", "media", "updates", "platform", "inbox", "profiles", "ent", "agents", "quick", "tools", "live", "health", "smart", "trouble"];

describe("i18n gộp", () => {
  it("có sẵn đủ 20 namespace", () => {
    expect(Object.keys(NAMESPACES).sort()).toEqual([...REQUIRED_NS].sort());
  });

  it("bộ chuỗi gốc: vi và en có cùng khóa, không chuỗi rỗng", () => {
    expect(Object.keys(CORE.en).sort()).toEqual(Object.keys(CORE.vi).sort());
    for (const v of [...Object.values(CORE.vi), ...Object.values(CORE.en)]) expect(String(v).trim()).not.toBe("");
  });

  for (const [ns, d] of Object.entries(NAMESPACES)) {
    it(`namespace "${ns}": vi và en có cùng khóa, không chuỗi rỗng, khóa không chứa dấu chấm`, () => {
      expect(Object.keys(d.en).sort()).toEqual(Object.keys(d.vi).sort());
      for (const k of Object.keys(d.vi)) expect(k).not.toContain(".");
      for (const v of [...Object.values(d.vi), ...Object.values(d.en)]) expect(String(v).trim()).not.toBe("");
    });
  }

  it("t(): khóa gốc giữ nguyên hành vi cũ", () => {
    expect(t("vi", "agents")).toBe("Agent");
    expect(t("en", "agents")).toBe("Agents");
  });

  it("t(): khóa namespace/khóa lạ không làm sập, trả lại chính khóa", () => {
    expect(t("vi", "calendar.khongCo" as never)).toBe("calendar.khongCo");
    expect(t("en", "khongCo" as never)).toBe("khongCo");
  });
});
