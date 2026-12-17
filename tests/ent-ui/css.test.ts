import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
const css = readFileSync(join(ROOT, "styles", "ent.css"), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx$/.test(n)) out.push(p); }
  return out;
}
const tsx = [...walk(join(ROOT, "ent")), join(ROOT, "MediaTab.tsx"), join(ROOT, "settings-tabs", "ent.tsx")].map((f) => readFileSync(f, "utf8")).join("\n");
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("styles/ent.css", () => {
  it("mọi lớp ent-… dùng trong TSX đều có quy tắc CSS (lớp dựng theo mẫu được liệt kê)", () => {
    const used = new Set<string>();
    for (const m of tsx.matchAll(/["'`]([^"'`\n]*\bent-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(ent-[\w-]+)$/.exec(c); if (mm) used.add(mm[1]!); }
    for (const g of [0, 1, 2, 3]) used.add(`ent-g${g}`); // `ent-g${g.grade}`
    expect(used.size).toBeGreaterThan(60);
    const missing = [...used].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    // id (ent-st-subj, ent-st-dl, ent-st-cards) và lớp chỉ làm móc không phải lớp CSS
    expect(missing.filter((c) => !/^ent-st-/.test(c))).toEqual([]);
  });
  it("selector cấp đầu luôn bắt đầu bằng lớp ent- (không đụng lớp lõi)", () => {
    const tops = [...stripCss(css).matchAll(/(?:^|[,}])\s*([.#]?[a-zA-Z][\w-]*)/gm)].map((m) => m[1]!).filter((x) => x.startsWith("."));
    expect(tops.length).toBeGreaterThan(80);
    expect(tops.filter((c) => !c.startsWith(".ent-"))).toEqual([]);
    expect(css).not.toMatch(/(^|[,}])\s*\.(island|rm|stage)\b/m);
  });
  it("tuân thủ quy tắc thiết kế: không chữ gradient, không kính mờ, không viền trái dày, không hoạt ảnh lặp vô hạn, không transition: all", () => {
    expect(css).not.toMatch(/background-clip:\s*text/);
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/border-left:\s*[3-9]px/);
    expect(css).not.toMatch(/animation:[^;]*infinite/);
    expect(css).not.toMatch(/@keyframes/);
    expect(css).not.toMatch(/transition:\s*all/);
  });
  it("có focus ring thấy được, giảm chuyển động, tương phản cao, nút tối thiểu 28px", () => {
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*var\(--ai-focus-width\) solid var\(--ai-focus\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/\.ent-b \{[^}]*min-height:\s*28px/);
    expect(css).toMatch(/\.ent-b-sq \{[^}]*width:\s*28px;\s*height:\s*28px/);
  });
  it("chế độ máy cầm tay: nút ≥ 44px và vòng focus dày hiện cả khi focus bằng tay cầm", () => {
    expect(css).toMatch(/html\.ent-handheld button[^{]*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/html\.ent-handheld \.ent-b-sq[^{]*\{[^}]*width:\s*44px;\s*height:\s*44px/);
    expect(css).toMatch(/html\.ent-handheld :focus \{[^}]*outline:\s*calc\(var\(--ai-focus-width\) \* 1\.5\) solid/);
  });
  it("chống tràn ở island hẹp: chữ dài xuống dòng, khối co theo khung", () => {
    expect(css).toMatch(/overflow-wrap:\s*anywhere/);
    expect(css).toMatch(/\.ent-am \{[^}]*max-width:\s*100%/);
    expect(css).toMatch(/\.ent-chip \{[^}]*max-width:\s*100%/);
  });
  it("thanh bất định không có hoạt ảnh (sọc tĩnh)", () => { expect(css).toMatch(/\.ent-bar\.ind i \{[^}]*repeating-linear-gradient/); });
});
