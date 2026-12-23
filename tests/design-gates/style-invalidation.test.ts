import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../../src/renderer");
const cssFiles = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? cssFiles(join(d, e.name)) : e.name.endsWith(".css") ? [join(d, e.name)] : []));

describe("CSS không làm mỗi khung hình tính lại kiểu của cả cây", () => {
  // Hoạt ảnh ghi `style` ở mọi khung hình. Một bộ chọn [style…] trong :has() buộc trình duyệt tính lại toàn bộ nội dung island mỗi lần ghi
  // (đo được: ~1,8 ms thay vì ~0,17 ms mỗi lần). Muốn biết trạng thái thì dùng lớp hoặc data-*.
  it("không dùng bộ chọn thuộc tính style", () => {
    const bad = cssFiles(ROOT).flatMap((f) => {
      const css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return [...css.matchAll(/\[style[^\]]*\]/g)].map((m) => `${f.slice(ROOT.length + 1)}: ${m[0]}`);
    });
    expect(bad).toEqual([]);
  });

  // `.expanded:has(…)` neo ở gốc island: mỗi phần tử thêm vào (từng chữ của câu trả lời đang tuôn) bắt trình duyệt tính lại kiểu của cả cây.
  // Đo được với tin dài: 536 ms tính kiểu mỗi giây còn 82 ms khi bỏ (NOTES/perf-sau.md). Cần trạng thái của con thì ghi data-* lên .expanded.
  it("không neo :has() ở gốc island", () => {
    const bad = cssFiles(ROOT).flatMap((f) => {
      const css = readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return [...css.matchAll(/(?:^|[\s,{}>])(?:html|body|\.stage|\.expanded|\.island\.expanded)(?:[.[#][\w="'\-\]]+)*:has\([^{]*/g)].map((m) => `${f.slice(ROOT.length + 1)}: ${m[0].trim()}`);
    });
    expect(bad).toEqual([]);
  });
});
