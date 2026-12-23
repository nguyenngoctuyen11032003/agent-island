import { describe, expect, it } from "vitest";
import { warmTextHtml } from "../../src/renderer/island/warm-text";

describe("nạp sẵn phông", () => {
  it("dàn đủ cỡ cho một độ đậm, có dấu tiếng Việt, cả hai họ phông", () => {
    const h = warmTextHtml(600);
    expect(h.match(/<span/g)).toHaveLength(14);
    expect(h).toContain("var(--ai-font-display)");
    expect(h).toMatch(/ữ/);
    expect(h).not.toMatch(/font:(400|500|700)/);
  });
});
