import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AA_LARGE, AA_NORMAL, composite, contrastRatio, luminance, meetsAA, parseColor, suggestForeground } from "../../src/core/contrast";

const ROOT = join(__dirname, "..", "..");

/** Lấy các khai báo `--ai-*: giá trị;` trong khối bắt đầu bằng `selector {`. */
export function readTokens(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector + " {");
  if (start < 0) throw new Error("không thấy khối " + selector);
  let depth = 0, i = css.indexOf("{", start), end = i;
  for (; i < css.length; i++) { if (css[i] === "{") depth++; else if (css[i] === "}" && --depth === 0) { end = i; break; } }
  const out: Record<string, string> = {};
  for (const m of css.slice(css.indexOf("{", start) + 1, end).matchAll(/(--ai-[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim().replace(/\s*\/\*.*$/, "");
  return out;
}

describe("contrast.ts: parse màu", () => {
  it("hex 3/4/6/8 chữ số", () => {
    expect(parseColor("#fff")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor("#4aa3ff")).toEqual({ r: 74, g: 163, b: 255, a: 1 });
    expect(parseColor("#00000080")!.a).toBeCloseTo(0.502, 2);
    expect(parseColor("#f008")!.r).toBe(255);
  });
  it("rgb/rgba kiểu cũ và mới", () => {
    expect(parseColor("rgb(10, 20, 30)")).toEqual({ r: 10, g: 20, b: 30, a: 1 });
    expect(parseColor("rgba(0, 0, 0, 0.55)")).toEqual({ r: 0, g: 0, b: 0, a: 0.55 });
    expect(parseColor("rgb(10 20 30 / 50%)")).toEqual({ r: 10, g: 20, b: 30, a: 0.5 });
  });
  it("tên màu, transparent và giá trị sai", () => {
    expect(parseColor("White")).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor("transparent")!.a).toBe(0);
    for (const bad of ["", "#12", "#gggggg", "rgb(1,2)", "notacolor", "var(--x)"]) expect(parseColor(bad)).toBeNull();
  });
});

describe("contrast.ts: tỉ lệ WCAG", () => {
  it("đen/trắng = 21, cùng màu = 1", () => {
    expect(contrastRatio("#000", "#fff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777", "#777")).toBeCloseTo(1, 5);
  });
  it("giá trị tham chiếu đã biết: #767676 trên trắng ≈ 4.54", () => {
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(meetsAA("#767676", "#fff")).toBe(true);
    expect(meetsAA("#777777", "#fff")).toBe(false);
    expect(meetsAA("#777777", "#fff", { large: true })).toBe(true);
  });
  it("đối xứng theo vai trò sáng/tối", () => {
    expect(contrastRatio("#fff", "#123456")).toBeCloseTo(contrastRatio("#123456", "#fff"), 8);
  });
  it("chồng alpha lên nền", () => {
    const c = composite(parseColor("rgba(255,255,255,0.5)")!, parseColor("#000")!);
    expect(c.r).toBeCloseTo(127.5, 5);
    // chữ trắng 50% trên đen = xám 128 -> khoảng 5.3:1
    expect(contrastRatio("rgba(255,255,255,0.5)", "#000")).toBeGreaterThan(5);
    expect(contrastRatio("rgba(255,255,255,0.5)", "#000")).toBeLessThan(contrastRatio("#fff", "#000"));
  });
  it("màu sai -> NaN/false, không ném lỗi", () => {
    expect(contrastRatio("x", "#fff")).toBeNaN();
    expect(meetsAA("x", "#fff")).toBe(false);
  });
  it("luminance đơn điệu", () => { expect(luminance({ r: 0, g: 0, b: 0, a: 1 })).toBe(0); expect(luminance({ r: 255, g: 255, b: 255, a: 1 })).toBeCloseTo(1, 6); });
  it("suggestForeground cho kết quả đạt ngưỡng và gần màu gốc", () => {
    const s = suggestForeground("#777777", "#ffffff")!;
    expect(contrastRatio(s, "#ffffff")).toBeGreaterThanOrEqual(AA_NORMAL);
    expect(suggestForeground("#ffffff", "#000000")).toBe("#ffffff");
    const d = suggestForeground("#333333", "#000000", AA_LARGE)!;
    expect(contrastRatio(d, "#000000")).toBeGreaterThanOrEqual(AA_LARGE);
  });
});

const css = readFileSync(join(ROOT, "src/renderer/design/tokens.css"), "utf8");
const dark = readTokens(css, ":root");
const light = { ...dark, ...readTokens(css, '[data-scheme="light"]') };
const TEXT = ["--ai-fg", "--ai-fg-muted", "--ai-fg-faint", "--ai-accent", "--ai-success", "--ai-warning", "--ai-danger", "--ai-stale", "--ai-fg-soft", "--ai-accent-fg", "--ai-success-fg", "--ai-warning-fg", "--ai-danger-fg", "--ai-accent-2"];
const SURF = ["--ai-bg", "--ai-surface-1", "--ai-surface-2", "--ai-surface-3", "--ai-surface-hover"];

/** Cặp token HIỆN trượt AA (ghi trong NOTES/a11y.md mục YÊU CẦU CHO NGƯỜI TÍCH HỢP). Khi ui-design sửa token, xóa dòng tương ứng; test đỏ nếu danh sách lỗi thời. */
const KNOWN_FAIL: Record<"dark" | "light", string[]> = { dark: [], light: [] };

/** Cặp chữ-trên-nền khác (A7-04/05): nút chính, cho phép, từ chối và trạng thái rê. */
const FG_ON: Array<[string, string]> = [
  ["--ai-fg-on-accent", "--ai-accent"], ["--ai-fg-on-accent", "--ai-accent-hover"],
  ["--ai-fg-on-deny", "--ai-deny"], ["--ai-fg-on-deny", "--ai-deny-hover"],
  ["--ai-fg-on-deny", "--ai-allow"], ["--ai-fg-on-deny", "--ai-allow-hover"],
  // A7-01: bảng màu island chuyển sang token; chữ trên nền lõm/nền tint/nút nguy hiểm đặc.
  ["--ai-fg", "--ai-surface-sunken"], ["--ai-fg-soft", "--ai-surface-sunken"], ["--ai-fg-muted", "--ai-surface-sunken"],
  ["--ai-accent-fg", "--ai-info-surface"], ["--ai-fg", "--ai-info-surface"], ["--ai-danger-fg", "--ai-danger-surface"], ["--ai-fg", "--ai-danger-surface"],
  ["--ai-fg-on-deny", "--ai-danger-strong"],
];

function failures(tokens: Record<string, string>): string[] {
  const out: string[] = [];
  for (const t of TEXT) for (const s of t.startsWith("--ai-fg") ? SURF : SURF.slice(0, 4)) if (!meetsAA(tokens[t]!, tokens[s]!)) out.push(`${t} on ${s}`);
  for (const [fg, bg] of FG_ON) if (!meetsAA(tokens[fg]!, tokens[bg]!, { large: false })) out.push(`${fg} on ${bg}`);
  return out;
}

describe("token tokens.css đạt AA (Prompt 11.3)", () => {
  it("đọc được đủ token", () => {
    for (const k of [...TEXT, ...SURF, "--ai-fg-on-accent", "--ai-surface-sunken", "--ai-info-surface", "--ai-danger-surface", "--ai-danger-strong"]) { expect(dark[k], k).toBeTruthy(); expect(parseColor(light[k]!), `light ${k}`).not.toBeNull(); }
  });
  for (const scheme of ["dark", "light"] as const) {
    it(`scheme ${scheme === "dark" ? "island tối" : "sáng"}: các cặp trượt AA đúng bằng danh sách đã biết`, () => {
      const f = failures(scheme === "dark" ? dark : light);
      expect(f.sort()).toEqual([...KNOWN_FAIL[scheme]].sort());
    });
  }
  it("icon/tín hiệu trạng thái đạt 3:1 trên nền island", () => {
    for (const t of TEXT.slice(3)) for (const s of SURF.slice(0, 4)) expect(meetsAA(dark[t]!, dark[s]!, { large: true }), `${t} on ${s}`).toBe(true);
  });
  it("allow-hover chữ trắng dư tương phản AA (>= 5:1) cả hai scheme", () => {
    for (const t of [dark, light]) expect(contrastRatio(t["--ai-fg-on-deny"] ?? "#ffffff", t["--ai-allow-hover"]!)).toBeGreaterThanOrEqual(5);
  });
  it("viền ô nhập --ai-field-line đạt 3:1 trên nền và các surface (A7-06)", () => {
    for (const t of [dark, light]) for (const s of SURF.slice(0, 4)) expect(meetsAA(t["--ai-field-line"]!, t[s]!, { large: true }), s).toBe(true);
  });
  it("vòng focus đạt 3:1 trên nền (11.4)", () => {
    for (const s of SURF) { expect(meetsAA(dark["--ai-focus"]!, dark[s]!, { large: true }), `dark ${s}`).toBe(true); expect(meetsAA(light["--ai-focus"]!, light[s]!, { large: true }), `light ${s}`).toBe(true); }
  });
});
