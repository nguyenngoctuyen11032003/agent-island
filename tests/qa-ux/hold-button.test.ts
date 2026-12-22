import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// IS-24: nút "giữ để cho phép" (lệnh nguy hiểm) chỉ được nạp bằng chuột trái; chuột phải/giữa giữ lâu không được duyệt.
describe("HoldButton", () => {
  const src = readFileSync("src/renderer/Notice.tsx", "utf8");
  it("bỏ qua nút chuột khác chuột trái", () => {
    expect(src).toMatch(/onPointerDown=\{\(e\) => \{ e\.stopPropagation\(\); if \(e\.button === 0\) start\(\); \}\}/);
  });
});
