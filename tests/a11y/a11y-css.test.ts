import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCss } from "./css-lib";

const file = join(__dirname, "..", "..", "src/renderer/styles/a11y.css");
const css = readFileSync(file, "utf8");
const rules = parseCss(css);
const code = css.replace(/\/\*[\s\S]*?\*\//g, "");
const splitTop = (v: string): string[] => { const o: string[] = []; let d = 0, c = ""; for (const ch of v) { if (ch === "(" || ch === "[") d++; else if (ch === ")" || ch === "]") d--; if (ch === "," && d === 0) { o.push(c.trim()); c = ""; } else c += ch; } o.push(c.trim()); return o; };

describe("a11y.css: an toàn, không đổi diện mạo thường", () => {
  it("quy tắc ngoài @media chỉ là :where() (đặc hiệu 0), lớp a11y-*, hoặc html[data-motion=reduced]", () => {
    const top = rules.filter((r) => !r.at);
    expect(top.length).toBeGreaterThan(3);
    for (const r of top) for (const sel of splitTop(r.selector)) {
      expect(/^:where\(/.test(sel) || /\.a11y-/.test(sel) || /^html\[data-motion="reduced"\]/.test(sel), `selector ngoài media: ${sel}`).toBe(true);
    }
  });
  it("quy tắc :where() không đổi nền/màu/cỡ chữ (chỉ outline, scroll-*)", () => {
    for (const r of rules.filter((x) => !x.at && x.selector.startsWith(":where("))) for (const d of r.decls)
      expect(["outline", "outline-offset", "border-radius", "scroll-padding-block", "scroll-margin-block"], `${r.selector} { ${d.prop} }`).toContain(d.prop);
  });
  it("có đủ ba khối: forced-colors, reduced-motion, focus-visible", () => {
    expect(css).toMatch(/@media \(forced-colors: active\)/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(css).toMatch(/:focus-visible/);
    expect(css).toMatch(/outline: 2px solid Highlight/);
    expect(css).toMatch(/scroll-padding/);
  });
  it("không viết cứng font-size và không animate thuộc tính chậm", () => {
    expect(css).not.toMatch(/font-size\s*:/);
    expect(css).not.toMatch(/transition\s*:[^;]*\b(width|height|box-shadow|top|left|margin)\b/);
  });
  it("mọi lớp mới có tiền tố a11y-", () => {
    const classes = new Set([...code.matchAll(/\.([a-z][\w-]*)\s*[{,:\s]/g)].map((m) => m[1]!));
    // lớp lõi được NHẮM tới trong forced-colors (đọc, không định nghĩa mới ở ngoài media)
    const core = new Set(["island", "expanded", "notice", "btn", "icon-btn", "dock-btn", "ai-btn", "ai-ibtn", "ai-chip", "ai-card", "ai-toggle", "ai-toggle-knob", "ai-sr", "tg", "is-on", "ai-chip"]);
    for (const c of classes) if (!c.startsWith("a11y-")) expect(core.has(c), `lớp lạ: ${c}`).toBe(true);
  });
});
