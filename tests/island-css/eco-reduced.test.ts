// Tiết kiệm pin "mềm" cho chỉ báo đang sống lặp vô hạn; khối giảm chuyển động lại ép thời lượng 1 ms. Hai thứ gặp nhau thành nhấp nháy,
// nên mọi quy tắc "lặp vô hạn khi tiết kiệm pin" phải đứng ngoài chế độ giảm chuyển động.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "..", "..", "src/renderer/island.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\r/g, "");

describe("tiết kiệm pin không thắng giảm chuyển động", () => {
  it("quy tắc lặp vô hạn của .stage.eco chỉ áp khi hệ thống và Cài đặt không yêu cầu giảm", () => {
    const lines = css.split("\n");
    const rules = lines.flatMap((l, i) => (/\.stage\.eco[^{]*\{[^}]*iteration-count:\s*infinite/.test(l) ? [{ l, i }] : []));
    expect(rules.length).toBeGreaterThan(0);
    for (const { l, i } of rules) {
      expect(l).toContain(":not(.rm)");
      const media = lines.slice(0, i).reverse().find((x) => x.startsWith("@media") || x === "}");
      expect(media).toBe("@media (prefers-reduced-motion: no-preference) {");
    }
  });
});
