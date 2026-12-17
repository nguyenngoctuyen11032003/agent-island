// Token JS (tokens.ts) phải khớp token CSS (tokens.css); mọi var(--ai-*) dùng trong CSS đều có định nghĩa; không giá trị màu viết cứng ngoài tokens.css.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CROSSFADE, DISABLED_OPACITY, DUR, EASE, FOCUS_WIDTH, HIT_MIN, HIT_SM, PRESS_SCALE, SPACING, SPRING, TYPE_SCALE } from "../../src/renderer/design/tokens";

const DIR = join(__dirname, "..", "..", "src", "renderer", "design");
const read = (f: string) => readFileSync(join(DIR, f), "utf8");
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

const tokensCss = stripCss(read("tokens.css"));
/** Nội dung khối `selector { ... }` đầu tiên (không lồng). */
function block(css: string, selector: string): string {
  const i = css.indexOf(`${selector} {`);
  if (i < 0) throw new Error(`không thấy khối ${selector}`);
  return css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
}
const decls = (body: string) => new Map([...body.matchAll(/(--ai-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()] as const));
const root = decls(block(tokensCss, ":root"));
const px = (name: string) => Number.parseFloat(root.get(name) ?? "NaN");
const ms = (name: string) => Number.parseFloat(root.get(name) ?? "NaN");

describe("tokens.ts khớp tokens.css", () => {
  it("thời lượng", () => {
    expect(DUR).toEqual({ instant: ms("--ai-dur-instant"), fast: ms("--ai-dur-fast"), base: ms("--ai-dur-base"), slow: ms("--ai-dur-slow") });
  });
  it("easing cubic-bezier", () => {
    for (const [k, v] of Object.entries(EASE)) {
      const css = root.get(`--ai-ease-${k === "inOut" ? "inout" : k}`);
      expect(css, k).toBe(`cubic-bezier(${v.join(", ")})`);
    }
  });
  it("lưới khoảng cách là các --ai-sp-*", () => {
    const sp = [...root].filter(([k]) => /^--ai-sp-\d+$/.test(k)).map(([, v]) => Number.parseFloat(v)).sort((a, b) => a - b);
    expect([0, ...sp]).toEqual([...SPACING]);
    expect(sp.every((n) => n % 4 === 0)).toBe(true);
  });
  it("thang chữ, vùng bấm, focus, nhấn, vô hiệu", () => {
    expect({ caption: px("--ai-fs-caption"), body: px("--ai-fs-body"), title: px("--ai-fs-title"), headline: px("--ai-fs-headline"), display: px("--ai-fs-display") }).toEqual({ ...TYPE_SCALE });
    expect(px("--ai-hit")).toBe(HIT_MIN);
    expect(px("--ai-hit-sm")).toBe(HIT_SM);
    expect(px("--ai-focus-width")).toBe(FOCUS_WIDTH);
    expect(Number(root.get("--ai-press-scale"))).toBe(PRESS_SCALE);
    expect(Number(root.get("--ai-disabled-opacity"))).toBe(DISABLED_OPACITY);
  });
  it("cross-fade và lò xo hợp lệ", () => {
    expect(CROSSFADE.duration * 1000).toBe(DUR.fast);
    expect(CROSSFADE.shiftPx).toBe(4);
    for (const s of Object.values(SPRING)) { expect(s.type).toBe("spring"); expect(s.stiffness).toBeGreaterThan(0); expect(s.damping).toBeGreaterThan(0); }
  });
  it("vùng bấm tối thiểu 44 px và nút nhỏ ≥ 32 px", () => {
    expect(HIT_MIN).toBeGreaterThanOrEqual(44);
    expect(HIT_SM).toBeGreaterThanOrEqual(32);
  });
});

describe("var(--ai-*) trong CSS đều có định nghĩa", () => {
  const defined = new Set(root.keys());
  // Biến do component đặt qua style nội tuyến (có giá trị dự phòng trong var()).
  const runtime = new Set(["--ai-slider-pct", "--ai-skel-w"]);
  for (const f of ["components.css", "tokens.css"]) {
    it(f, () => {
      const css = stripCss(read(f));
      const used = new Set([...css.matchAll(/var\(\s*(--ai-[\w-]+)/g)].map((m) => m[1]!));
      expect(used.size).toBeGreaterThan(5);
      expect([...used].filter((n) => !defined.has(n) && !runtime.has(n))).toEqual([]);
    });
  }
  it("chủ đề sáng và tương phản cao chỉ ghi đè token đã có", () => {
    const light = decls(block(tokensCss, '[data-scheme="light"]'));
    expect(light.size).toBeGreaterThan(10);
    expect([...light.keys()].filter((n) => !defined.has(n))).toEqual([]);
    const fc = tokensCss.slice(tokensCss.indexOf("@media (forced-colors: active)"));
    const fcNames = [...fc.matchAll(/(--ai-[\w-]+)\s*:/g)].map((m) => m[1]!);
    expect(fcNames.filter((n) => !defined.has(n))).toEqual([]);
  });
  it("mọi token tối có token sáng tương ứng cho màu (trừ cố ý dùng chung)", () => {
    const light = decls(block(tokensCss, '[data-scheme="light"]'));
    const shared = new Set(["--ai-knob", "--ai-fg-on-deny", "--ai-overlay"]);
    const colors = [...root].filter(([k, v]) => /^--ai-(bg|surface|line|fg|accent|info|success|warning|danger|stale|allow|deny|focus)/.test(k) && /^(#|rgba?\()/.test(v));
    const missing = colors.map(([k]) => k).filter((k) => !light.has(k) && !shared.has(k));
    // Ngoại lệ có chủ ý: --ai-fg-on-deny/--ai-knob dùng chung; phần còn lại phải có bản sáng.
    expect(missing).toEqual([]);
  });
});

describe("không giá trị màu viết cứng ngoài tokens.css", () => {
  it("components.css không có #hex / rgb() / hsl()", () => {
    const css = stripCss(read("components.css"));
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    expect(css.match(/\b(?:rgba?|hsla?)\(/g) ?? []).toEqual([]);
  });
  it("components.css chỉ chuyển tiếp transform/opacity (không width/height/box-shadow/filter/màu)", () => {
    const css = stripCss(read("components.css"));
    const props = [...css.matchAll(/transition\s*:\s*([^;]+);/g)].flatMap((m) => m[1]!.split(/,(?![^(]*\))/).map((p) => p.trim().split(/\s+/)[0]!));
    expect(props.length).toBeGreaterThan(0);
    for (const p of props) expect(["transform", "opacity", "none"], p).toContain(p);
  });
  it("vòng focus 2 px và hỗ trợ forced-colors + giảm chuyển động", () => {
    const css = stripCss(read("components.css"));
    expect(css).toContain("outline: var(--ai-focus-width) solid var(--ai-focus)");
    expect(css).toContain("@media (forced-color" + "s: active)");
    expect(css).toContain("prefers-reduced-motion");
    expect(css).toContain('html[data-motion="reduced"]');
  });
});
