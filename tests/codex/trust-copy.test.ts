import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import codexI18n from "../../src/renderer/i18n/codex";

const ns = codexI18n as unknown as { vi: Record<string, string>; en: Record<string, string> };

// Codex 0.166 chỉ chạy hook đã được tin cậy. Dấu "Đã cài" trơn dễ khiến người dùng tưởng hook đã hoạt động.
describe("hướng dẫn tin cậy hook Codex", () => {
  it("trạng thái hook 'đã cài' nói rõ còn phải tin cậy trong Codex (vi và en)", () => {
    expect(ns.vi.stOnTrust).toMatch(/tin cậy/i);
    expect(ns.vi.stOnTrust).toContain("/hooks");
    expect(ns.en.stOnTrust).toMatch(/trust/i);
    expect(ns.en.stOnTrust).toContain("/hooks");
  });
  it("trang Codex dùng chữ đó cho trạng thái hook, không dùng chữ 'Đã cài' trơn", () => {
    const src = readFileSync("src/renderer/settings-tabs/codex.tsx", "utf8");
    expect(src).toContain("codex.stOnTrust");
    expect(src).not.toMatch(/STATE_KEY\.on\b/);
  });
  it("mô tả nhắc lời nhắc tự hiện khi mở Codex (vi và en)", () => {
    expect(ns.vi.trustDesc).toMatch(/Trust all and continue/);
    expect(ns.en.trustDesc).toMatch(/Trust all and continue/);
    expect(ns.vi.trustDesc).toContain("/hooks");
    expect(ns.en.trustDesc).toContain("/hooks");
  });
  it("vẫn giữ ý cài lại y hệt không phải tin cậy lại", () => {
    expect(ns.vi.trustDesc).toMatch(/Cài lại y hệt/);
    expect(ns.en.trustDesc).toMatch(/Reinstalling the same hook/);
  });
});
