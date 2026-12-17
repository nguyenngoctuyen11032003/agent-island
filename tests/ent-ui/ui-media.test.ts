// M7 ui-media: token thiết kế trong CSS vùng, nối lõi art-contrast vào thẻ nhạc, trạng thái/aria của thẻ nhạc, phím thanh tua.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { contrastRatio as coreContrast, ensureContrast as coreEnsure } from "../../src/core/art-contrast";
import { WCAG_AA_LARGE, WCAG_AA_NORMAL } from "../../src/core/ent-types";
import { artTheme, contrastRatio, ensureContrast, parseColor, toHex } from "../../src/renderer/ent/contrast";
import { seekKeyStep } from "../../src/renderer/ent/media-model";
import { LangContext } from "../../src/renderer/i18n";
import { MediaCard, MediaEmpty } from "../../src/renderer/MediaTab";
import { media, NOW } from "./fixtures";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const CSS_FILES = ["styles/ent.css", "styles/controls.css", "styles/peeks.css", "styles/media-extras.css", "styles/updates.css", "shelf.css"];
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
/** Mỗi khai báo `prop: value` (bỏ chú thích). */
const decls = (css: string) => [...strip(css).matchAll(/([a-z-]+)\s*:\s*([^;{}]+)(?=[;}])/gi)].map((m) => [m[1]!.toLowerCase(), m[2]!.trim()] as const);

describe("CSS vùng ui-media dùng token --ai-*", () => {
  it.each(CSS_FILES)("%s: không viết cứng #hex / rgb() / hsl()", (f) => {
    const css = strip(read(f));
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [], "hex").toEqual([]);
    expect(css.match(/\b(?:rgba?|hsla?)\(/g) ?? [], "rgb/hsl").toEqual([]);
  });
  it.each(CSS_FILES)("%s: khoảng cách, bo góc, cỡ chữ không viết cứng bằng px", (f) => {
    const bad = decls(read(f)).filter(([p, v]) => {
      if (!/^(gap|row-gap|column-gap|padding(-top|-right|-bottom|-left)?|margin(-top|-right|-bottom|-left)?|border(-[a-z]+)*-radius|font-size)$/.test(p)) return false;
      return /(?<![\w-])\d*\.?\d+px\b/.test(v.replace(/var\([^)]*\)/g, ""));
    });
    expect(bad).toEqual([]);
  });
  it.each(CSS_FILES)("%s: thời lượng chuyển đổi đi qua token (trừ nhịp đồng hồ 1 s và vòng lặp calm 1,2 s)", (f) => {
    const bad = decls(read(f)).filter(([p, v]) => /^(transition|animation)(-duration)?$/.test(p) && /(?<![\w.-])0?\.\d+s\b/.test(v));
    expect(bad).toEqual([]);
  });
  it.each(CSS_FILES)("%s: chỉ chuyển màu/transform/opacity, không chuyển width/height/left/top/margin/padding", (f) => {
    const bad = decls(read(f)).filter(([p, v]) => p === "transition" && /(^|[\s,])(width|height|left|top|right|bottom|margin|padding|all)\b/.test(v));
    expect(bad).toEqual([]);
  });
  it.each(CSS_FILES)("%s: có nhánh giảm chuyển động nếu có chuyển đổi/hoạt ảnh", (f) => {
    const css = strip(read(f));
    if (/transition\s*:|animation\s*:/.test(css)) expect(css).toMatch(/prefers-reduced-motion: reduce|data-motion="reduced"/);
  });
  it("vòng focus theo token và vùng tương phản cao có mặt ở CSS nhạc/điều khiển/kệ/cập nhật", () => {
    for (const f of ["styles/ent.css", "styles/controls.css", "shelf.css"]) expect(strip(read(f)), f).toMatch(/outline:\s*(?:var\(--ai-focus-width\)|calc\(var\(--ai-focus-width\) \* 1\.5\)) solid var\(--ai-focus\)/);
    for (const f of ["styles/ent.css", "styles/controls.css", "styles/media-extras.css", "styles/updates.css", "styles/peeks.css", "shelf.css"]) expect(strip(read(f)), f).toMatch(/@media \(forced-colors: active\)/);
  });
});

describe("thẻ nhạc: màu theo bìa qua lõi art-contrast", () => {
  it("renderer/ent/contrast dùng lõi core/art-contrast (một công thức)", () => {
    expect(read("ent/contrast.ts")).toMatch(/from "\.\.\/\.\.\/core\/art-contrast"/);
  });
  it("contrastRatio renderer = lõi với cùng hai màu", () => {
    for (const [a, b] of [["#ffffff", "#000000"], ["#123456", "#fedcba"], ["#4aa3ff", "#131318"]] as const) expect(contrastRatio(a, b)).toBeCloseTo(coreContrast(a, b), 10);
  });
  it("ensureContrast renderer cho kết quả lõi chấp nhận (quét sắc độ × độ sáng nền)", () => {
    for (let hue = 0; hue < 360; hue += 10) for (const l of [6, 14, 30, 60, 90]) {
      const bg = `hsl(${hue} 45% ${l}%)`;
      const out = ensureContrast(`hsl(${(hue + 120) % 360} 80% 55%)`, bg, WCAG_AA_NORMAL);
      expect(coreContrast(out, toHex(parseColor(bg)!)), `${hue}/${l}`).toBeGreaterThanOrEqual(WCAG_AA_NORMAL - 0.05);
    }
    expect(coreEnsure("#222222", "#131318")).toBe(ensureContrast("#222222", "#131318"));
  });
  it("bảng màu theo bìa (màu đúng kiểu useArtColor sinh ra) đạt AA cho mọi sắc độ, kiểm bằng lõi", () => {
    for (let hue = 0; hue < 360; hue += 5) for (const sat of [8, 30, 60, 90]) {
      const th = artTheme({ accent: `hsl(${hue} ${Math.max(55, sat)}% 68%)`, deep: `hsl(${hue} ${Math.round(Math.max(55, sat) * 0.7)}% 14%)` });
      expect(th.ok, `${hue}/${sat}`).toBe(true);
      expect(coreContrast(th.text, th.bg)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(coreContrast(th.sub, th.bg)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
      expect(coreContrast(th.bar, th.bg)).toBeGreaterThanOrEqual(WCAG_AA_LARGE);
      expect(coreContrast(th.onBar, th.bar)).toBeGreaterThanOrEqual(WCAG_AA_NORMAL);
    }
  });
  it("bìa xấu (chữ cùng màu nền, nền sáng): vẫn đạt", () => {
    for (const c of [{ accent: "#101010", deep: "#101010" }, { accent: "#fafafa", deep: "#fafafa" }, { accent: "hsl(60 100% 50%)", deep: "hsl(60 100% 90%)" }]) {
      const th = artTheme(c);
      expect(th.ok, JSON.stringify(c)).toBe(true);
    }
  });
});

describe("thẻ nhạc: aria, tooltip, thanh tiến độ, trạng thái", () => {
  const html = (m = media(), lang: "vi" | "en" = "vi") => renderToStaticMarkup(h(LangContext.Provider, { value: lang }, h(MediaCard, { m, now: NOW, ent: { tint: false, visualizer: false, offsets: {}, sources: [] } })));
  it("mọi nút điều khiển (.ctl) có aria-label VÀ title giống nhau (tooltip)", () => {
    const btns = html().match(/<button[^>]*class="ctl[^>]*>/g) ?? [];
    expect(btns.length).toBe(5);
    for (const b of btns) {
      const al = /aria-label="([^"]+)"/.exec(b)?.[1], ti = /title="([^"]+)"/.exec(b)?.[1];
      expect(al, b).toBeTruthy();
      expect(ti, b).toBe(al);
    }
  });
  it("thanh tiến độ tô bằng scaleX, không đặt width nội tuyến; có aria-valuetext", () => {
    const out = html();
    const slider = /<div[^>]*role="slider"[\s\S]*?<\/div>/.exec(out)![0];
    expect(slider).toMatch(/<i style="transform:scaleX\(/);
    expect(slider).not.toMatch(/<i style="[^"]*width/);
    expect(slider).toMatch(/aria-valuetext="[\d:]+ \/ [\d:]+"/);
  });
  it("thanh chỉ đọc (không có 'seek') cũng tô bằng scaleX", () => {
    const out = html(media({ caps: ["toggle"] }));
    expect(out).toMatch(/role="progressbar"[^>]*><i style="transform:scaleX\(/);
  });
  it("MediaEmpty: trạng thái trống có tiêu đề và gợi ý, role=status", () => {
    const out = renderToStaticMarkup(h(LangContext.Provider, { value: "vi" }, h(MediaEmpty)));
    expect(out).toContain('role="status"');
    expect(out).toContain("Không có gì đang phát");
    expect(out).toContain("Spotify");
    const en = renderToStaticMarkup(h(LangContext.Provider, { value: "en" }, h(MediaEmpty)));
    expect(en).toContain("Nothing is playing");
  });
  it("tên bài có tooltip đầy đủ khi bị cắt", () => {
    expect(html(media({ title: "Một tựa bài rất dài" }))).toContain('title="Một tựa bài rất dài"');
  });
});

describe("seekKeyStep (phím thanh tua)", () => {
  it("mũi tên ±5 s, Page ±30 s, Home/End, phím khác (kể cả Space) → null", () => {
    expect(seekKeyStep("ArrowRight")).toBe(5);
    expect(seekKeyStep("ArrowUp")).toBe(5);
    expect(seekKeyStep("ArrowLeft")).toBe(-5);
    expect(seekKeyStep("ArrowDown")).toBe(-5);
    expect(seekKeyStep("PageUp")).toBe(30);
    expect(seekKeyStep("PageDown")).toBe(-30);
    expect(seekKeyStep("Home")).toBe("start");
    expect(seekKeyStep("End")).toBe("end");
    expect(seekKeyStep(" ")).toBeNull();
    expect(seekKeyStep("a")).toBeNull();
  });
});
