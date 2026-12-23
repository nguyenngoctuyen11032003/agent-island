// Nút dock trượt đi dưới con trỏ đứng yên (khung đang đổi cỡ): cú nhấn đã trúng nút nào thì nút đó nhận click.
import { describe, expect, it } from "vitest";
import { createSteadyPress } from "../../src/renderer/input/steady-press";

const icon = {}, other = {};
const btn = { contains: (x: unknown) => x === btn || x === icon };
const ev = (x = 0, y = 0, o = {}) => ({ pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y, ...o });

describe("createSteadyPress", () => {
  it("nhấn trúng nút, nút trượt đi, nhả tại chỗ (rung tay vài px): bấm thay cho nút đó, đúng một lần", () => {
    const p = createSteadyPress<typeof btn>();
    p.down(ev(10, 10), btn); p.move(ev(12, 11));
    expect(p.up(ev(12, 11), other)).toBe(btn);
    expect(p.up(ev(12, 11), other)).toBeNull();
  });
  it("nút vẫn nằm dưới con trỏ (kể cả icon bên trong): để trình duyệt tự sinh click, không bấm hai lần", () => {
    const p = createSteadyPress<typeof btn>();
    p.down(ev(), btn); expect(p.up(ev(), icon)).toBeNull();
    p.down(ev(), btn); expect(p.up(ev(), btn)).toBeNull();
  });
  it("tự kéo con trỏ đi xa rồi quay lại hay nhả ở xa: thôi, như mọi nút", () => {
    const p = createSteadyPress<typeof btn>();
    p.down(ev(10, 10), btn); p.move(ev(10, 60)); p.move(ev(10, 10)); expect(p.up(ev(10, 10), other)).toBeNull();
    p.down(ev(10, 10), btn); expect(p.up(ev(10, 60), other)).toBeNull();
  });
  it("cảm ứng, nút phải, chỗ không có nút, con trỏ khác, bị hủy: không bấm thay", () => {
    const p = createSteadyPress<typeof btn>();
    p.down(ev(0, 0, { pointerType: "touch" }), btn); expect(p.up(ev(), other)).toBeNull();
    p.down(ev(0, 0, { button: 2 }), btn); expect(p.up(ev(), other)).toBeNull();
    p.down(ev(), null); expect(p.up(ev(), other)).toBeNull();
    p.down(ev(), btn); expect(p.up(ev(0, 0, { pointerId: 2 }), other)).toBeNull();
    p.down(ev(), btn); p.cancel(); expect(p.up(ev(), other)).toBeNull();
  });
});
