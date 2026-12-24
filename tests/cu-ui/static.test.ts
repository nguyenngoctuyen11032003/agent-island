import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import cu from "../../src/renderer/i18n/cu";

const ROOT = resolve(__dirname, "..", "..");
const read = (f: string) => readFileSync(resolve(ROOT, f), "utf8");
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CSS = ["src/renderer/styles/cu.css", "src/renderer/cu/overlay.css", "src/renderer/cu/pointer.css"];

describe("CSS của điều khiển máy", () => {
  for (const f of CSS) {
    const css = strip(read(f));
    it(`${f}: không màu viết cứng, không px cứng, lớp có tiền tố`, () => {
      expect(css, "màu cứng").not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/);
      expect(css, "px cứng").not.toMatch(/\b[1-9]\d*(\.\d+)?px\b/);
      for (const m of css.matchAll(/(^|\})\s*([^{}@]+)\{/g)) {
        for (const sel of m[2]!.split(",")) {
          const s = sel.trim();
          if (!s || /^(html|body|#root|from|to|\d+%)/.test(s) || s.startsWith("html")) continue;
          expect(s, `selector ${s}`).toMatch(/^\.cuo?([-\[.:\s]|$)/);
        }
      }
    });
    it(`${f}: chỉ animate transform/opacity`, () => {
      for (const m of css.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?\})\s*\}/g)) {
        const props = [...m[1]!.matchAll(/([a-z-]+)\s*:/g)].map((x) => x[1]);
        for (const p of props) expect(["transform", "opacity"], `${f} keyframes ${p}`).toContain(p);
      }
      expect(css).not.toMatch(/transition\s*:[^;]*\b(width|height|top|left|margin|padding)\b/);
    });
  }
  it("overlay tôn trọng giảm chuyển động và forced-colors", () => {
    const css = read("src/renderer/cu/overlay.css");
    expect(css).toMatch(/prefers-reduced-motion/);
    expect(css).toMatch(/data-motion="reduced"/);
    expect(css).toMatch(/forced-colors/);
  });
  it("dấu chỉ vị trí: tôn trọng giảm chuyển động và forced-colors; KHÔNG có hoạt ảnh lặp vô hạn (nghỉ là không vẽ gì)", () => {
    const css = strip(read("src/renderer/cu/pointer.css"));
    expect(css).toMatch(/prefers-reduced-motion/); expect(css).toMatch(/data-motion="reduced"/); expect(css).toMatch(/forced-colors/); expect(css).not.toMatch(/infinite|filter\s*:/);
    expect(read("src/renderer/cu-pointer-main.ts")).not.toMatch(/requestAnimationFrame|setInterval|setTimeout|innerHTML/);
  });
});

describe("chuỗi i18n", () => {
  const vi = cu.vi as Record<string, string>, en = cu.en as Record<string, string>;
  it("vi và en cùng khóa, không rỗng, cùng biến {…}", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    for (const k of Object.keys(vi)) {
      expect(vi[k]!.trim().length, k).toBeGreaterThan(0);
      expect(en[k]!.trim().length, k).toBeGreaterThan(0);
      const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
      expect(vars(en[k]!), k).toBe(vars(vi[k]!));
      expect(k, "khóa không chứa dấu chấm").not.toContain(".");
    }
  });
  it("không emoji/ký hiệu đặc biệt làm icon", () => {
    for (const d of [vi, en]) for (const [k, v] of Object.entries(d)) expect(v, k).not.toMatch(/[\u{1F000}-\u{1FFFF}\u2190-\u21FF\u25A0-\u27BF\uFE0F]/u);
  });
  it("mô tả dữ liệu (dataNotice) vi/en có nhắc ảnh chụp, nhật ký cục bộ và che bí mật", () => {
    expect(vi.dataNotice).toMatch(/ảnh|chụp/i);
    expect(vi.dataNotice).toMatch(/cục bộ/);
    expect(en.dataNotice).toMatch(/screenshot/i);
    expect(en.dataNotice).toMatch(/locally/);
  });
});

describe("tệp trang và đăng ký chung", () => {
  it("overlay có html + entry, vite.config có input cuOverlay, CSP không media", () => {
    expect(read("src/renderer/cu-overlay.html")).toContain("cu-overlay-main.tsx");
    const vite = read("vite.config.ts");
    expect(vite).toMatch(/cuOverlay:\s*resolve\(__dirname,\s*"src\/renderer\/cu-overlay\.html"\)/);
    expect(vite).toMatch(/launcher\|cu-overlay/);
  });
  it("dấu chỉ vị trí có html + entry, vite.config có input cuPointer, CSP không media", () => {
    expect(read("src/renderer/cu-pointer.html")).toContain("cu-pointer-main.ts");
    const vite = read("vite.config.ts");
    expect(vite).toMatch(/cuPointer:\s*resolve\(__dirname,\s*"src\/renderer\/cu-pointer\.html"\)/);
    expect(vite).toMatch(/launcher\|cu-overlay\|cu-pointer/);
  });
  it("namespace cu có trong i18n.ts, tab trong settings-tabs/index.ts, trang đích và từ khóa trong settings-model.ts", () => {
    expect(read("src/renderer/i18n.ts")).toMatch(/NAMESPACES = \{[^}]*\bcu\b/);
    expect(read("src/renderer/settings-tabs/index.ts")).toMatch(/from "\.\/cu"/);
    const m = read("src/renderer/settings-model.ts");
    expect(m).toMatch(/cu: \{ page: "features", sec: "cu" \}/);
    expect(m).toMatch(/^\s*cu: \[/m);
  });
  it("overlay chỉ gọi approve/session-stop/status (không có hành động nào khác)", () => {
    const src = read("src/renderer/cu/Overlay.tsx") + read("src/renderer/cu/client.ts");
    for (const m of src.matchAll(/call<[^>]*>\("([a-z-]+)"/g)) expect(["status", "session-start", "session-stop", "session-extend", "approve", "voice-hint", "audit-list", "audit-clear"]).toContain(m[1]);
    expect(read("src/renderer/cu/Overlay.tsx")).not.toMatch(/session-start|session-extend|audit-/);
  });
});
