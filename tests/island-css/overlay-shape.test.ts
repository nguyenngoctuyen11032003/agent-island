// Lớp phủ trong island: thông báo ngắn là chip nổi (không giả làm khung thứ hai của ô tìm bên dưới), thanh cuộn popover không lấn góc bo.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(join(__dirname, "..", "..", "src/renderer", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** Thân quy tắc đầu tiên có đúng bộ chọn `selector` đứng đầu dòng. */
const rule = (css: string, selector: string) => css.split("\n").find((l) => l.startsWith(`${selector} {`)) ?? "";

describe("lớp phủ island", () => {
  it("thông báo ngắn ôm theo chữ, canh giữa, luôn hẹp hơn vùng trang", () => {
    const toast = rule(read("island.css"), ".toast");
    expect(toast).toMatch(/width:\s*fit-content/);
    expect(toast).toMatch(/margin-inline:\s*auto/);
    expect(toast).toMatch(/left:\s*var\(--ai-sp-6\);\s*right:\s*var\(--ai-sp-6\)/);
  });
  it("rãnh thanh cuộn của popover hồ sơ chừa đúng bán kính góc ở hai đầu", () => {
    const css = read("styles/profiles.css");
    expect(css).toMatch(/^\.prf-pop \{[^}]*border-radius:\s*var\(--ai-r-lg\)/m);
    expect(rule(css, ".prf-layer > .prf-pop::-webkit-scrollbar-track")).toMatch(/margin:\s*var\(--ai-r-lg\) 0/);
  });
});
