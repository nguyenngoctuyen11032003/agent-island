import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio, meetsAA, parseColor } from "../../src/core/contrast";

/** Giao diện SÁNG kiểu ChatGPT (gói UX-A ux-set-visual): màu trung tính, tương phản chữ ≥ 4,5:1, thành phần UI ≥ 3:1, khung tìm kiếm khớp thẻ Group. */
const ROOT = join(__dirname, "..", "..");
/** Khai báo `--ai-*` trong khối `selector { … }` (bản gọn của readTokens ở contrast.test.ts; không import để khỏi chạy lại các test đó). */
function readTokens(css: string, selector: string): Record<string, string> {
  const open = css.indexOf("{", css.indexOf(selector + " {"));
  let depth = 0, end = open;
  for (let i = open; i < css.length; i++) { if (css[i] === "{") depth++; else if (css[i] === "}" && --depth === 0) { end = i; break; } }
  const out: Record<string, string> = {};
  for (const m of css.slice(open + 1, end).matchAll(/(--ai-[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim();
  return out;
}
const tokensCss = readFileSync(join(ROOT, "src/renderer/design/tokens.css"), "utf8");
const settingsCss = readFileSync(join(ROOT, "src/renderer/settings.css"), "utf8");
const dark = readTokens(tokensCss, ":root");
const L = { ...dark, ...readTokens(tokensCss, '[data-scheme="light"]') };
const SURF = ["--ai-bg", "--ai-surface-1", "--ai-surface-2", "--ai-surface-3", "--ai-surface-hover"];
const rgb = (k: string) => { const c = parseColor(L[k]!); expect(c, k).not.toBeNull(); return c!; };
/** Chênh lệch lớn nhất giữa ba kênh: 0 = xám thuần. */
const tint = (k: string) => { const c = rgb(k); return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b); };

describe("scheme sáng: bảng màu trung tính", () => {
  it("nền trắng thuần, thẻ trắng, thanh bên/khối phụ xám rất nhạt", () => {
    expect(L["--ai-bg"]).toBe("#ffffff");
    expect(L["--ai-surface-1"]).toBe("#ffffff");
    const s2 = rgb("--ai-surface-2");
    expect(s2.r).toBeGreaterThanOrEqual(0xf4); // đủ nhạt (≈ #f9f9f9)
    expect(s2.r).toBeLessThan(0xff); // vẫn phân biệt được với nền trắng
  });
  it("bề mặt, viền và chữ ngả xám trung tính (không ngả xanh/tím)", () => {
    for (const k of [...SURF, "--ai-line", "--ai-line-strong", "--ai-field-line", "--ai-fg", "--ai-fg-muted", "--ai-fg-faint", "--ai-fg-soft", "--ai-surface-sunken"]) expect(tint(k), k).toBeLessThanOrEqual(2);
  });
  it("thang bề mặt tối dần: bg ≥ surface-2 ≥ surface-3 ≥ hover (độ sáng giảm)", () => {
    const lum = SURF.map((k) => contrastRatio(L[k]!, "#000000"));
    for (let i = 1; i < lum.length; i++) expect(lum[i]!, SURF[i]).toBeLessThanOrEqual(lum[i - 1]!);
  });
});

describe("scheme sáng: tương phản", () => {
  it("chữ chính/phụ/mờ ≥ 4,5:1 trên MỌI bề mặt kể cả hàng đang rê (surface-hover)", () => {
    for (const t of ["--ai-fg", "--ai-fg-soft", "--ai-fg-muted", "--ai-fg-faint"]) for (const s of SURF) expect(contrastRatio(L[t]!, L[s]!), `${t} on ${s}`).toBeGreaterThanOrEqual(4.5);
  });
  it("chữ nhấn/ngữ nghĩa ≥ 4,5:1 trên bg và surface-1..3", () => {
    for (const t of ["--ai-accent", "--ai-success", "--ai-warning", "--ai-danger", "--ai-stale", "--ai-accent-fg", "--ai-success-fg", "--ai-warning-fg", "--ai-danger-fg"]) for (const s of SURF.slice(0, 4)) expect(contrastRatio(L[t]!, L[s]!), `${t} on ${s}`).toBeGreaterThanOrEqual(4.5);
  });
  it("chữ trên nút chính (nền = --ai-fg, chữ = --ai-bg) và trên accent", () => {
    expect(contrastRatio(L["--ai-bg"]!, L["--ai-fg"]!)).toBeGreaterThanOrEqual(7);
    expect(meetsAA(L["--ai-fg-on-accent"]!, L["--ai-accent"]!)).toBe(true);
  });
  it("thành phần UI ≥ 3:1: viền ô nhập, rãnh/núm công tắc, công tắc bật, vòng focus", () => {
    for (const s of SURF.slice(0, 4)) expect(contrastRatio(L["--ai-field-line"]!, L[s]!), `viền ô nhập trên ${s}`).toBeGreaterThanOrEqual(3);
    // công tắc tắt: viền (field-line) quanh rãnh surface-3, núm fg-muted trên rãnh; nằm trên thẻ trắng.
    expect(contrastRatio(L["--ai-field-line"]!, L["--ai-surface-1"]!)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(L["--ai-fg-muted"]!, L["--ai-surface-3"]!)).toBeGreaterThanOrEqual(3);
    // công tắc bật: rãnh success trên thẻ trắng, núm trắng trên rãnh.
    expect(contrastRatio(L["--ai-success"]!, L["--ai-surface-1"]!)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio("#ffffff", L["--ai-success"]!)).toBeGreaterThanOrEqual(3);
    for (const s of SURF) expect(contrastRatio(L["--ai-focus"]!, L[s]!), `focus trên ${s}`).toBeGreaterThanOrEqual(3);
  });
});

/** Lấy thân khối CSS của bộ chọn đứng riêng (một dòng `.x { … }` hoặc nhiều dòng). */
const bodyOf = (css: string, selector: string): string => {
  const m = css.match(new RegExp("(?:^|\\n)" + selector.replace(/[.[\]()*+?^$|\\]/g, "\\$&") + "\\s*\\{([^}]*)\\}"));
  if (!m) throw new Error("không thấy " + selector);
  return m[1]!;
};
const decl = (body: string, prop: string) => body.match(new RegExp("(?:^|;|\\s)" + prop + "\\s*:\\s*([^;]+);"))?.[1]?.trim();

describe("Cài đặt: khung tìm kiếm khớp thẻ Group", () => {
  const card = bodyOf(settingsCss, ".card-box");
  const box = bodyOf(settingsCss, ".sx-box");
  it("cùng bo góc, viền và nền với .card-box", () => {
    for (const p of ["border-radius", "border", "background"]) expect(decl(box, p), p).toBe(decl(card, p));
  });
  it("rộng đúng cột nội dung (100%) và đệm ngang bằng đệm hàng (icon thẳng cột với chữ của hàng)", () => {
    expect(decl(box, "width")).toBe("100%");
    expect(decl(box, "padding")).toBe("0 var(--ai-sp-4)");
    expect(decl(bodyOf(settingsCss, ".srow"), "padding")).toMatch(/var\(--ai-sp-4\)$/);
  });
  it("đầu trang dính: nền đặc ở scheme sáng, có đường kẻ mảnh gắn theo cuộn", () => {
    expect(settingsCss).toMatch(/\[data-scheme="light"\] body\.glass \.pane-top, \[data-scheme="light"\] \.pane-top \{ background: var\(--ai-bg\);/);
    expect(settingsCss).toMatch(/\.pane-top::after \{[^}]*animation-timeline: scroll\(nearest block\)/);
  });
});

describe("Cài đặt: khối scheme sáng không dùng màu cứng, không còn kính ám màu", () => {
  const start = settingsCss.indexOf("Giao diện SÁNG (kiểu ChatGPT)");
  const end = settingsCss.indexOf("@media (prefers-reduced-motion: reduce)");
  const block = settingsCss.slice(start, end);
  it("tìm thấy khối sáng", () => { expect(start).toBeGreaterThan(0); expect(end).toBeGreaterThan(start); });
  it("không #hex / rgb() / hsl()", () => { expect(block.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i); });
  it("nền kính của cửa sổ Cài đặt trở thành đặc ở scheme sáng", () => { expect(block).toMatch(/\[data-scheme="light"\] body\.glass \{ background: var\(--ai-bg\); \}/); });
});
