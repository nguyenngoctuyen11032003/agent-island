import { describe, expect, it } from "vitest";
import { artTheme, contrastRatio, dominantColor, ensureContrast, ensureContrastBg, hexToRgb, relativeLuminance, rgbToHex } from "../../src/core/art-contrast";
import { WCAG_AA_LARGE, WCAG_AA_NORMAL } from "../../src/core/ent-types";

/** PRNG có seed (mulberry32) để test lặp lại được. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const fill = (w: number, h: number, f: (i: number) => [number, number, number, number]) => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { const [r, g, b, a] = f(i); px.set([r, g, b, a], i * 4); }
  return px;
};

describe("WCAG: độ sáng và tương phản", () => {
  it("đen/trắng = 21:1, cùng màu = 1:1, đối xứng", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });
  it("giá trị tham chiếu đã biết", () => {
    expect(relativeLuminance("#000")).toBe(0);
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 6);
    expect(relativeLuminance("#ff0000")).toBeCloseTo(0.2126, 4);
    expect(relativeLuminance("#00ff00")).toBeCloseTo(0.7152, 4);
    expect(relativeLuminance("#0000ff")).toBeCloseTo(0.0722, 4);
    expect(contrastRatio("#767676", "#ffffff")).toBeGreaterThan(4.5); // #767676 là xám nhạt nhất vẫn đạt AA trên nền trắng
    expect(contrastRatio("#777777", "#ffffff")).toBeLessThan(4.5);
    expect(contrastRatio("#ff0000", "#ffffff")).toBeCloseTo(3.998, 2);
  });
  it("hex <-> rgb, đầu vào xấu về đen", () => {
    expect(hexToRgb("#1a2B3c")).toEqual([26, 43, 60]);
    expect(hexToRgb("#fff")).toEqual([255, 255, 255]);
    expect(hexToRgb("zzz")).toEqual([0, 0, 0]);
    expect(rgbToHex([0, 128, 300])).toBe("#0080ff");
  });
});

describe("ensureContrast", () => {
  it("đã đạt thì giữ nguyên", () => expect(ensureContrast("#ffffff", "#101010")).toBe("#ffffff"));
  it("nền tối: làm sáng chữ tối thiểu cho đạt 4,5 và giữ sắc độ", () => {
    const out = ensureContrast("#3a3a8a", "#101018");
    expect(contrastRatio(out, "#101018")).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    const [r, , b] = hexToRgb(out);
    expect(b).toBeGreaterThan(r); // vẫn thiên xanh
    expect(contrastRatio("#3a3a8a", "#101018")).toBeLessThan(WCAG_AA_NORMAL); // màu gốc chưa đạt
    // Đổi tối thiểu: đích thấp hơn thì màu ra gần màu gốc hơn.
    const near = ensureContrast("#3a3a8a", "#101018", 3);
    expect(contrastRatio(near, "#101018")).toBeGreaterThanOrEqual(3);
    expect(relativeLuminance(near)).toBeLessThan(relativeLuminance(out));
  });
  it("nền sáng: làm tối chữ", () => {
    const out = ensureContrast("#9aa0b0", "#f4f4f8");
    expect(contrastRatio(out, "#f4f4f8")).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    expect(relativeLuminance(out)).toBeLessThan(relativeLuminance("#9aa0b0"));
  });
  it("nền xám giữa mà đích quá cao: trả trắng/đen tốt hơn, không ném", () => {
    const out = ensureContrast("#808080", "#777777", 12);
    expect(["#ffffff", "#000000"]).toContain(out);
  });
  it("ensureContrastBg chỉnh nền thay vì chữ", () => {
    const bg = ensureContrastBg("#ffffff", "#9090a0", WCAG_AA_NORMAL);
    expect(contrastRatio("#ffffff", bg)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    expect(relativeLuminance(bg)).toBeLessThan(relativeLuminance("#9090a0"));
  });
  it("quét ngẫu nhiên: luôn đạt mức yêu cầu (min ≤ 7) trên mọi nền", () => {
    const r = rng(7);
    const hex = () => rgbToHex([r() * 255, r() * 255, r() * 255]);
    for (let i = 0; i < 300; i++) {
      const fg = hex(), bg = hex(), min = [3, 4.5, 7][i % 3]!;
      const out = ensureContrast(fg, bg, min);
      // Nền xám giữa không thể đạt 7 bằng trắng/đen: chỉ kiểm khi đích khả thi.
      const feasible = Math.max(contrastRatio("#ffffff", bg), contrastRatio("#000000", bg)) >= min;
      if (feasible) expect(contrastRatio(out, bg)).toBeGreaterThanOrEqual(min);
    }
  });
});

describe("dominantColor", () => {
  it("chọn màu nổi nhất, bỏ nền xám/trong suốt", () => {
    const px = fill(8, 8, (i) => (i < 40 ? [128, 128, 128, 255] : i < 50 ? [0, 255, 0, 0] : [220, 30, 40, 255]));
    const c = dominantColor(px, 8, 8)!;
    const [r, g, b] = hexToRgb(c);
    expect(r).toBeGreaterThan(180);
    expect(g).toBeLessThan(60);
    expect(b).toBeLessThan(70);
  });
  it("ảnh xám / trong suốt / rỗng / kích thước sai → null", () => {
    expect(dominantColor(fill(4, 4, () => [90, 90, 90, 255]), 4, 4)).toBeNull();
    expect(dominantColor(fill(4, 4, () => [255, 0, 0, 10]), 4, 4)).toBeNull();
    expect(dominantColor(new Uint8ClampedArray(0), 0, 0)).toBeNull();
    expect(dominantColor(new Uint8ClampedArray(8), 10, 10)).toBeNull();
    expect(dominantColor(fill(2, 2, () => [255, 255, 255, 255]), 2, 2)).toBeNull();
  });
  it("nhiều màu: màu chiếm nhiều + bão hòa thắng", () => {
    const px = fill(10, 10, (i) => (i % 5 === 0 ? [30, 60, 220, 255] : [220, 200, 40, 255]));
    const [r, , b] = hexToRgb(dominantColor(px, 10, 10)!);
    expect(r).toBeGreaterThan(b); // vàng chiếm 80%
  });
});

describe("artTheme luôn đạt AA", () => {
  const check = (t: ReturnType<typeof artTheme>) => {
    expect(t.text).toMatch(/^#[0-9a-f]{6}$/);
    expect(t.deep).toMatch(/^#[0-9a-f]{6}$/);
    expect(t.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(t.glow).toMatch(/^rgba\(\d+, \d+, \d+, 0\.45\)$/);
    expect(contrastRatio(t.text, t.deep)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    expect(contrastRatio(t.accent, t.deep)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
  };
  it("trường hợp biên: đen, trắng, xám, trong suốt, một màu thuần, rỗng", () => {
    const solid = (rgba: [number, number, number, number]) => fill(6, 6, () => rgba);
    for (const px of [solid([0, 0, 0, 255]), solid([255, 255, 255, 255]), solid([128, 128, 128, 255]), solid([255, 0, 0, 0]), solid([255, 0, 0, 255]), solid([0, 255, 255, 255]), solid([255, 255, 0, 255]), solid([0, 0, 255, 255]), solid([255, 0, 255, 255])]) check(artTheme(px, 6, 6));
    check(artTheme(new Uint8ClampedArray(0), 0, 0));
    check(artTheme([], 5, 5));
  });
  it("≥ 200 ảnh ngẫu nhiên có seed (đủ kiểu: nhiễu, mảng màu, xám, nền trong suốt)", () => {
    const r = rng(20260101);
    let n = 0;
    for (let k = 0; k < 240; k++) {
      const w = 1 + Math.floor(r() * 24), h = 1 + Math.floor(r() * 24), mode = k % 4;
      const base: [number, number, number] = [r() * 255, r() * 255, r() * 255];
      const px = fill(w, h, () => {
        if (mode === 0) return [r() * 255, r() * 255, r() * 255, r() * 255];
        if (mode === 1) return [base[0] + r() * 20, base[1] + r() * 20, base[2] + r() * 20, 255];
        if (mode === 2) { const v = r() * 255; return [v, v, v, 255]; }
        return r() < 0.5 ? [base[0], base[1], base[2], 255] : [r() * 255, r() * 255, r() * 255, r() < 0.7 ? 0 : 255];
      });
      check(artTheme(px, w, h));
      n++;
    }
    expect(n).toBeGreaterThanOrEqual(200);
  });
  it("màu bìa đỏ cho accent đỏ, nền tối cùng sắc", () => {
    const t = artTheme(fill(8, 8, () => [210, 30, 40, 255]), 8, 8);
    const [r, g, b] = hexToRgb(t.accent);
    expect(r).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(b);
    expect(relativeLuminance(t.deep)).toBeLessThan(0.03);
  });
  it("xác định: cùng pixel → cùng kết quả", () => {
    const px = fill(8, 8, (i) => [i * 3, 200 - i, 90, 255]);
    expect(artTheme(px, 8, 8)).toEqual(artTheme(px, 8, 8));
  });
});
