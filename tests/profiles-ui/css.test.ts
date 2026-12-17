import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
const css = readFileSync(join(ROOT, "styles", "profiles.css"), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx$/.test(n)) out.push(p); }
  return out;
}
const tsx = [...walk(join(ROOT, "profiles")), join(ROOT, "settings-tabs", "profiles.tsx")].map((f) => readFileSync(f, "utf8")).join("\n");

describe("styles/profiles.css", () => {
  it("mọi lớp .prf-… dùng trong TSX đều có quy tắc CSS", () => {
    const used = new Set<string>();
    for (const m of tsx.matchAll(/["'`]([^"'`\n]*\bprf-[^"'`\n]*)["'`]/g)) for (const c of m[1]!.split(/\s+/)) { const mm = /^(prf-[\w-]+)$/.exec(c); if (mm) used.add(mm[1]!); }
    expect(used.size).toBeGreaterThan(30);
    const missing = [...used].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    // id (prf-pop-h, prf-ov) không phải lớp
    expect(missing.filter((c) => !["prf-pop-h", "prf-ov"].includes(c))).toEqual([]);
  });
  it("tuân thủ quy tắc thiết kế: không chữ gradient, không kính mờ, không viền trái dày, không hoạt ảnh lặp vô hạn", () => {
    expect(css).not.toMatch(/background-clip:\s*text/);
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/border-left:\s*[3-9]px/);
    expect(css).not.toMatch(/animation:[^;]*infinite/);
    expect(css).not.toMatch(/transition:\s*all/);
  });
  it("có focus ring thấy được, tắt chuyển động khi giảm chuyển động, hỗ trợ tương phản cao, nút tối thiểu 28px", () => {
    expect(css).toMatch(/:focus-visible[^{]*\{[^}]*outline:\s*(2px|var\(--ai-focus-width\)) solid/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/\.prf-pop \.prf-b[^{]*\{[^}]*min-height:\s*28px/);
    expect(css).toMatch(/\.prf-icon-btn \{[^}]*width:\s*28px;\s*height:\s*28px/);
  });
  it("M7: không màu #hex/rgb() và không cỡ chữ px viết cứng (chỉ token --ai-*), vùng bấm 44 px bằng ::after", () => {
    const body = css.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(body).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(body).not.toMatch(/rgba?\(/);
    expect(body).not.toMatch(/font-size:\s*[\d.]+px/);
    expect(body).toMatch(/\.prf-icon-btn::after/);
    expect(body).toMatch(/\.prf-pop \.prf-b::after/);
  });
  it("chống tràn ở island hẹp: popover và chip co theo khung, chữ dài xuống dòng", () => {
    expect(css).toMatch(/\.prf-pop \{[^}]*max-width:\s*100%/);
    expect(css).toMatch(/\.prf-chip \{[^}]*max-width:\s*100%/);
    expect(css).toMatch(/overflow-wrap:\s*anywhere/);
  });
});
