// Kiểm tĩnh chung cho CSS của vùng ui-agents sau khi chuyển sang token --ai-* (M7, Prompt 11.3/11.4/11.6).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "src", "renderer");
const FILES = ["styles/agentx.css", "styles/perm.css", "styles/permq.css", "adapters/adapters.css", "remote/remote.css"];
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe.each(FILES)("%s", (f) => {
  const css = strip(readFileSync(join(ROOT, f), "utf8"));
  it("không còn màu / cỡ chữ / khoảng cách viết cứng: chỉ token --ai-*", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    expect(css).not.toMatch(/font-size:\s*[\d.]+(px|rem|em)/); // cỡ chữ luôn qua calc(var(--ai-fs-*) * var(--ai-text-scale))
    expect(css).not.toMatch(/(?:padding|margin|gap)[^;{}]*:\s*[^;{}]*\b[2-9]\d?px/); // khoảng cách từ 2 px trở lên đi qua --ai-sp-*
  });
  it("chỉ animate transform/opacity/màu nền ngắn: không transition width/height/box-shadow/top/left/margin, không hoạt ảnh lặp", () => {
    for (const m of css.matchAll(/transition:\s*([^;}]*)/g)) expect(m[1], m[0]).not.toMatch(/\b(width|height|box-shadow|top|left|right|bottom|margin|padding|all)\b/);
    expect(css).not.toMatch(/animation:[^;]*infinite|@keyframes/);
  });
  it("có nhánh giảm chuyển động (hệ thống và cài đặt riêng) và tương phản cao (forced-colors)", () => {
    // Không có chuyển động/animation thì không cần nhánh giảm chuyển động; có thì bắt buộc cả hai nhánh.
    if (/transition|animation/.test(css)) {
      expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
      expect(css).toMatch(/html\[data-motion="reduced"\]/);
    }
    expect(css).toMatch(/@media \(forced-colors: active\)/);
  });
  it("chữ tiếng Việt có dấu không bị cắt: line-height ≥ 1.2, không chiều cao cố định cho khối chữ", () => {
    for (const m of css.matchAll(/line-height:\s*([\d.]+)\s*[;}]/g)) expect(+m[1]!, m[0]).toBeGreaterThanOrEqual(1.2);
    for (const m of css.matchAll(/line-height:\s*var\(--ai-lh-(\w+)\)/g)) expect(["tight", "body"]).toContain(m[1]);
    expect(css).not.toMatch(/[^-]height:\s*(?!1px)\d+px[^;}]*;[^}]*overflow:\s*hidden/);
  });
});
