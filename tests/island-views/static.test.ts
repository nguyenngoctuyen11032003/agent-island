// Quét tĩnh mã nguồn của vùng island-views theo luật chung M7 (CSS token, chỉ transform/opacity, nút có aria-label, tiền tố lớp).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const stripCss = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
function walk(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...walk(rel, ext));
    else if (ext.test(name)) out.push(rel);
  }
  return out;
}
const css = stripCss(read("src/renderer/styles/island-views.css"));
const sources = walk("src/renderer/island", /\.tsx?$/);

describe("island-views.css", () => {
  it("không viết cứng màu (#hex, rgb(), hsl()) — chỉ token --ai-* và từ khóa hệ thống", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/);
  });
  it("khoảng cách/kích thước dùng token; px cứng chỉ cho đường kẻ 1px", () => {
    const bad = [...css.matchAll(/(-?\d*\.?\d+)px/g)].filter((m) => m[1] !== "1" && m[1] !== "-1");
    expect(bad.map((m) => m[0])).toEqual([]);
  });
  it("mọi lớp cấp đầu có tiền tố iv- (không trùng lớp lõi/lớp khác)", () => {
    const tops = new Set([...css.matchAll(/(?:^|[,}\s>+~])\.([a-zA-Z][\w-]*)/gm)].map((m) => m[1]!));
    expect(tops.size).toBeGreaterThan(10);
    expect([...tops].filter((c) => !c.startsWith("iv-") && !c.startsWith("is-") && c !== "ai-num")).toEqual([]);
  });
  it("không có lớp iv- nào trùng với CSS lõi", () => {
    const core = walk("src/renderer", /\.css$/).filter((f) => !f.includes("island-views.css")).map((f) => stripCss(read(f)));
    const tops = new Set([...css.matchAll(/\.(iv-[\w-]+)/g)].map((m) => m[1]!));
    // A1-01: island.css (cầu nối nối IslandFrame vào App) chủ ý nhắc iv-frame (căn lề) và iv-bg (tắt nền đặc vì .island tự vẽ nền).
    const bridge = new Set(["iv-frame", "iv-bg"]);
    expect([...tops].filter((c) => !bridge.has(c) && core.some((s) => new RegExp(`\\.${c}(?![\\w-])`).test(s)))).toEqual([]);
  });
  it("chỉ transition opacity/visibility/transform; không animate width/height/box-shadow/filter/blur", () => {
    for (const m of css.matchAll(/transition\s*:([^;]+);/g)) {
      // Tách theo dấu phẩy ở mức ngoài cùng (var(--a, b) có dấu phẩy bên trong ngoặc).
      const parts: string[] = [];
      let depth = 0, cur = "";
      for (const ch of m[1]!) {
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        if (ch === "," && depth === 0) { parts.push(cur); cur = ""; } else cur += ch;
      }
      parts.push(cur);
      const props = parts.map((p) => p.trim().split(/\s+/)[0]!);
      for (const p of props) expect(["opacity", "visibility", "transform"]).toContain(p);
    }
    expect(css).not.toMatch(/@keyframes/);
    expect(css).not.toMatch(/\banimation\s*:/);
    expect(css).not.toMatch(/backdrop-filter|filter\s*:/);
  });
  it("giữ quy tắc giảm chuyển động và tương phản cao", () => {
    expect(css).toContain('data-motion="reduced"');
    expect(css).toContain("forced-colors");
  });
});

describe("mã nguồn src/renderer/island", () => {
  it("có đủ thành phần", () => {
    const names = sources.map((s) => s.split("/").pop());
    for (const n of ["IslandFrame.tsx", "ViewSwitch.tsx", "BubblePair.tsx", "SecondaryChip.tsx", "index.ts"]) expect(names).toContain(n);
  });
  it("mọi <button>/motion.button có aria-label", () => {
    for (const f of sources.filter((s) => s.endsWith(".tsx"))) {
      const src = read(f);
      for (const m of src.matchAll(/<(?:motion\.)?button\b[\s\S]*?>/g)) expect(m[0], `${f}: ${m[0].slice(0, 60)}`).toContain("aria-label");
    }
  });
  it("không animate width/height/box-shadow/filter lớn bằng JS", () => {
    for (const f of sources) {
      const src = read(f);
      expect(src, f).not.toMatch(/animate=\{\{[^}]*\b(width|height|boxShadow)\b/);
      expect(src, f).not.toMatch(/(initial|exit)=\{\{[^}]*\b(width|height|boxShadow)\b/);
      expect(src, f).not.toMatch(/backdrop-?[fF]ilter/);
      expect(src, f).not.toMatch(/animate\([^)]*["'](width|height)["']/);
    }
  });
  it("IslandFrame đặt lại tiến độ FLIP bằng jump() (set() để lại vận tốc âm làm lò xo văng ngược — lỗi đã gặp khi chạy thật)", () => {
    const src = read("src/renderer/island/IslandFrame.tsx");
    expect(src).not.toMatch(/progress\.set\(/);
    expect(src).toMatch(/progress\.jump\(0\)/);
  });
  it("không viết cứng màu hay emoji trong mã nguồn", () => {
    for (const f of sources) {
      const src = read(f);
      expect(src, f).not.toMatch(/#[0-9a-fA-F]{6}\b/);
      expect(src, f).not.toMatch(/[\u{1F300}-\u{1FAFF}☀-➿]/u);
    }
  });
});
