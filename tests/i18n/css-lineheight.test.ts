/**
 * Dấu tiếng Việt không bị cắt (Prompt 16.4): chữ có dấu chồng (ệ, ẫ, Ữ…) cần chiều cao dòng ≥ 1.2.
 * Quét tĩnh mọi CSS của giao diện: `line-height` là số < 1.2 chỉ được ở bộ chọn chỉ chứa số/ký hiệu/biểu tượng (danh sách dưới đây).
 * Kiểm động (đo thật trên trang Việt/Anh) do `npm run layout:pages` và bước đo của Gói 12 phụ trách.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
function* walk(dir: string): Generator<string> {
  for (const n of readdirSync(dir)) { const p = join(dir, n); if (statSync(p).isDirectory()) yield* walk(p); else if (p.endsWith(".css")) yield p; }
}

/** Bộ chọn (tệp + đoạn đầu) chỉ chứa chữ số, phím ASCII hoặc biểu tượng: line-height 1 an toàn. */
const DIGIT_OR_ICON_ONLY: ReadonlyArray<RegExp> = [/\.icon-btn\b/, /\.focus-hero \.big-time\b/, /\.btn kbd\b/, /\.cal-s-offsets li button\b/, /\.inb-badge\b/];

describe("line-height của giao diện", () => {
  const rules: Array<{ file: string; selector: string; value: number }> = [];
  for (const f of walk(join(ROOT, "src", "renderer"))) {
    const css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const lh = /(?:^|;)\s*line-height\s*:\s*([0-9.]+)\s*(?:;|$)/.exec(m[2]!);
      if (lh) rules.push({ file: relative(ROOT, f).split("\\").join("/"), selector: m[1]!.trim().replace(/\s+/g, " "), value: Number(lh[1]) });
    }
  }
  it("có quét được luật (phát hiện sớm nếu regex hỏng)", () => expect(rules.length).toBeGreaterThan(20));
  it("mọi line-height dạng số < 1.2 đều thuộc bộ chọn chỉ-số/biểu-tượng", () => {
    const bad = rules.filter((r) => r.value < 1.2 && !DIGIT_OR_ICON_ONLY.some((re) => re.test(r.selector)));
    expect(bad.map((r) => `${r.file}: ${r.selector} { line-height: ${r.value} }`)).toEqual([]);
  });
  it("token chiều cao dòng của hệ thiết kế ≥ 1.2", () => {
    const tokens = readFileSync(join(ROOT, "src", "renderer", "design", "tokens.css"), "utf8");
    for (const m of tokens.matchAll(/--ai-lh-[a-z]+:\s*([0-9.]+)/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(1.2);
  });
});
