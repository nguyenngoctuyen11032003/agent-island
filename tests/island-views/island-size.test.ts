import { describe, expect, it } from "vitest";
import { even, noticeHeightOf, pillWidth, tallMaxOf, wideWidth } from "../../src/core/island-size";

describe("island-size", () => {
  it("even làm tròn lên số chẵn", () => { expect([even(111), even(112), even(0)]).toEqual([112, 112, 0]); });
  it("pillWidth: chưa đo dùng bề rộng tạm, đã đo kẹp min/max và chẵn", () => {
    const o = { hasPrimary: true, hasSecondary: false, notchWidth: 0 };
    expect(pillWidth(0, o)).toBe(220);
    expect(pillWidth(0, { ...o, hasSecondary: true })).toBe(300);
    expect(pillWidth(0, { hasPrimary: false, hasSecondary: false, notchWidth: 0 })).toBe(112);
    expect(pillWidth(140, o)).toBe(140); // ôm sát nội dung, không ép rộng thêm
    for (const nat of [30, 60, 110]) { // MỘT sàn chung cho mọi trạng thái gọn
      expect(pillWidth(nat, o)).toBe(112);
      expect(pillWidth(nat, { hasPrimary: false, hasSecondary: false, notchWidth: 0 })).toBe(112);
    }
    expect(pillWidth(999, o)).toBe(380);
    expect(pillWidth(999, { ...o, scale: 48 / 36 })).toBe(508); // chữ 200%: đồng hồ không bị bóp mất khi nhiều dấu
    expect(pillWidth(201, o)).toBe(202);
  });
  it("pillWidth: có tai thỏ thì rộng hơn tai thỏ 120", () => { expect(pillWidth(150, { hasPrimary: true, hasSecondary: false, notchWidth: 200 })).toBe(320); });
  it("noticeHeightOf cộng khoảng cách và đệm", () => {
    expect(noticeHeightOf([])).toBe(18);
    expect(noticeHeightOf([40, 60, 20])).toBe(120 + 16 + 18);
  });
  it("tallMaxOf theo cửa sổ, trần và tỉ lệ màn hình", () => {
    expect(tallMaxOf({ winH: 820, availH: 1040, floor: 468, hardMax: 680, screenShare: 0.72 })).toBe(680);
    expect(tallMaxOf({ winH: 820, availH: 700, floor: 468, hardMax: 680, screenShare: 0.72 })).toBe(504);
    expect(tallMaxOf({ winH: 300, availH: 700, floor: 468, hardMax: 680, screenShare: 0.72 })).toBe(468);
    expect(tallMaxOf({ winH: 820, availH: 0, floor: 468, hardMax: 680, screenShare: 0.72 })).toBe(590);
  });
  it("wideWidth không vượt cửa sổ", () => { expect(wideWidth(600, 660)).toBe(600); expect(wideWidth(600, 500)).toBe(476); });
});
