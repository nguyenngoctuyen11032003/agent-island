// M7 (ui-inbox): CSS của vùng chỉ dùng token --ai-*: không #hex, rgb(), cỡ chữ px, thời lượng viết cứng; không animate thuộc tính nặng; có nhánh giảm chuyển động và forced-colors.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "src", "renderer", "styles");
const FILES = ["inbox", "inbox-otp", "calendar", "calendar-m3", "today", "profiles"];
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe.each(FILES)("styles/%s.css", (name) => {
  const raw = readFileSync(join(ROOT, `${name}.css`), "utf8");
  const css = strip(raw);
  it("không màu #hex / rgb() / hsl() viết cứng", () => {
    expect(css.match(/#[0-9a-fA-F]{3,8}\b(?![\w-])/g)?.filter((x) => !/^#(cal-s-whErr)$/.test(x)) ?? []).toEqual([]);
    expect(css).not.toMatch(/\b(?:rgba?|hsla?)\(/);
  });
  it("cỡ chữ đi qua token (không font-size bằng px), thời lượng đi qua token", () => {
    expect(css).not.toMatch(/font-size:\s*[\d.]+px/);
    expect(css).not.toMatch(/(?:transition|animation)[^;{}]*\b[\d.]+m?s\b/);
  });
  it("không transition: all, không animate box-shadow/width/height/top/left, không hoạt ảnh lặp vô hạn", () => {
    expect(css).not.toMatch(/transition:\s*all/);
    expect(css).not.toMatch(/transition:[^;]*\b(?:box-shadow|width|height|top|left|margin|padding)\b/);
    expect(css).not.toMatch(/animation:[^;]*infinite/);
  });
  it("có nhánh giảm chuyển động và tương phản cao", () => {
    expect(raw).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
    expect(raw).toMatch(/@media \(forced-colors: active\)/);
  });
});
