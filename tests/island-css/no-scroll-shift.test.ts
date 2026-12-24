// Nút và nội dung island không được bị đẩy lệch lên: hộp `overflow: hidden` vẫn CUỘN ĐƯỢC bằng mã (focus() / scrollIntoView), lệch rồi
// đứng nguyên đó. Các hộp khung bao quanh viên thuốc và khung bung vì thế phải là `overflow: clip`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(join(__dirname, "..", "..", "src/renderer", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const island = read("island.css");
const views = read("styles/island-views.css");
/** Mọi khai báo `overflow` của các quy tắc có đúng bộ chọn `selector` (đứng đầu dòng), theo thứ tự trong tệp. */
const overflows = (css: string, selector: string) =>
  css.split("\n").filter((l) => l.startsWith(`${selector} {`)).flatMap((l) => [...l.matchAll(/(?<![\w-])overflow(?:-x|-y)?:\s*([\w-]+)/g)].map((m) => m[1]));

describe("island không có hộp cuộn ẩn đẩy giao diện lệch", () => {
  it("cửa sổ, khung nền viên thuốc và khung bung dùng overflow: clip", () => {
    expect(overflows(island, "body, #root").at(-1)).toBe("clip");
    expect(overflows(views, ".iv-frame > div.iv-clip").at(-1)).toBe("clip");
    expect(overflows(island, ".content:has(.expanded)").at(-1)).toBe("clip");
    expect(overflows(island, ".expanded").at(-1)).toBe("clip");
    expect(overflows(island, ".scroll:has(> .assistant-mount:not(.is-off) > .ai)").at(-1)).toBe("clip");
    expect(overflows(island, ".media-card").at(-1)).toBe("clip");
  });
});
