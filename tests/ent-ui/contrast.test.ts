import { describe, expect, it } from "vitest";
import { WCAG_AA_LARGE, WCAG_AA_NORMAL } from "../../src/core/ent-types";
import { artTheme, contrastRatio, ensureContrast, luminance, parseColor, toHex } from "../../src/renderer/ent/contrast";

describe("parseColor", () => {
  it("đọc hex, rgb, hsl (cả dạng hiện đại và dấu phẩy)", () => {
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseColor("#1a2b3c")).toEqual({ r: 26, g: 43, b: 60 });
    expect(parseColor("rgb(10 20 30)")).toEqual({ r: 10, g: 20, b: 30 });
    expect(parseColor("rgba(10, 20, 30, .5)")).toEqual({ r: 10, g: 20, b: 30 });
    expect(parseColor("hsl(0 100% 50%)")).toEqual({ r: 255, g: 0, b: 0 });
    expect(parseColor("hsl(120, 100%, 25%)")).toEqual({ r: 0, g: 128, b: 0 });
    expect(parseColor("hsl(220 8% 50% / .35)")).not.toBeNull();
  });
  it("rác → null", () => { for (const x of ["", "xanh", "#12", "hsl(a b c)", "url(x)"]) expect(parseColor(x), x).toBeNull(); });
});

describe("contrastRatio / luminance", () => {
  it("trắng-đen = 21, cùng màu = 1, đối xứng", () => {
    expect(contrastRatio("#fff", "#000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777", "#777")).toBeCloseTo(1, 5);
    expect(contrastRatio("#123456", "#fedcba")).toBeCloseTo(contrastRatio("#fedcba", "#123456"), 10);
    expect(luminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 5);
  });
  it("màu không đọc được → 1 (coi như không đạt)", () => { expect(contrastRatio("zzz", "#000")).toBe(1); });
});

describe("ensureContrast", () => {
  it("đã đạt thì giữ nguyên (dạng hex)", () => { expect(ensureContrast("#ffffff", "#000000")).toBe("#ffffff"); });
  it("nền tối: làm sáng đến khi đạt ngưỡng, giữ sắc độ", () => {
    const out = ensureContrast("hsl(220 60% 25%)", "#131318", WCAG_AA_NORMAL);
    expect(contrastRatio(out, "#131318")).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    const rgb = parseColor(out)!; expect(rgb.b).toBeGreaterThan(rgb.r);
  });
  it("nền sáng: làm tối", () => {
    const out = ensureContrast("#ffe9a0", "#ffffff", WCAG_AA_NORMAL);
    expect(contrastRatio(out, "#ffffff")).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
  });
  it("màu hỏng → trắng hoặc đen đạt ngưỡng", () => {
    expect(contrastRatio(ensureContrast("???", "#101010"), "#101010")).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    expect(contrastRatio(ensureContrast("???", "#f0f0f0"), "#f0f0f0")).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
  });
  it("quét 360 sắc độ × độ sáng nền: luôn đạt AA (tính chất)", () => {
    for (let h = 0; h < 360; h += 15) for (const l of [5, 20, 50, 80, 95]) {
      const bg = `hsl(${h} 40% ${l}%)`;
      const out = ensureContrast(`hsl(${(h + 90) % 360} 70% 50%)`, bg, WCAG_AA_NORMAL);
      expect(contrastRatio(out, bg), `${h}/${l}`).toBeGreaterThanOrEqual(WCAG_AA_NORMAL - 0.05);
    }
  });
});

describe("artTheme", () => {
  const covers = [
    { accent: "hsl(220 8% 70%)", deep: "hsl(220 8% 12%)" },
    { accent: "hsl(48 90% 68%)", deep: "hsl(48 63% 14%)" },
    { accent: "hsl(0 70% 68%)", deep: "hsl(0 49% 14%)" },
    { accent: "hsl(260 55% 20%)", deep: "hsl(260 40% 40%)" }, // bìa xấu: accent tối hơn nền
    { accent: "#ffffff", deep: "#ffffff" },
  ];
  it("chữ chính, chữ phụ đạt 4,5 và thanh đạt 3 trên nền thẻ tô", () => {
    for (const c of covers) {
      const th = artTheme(c);
      expect(contrastRatio(th.text, th.bg), JSON.stringify(c)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(contrastRatio(th.sub, th.bg), JSON.stringify(c)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(contrastRatio(th.bar, th.bg), JSON.stringify(c)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
      expect(contrastRatio(th.onBar, th.bar), JSON.stringify(c)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(th.ok).toBe(true);
    }
  });
  it("không có bìa: bảng màu mặc định vẫn đạt", () => {
    const th = artTheme(null);
    expect(th.ok).toBe(true);
    expect(toHex(parseColor(th.bg)!)).toBe(th.bg);
  });
});
