import { describe, expect, it } from "vitest";
import { nextShape, unionRect } from "../../src/core/island-shape";

const pill = { left: 250, top: 8, right: 410, bottom: 44 };
const panel = { left: 100, top: 8, right: 560, bottom: 340 };

describe("vùng hình dạng cửa sổ island", () => {
  it("bung ra: phủ cỡ đích ngay khi khung còn nhỏ (không bị cắt)", () => {
    expect(nextShape(pill, panel, pill, true)).toEqual(panel);
  });
  it("thu lại: giữ cỡ cũ tới khi hoạt ảnh xong rồi mới thu", () => {
    expect(nextShape(panel, pill, panel, true)).toEqual(panel);
    expect(nextShape(panel, pill, pill, false)).toEqual(pill);
  });
  it("đổi ý giữa chừng: cộng dồn, không thu bớt", () => {
    const wide = { left: 30, top: 8, right: 630, bottom: 200 };
    expect(nextShape(panel, wide, pill, true)).toEqual(unionRect(panel, wide));
  });
});
