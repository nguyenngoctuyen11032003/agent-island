import { describe, expect, it } from "vitest";
import { WARM_STEPS } from "../../src/renderer/island/warm-text";

describe("nạp sẵn phông", () => {
  it("mỗi lượt rảnh chỉ một cặp độ đậm + họ phông (việc nhỏ), đủ bốn độ đậm và có dấu tiếng Việt", () => {
    expect(WARM_STEPS).toHaveLength(8);
    for (const s of WARM_STEPS) { expect(s.match(/<span/g)).toHaveLength(1); expect(s).toMatch(/ữ/); }
    expect(new Set(WARM_STEPS.map((s) => /font:(\d+)/.exec(s)![1]))).toEqual(new Set(["400", "500", "600", "700"]));
  });
});
