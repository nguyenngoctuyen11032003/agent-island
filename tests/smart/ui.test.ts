import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SMART_SETTINGS, type SmartSettings } from "../../src/core/smart-settings";
import { dict, makeTl } from "../../src/renderer/smart/i18n";
import { SmartSettingsView, type SmartStatus } from "../../src/renderer/smart/SmartSettings";

const STATUS: SmartStatus = { state: { captureProtected: true, mode: "normal" }, sources: [{ id: "obs", label: "OBS Studio" }], recent: ["code", "hades", "obs64"], keys: true };
const html = (lang: "vi" | "en", s: Partial<SmartSettings> = {}, status: SmartStatus | null = STATUS) =>
  renderToStaticMarkup(createElement(SmartSettingsView, { t: makeTl(lang), settings: { ...DEFAULT_SMART_SETTINGS, hideOnCapture: true, ...s }, onSettings: vi.fn(), status }));

describe("i18n", () => {
  it("vi và en cùng bộ khóa, không rỗng, cùng biến chèn", () => {
    expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort());
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(dict.vi) as Array<keyof typeof dict.vi>) {
      expect(dict.vi[k].trim().length, k).toBeGreaterThan(0);
      expect(dict.en[k].trim().length, k).toBeGreaterThan(0);
      expect(vars(dict.en[k]), k).toEqual(vars(dict.vi[k]));
      expect(k).not.toContain(".");
    }
  });
});

describe("SmartSettingsView", () => {
  it("hiện đủ công tắc quy tắc, bằng cả vi và en", () => {
    for (const lang of ["vi", "en"] as const) {
      const t = makeTl(lang);
      const h = html(lang);
      for (const k of ["enabled", "capture", "captureKeys", "game", "assistant"] as const) expect(h, `${lang}:${k}`).toContain(t(k));
      expect(h).toContain(t("overridesTitle"));
    }
  });
  it("trạng thái: đang che vì OBS Studio; khi không chụp thì báo chưa phát hiện", () => {
    expect(html("vi")).toContain("OBS Studio");
    expect(html("en", {}, { ...STATUS, state: { captureProtected: false, mode: "normal" }, sources: [] })).toContain(makeTl("en")("statusIdle"));
  });
  it("công tắc tổng tắt: mọi công tắc quy tắc bị vô hiệu, không hiện phần phụ của 'ẩn khi chụp'", () => {
    const h = html("vi", { enabled: false });
    expect(h).not.toContain(makeTl("vi")("captureKeys"));
    expect((h.match(/disabled=""/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
  it("hideOnCapture tắt → không hiện tùy chọn phím/kiểu ẩn", () => {
    const h = html("vi", { hideOnCapture: false });
    expect(h).not.toContain(makeTl("vi")("captureKeys"));
    expect(h).not.toContain(makeTl("vi")("actionHide"));
  });
  it("bảng ghi đè: mỗi dòng có nhóm chọn chế độ và nút xóa có nhãn truy cập; trống thì có lời giải thích", () => {
    expect(html("vi")).toContain(makeTl("vi")("overridesEmpty"));
    const h = html("vi", { overrides: [{ app: "hades", mode: "normal" }, { app: "code", mode: "orb" }] });
    expect(h).toContain('aria-label="Chế độ island khi hades ở phía trước"');
    expect(h).toContain('aria-label="Xóa ghi đè của code"');
    expect(h).not.toContain(makeTl("vi")("overridesEmpty"));
  });
  it("ứng dụng gần đây đã có ghi đè thì không gợi ý lại", () => {
    const h = html("vi", { overrides: [{ app: "code", mode: "normal" }] });
    expect(h).toContain('value="hades"');
    expect(h).not.toContain('value="code"');
  });
  it("không có nút chỉ-icon thiếu aria-label", () => {
    const h = html("en", { overrides: [{ app: "x", mode: "hidden" }] });
    for (const m of h.matchAll(/<button[^>]*>/g)) expect(m[0]).toMatch(/aria-label=|>$/); // nút có chữ thì không cần
    expect(h).toContain('aria-label="Remove override for x"');
  });
});

describe("smart.css", () => {
  const css = readFileSync("src/renderer/styles/smart.css", "utf8");
  it("chỉ dùng token, không màu/khoảng cách viết cứng; lớp có tiền tố smt-", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(css.replace(/border(-\w+)?:\s*1px /g, "")).not.toMatch(/:\s*-?\d+(\.\d+)?px/); // độ dày viền 1px là ngoại lệ chung
    for (const m of css.matchAll(/(?:^|[,}]\s*)\.([a-zA-Z][\w-]*)/gm)) expect(m[1]).toMatch(/^(smt-|ai-card$)/);
  });
  it("không animate gì (chỉ bố cục tĩnh)", () => { expect(css).not.toMatch(/transition|animation|@keyframes/); });
});
