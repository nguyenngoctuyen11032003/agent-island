// "Bấm xuyên qua viên thuốc": cú bấm xuống cửa sổ bên dưới, TRỪ khi con trỏ đang trên ô nút nhạc (nút hiện ra thì phải bấm được).
import { describe, expect, it } from "vitest";
import { wantMouse } from "../../src/core/hit-zone";

describe("viên thuốc xuyên chuột: ô nút nhạc vẫn nhận bấm", () => {
  it("ngoài island: không bắt chuột", () => {
    expect(wantMouse(false, true, false)).toBe(false);
    expect(wantMouse(false, false, true)).toBe(false);
  });
  it("không xuyên chuột: cả island nhận chuột", () => {
    expect(wantMouse(true, true, false)).toBe(true);
  });
  it("xuyên chuột: chỉ ô nút nhạc nhận chuột, phần còn lại vẫn bấm xuống dưới", () => {
    expect(wantMouse(true, false, false)).toBe(false);
    expect(wantMouse(true, false, true)).toBe(true);
  });
});
