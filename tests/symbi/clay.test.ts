import { describe, expect, it } from "vitest";
import { CLAY_MAX, createClay, type Look } from "../../src/core/symbi/clay";

const LOOK: Look = { dark: [0.3, 0.3, 0.3], rim: [255, 255, 255], rimAmt: 0, rimUnder: 0, rimPow: 3, cast: 0 };
const RED = { a: [200, 0, 0] as const }, BLUE = { a: [0, 0, 200] as const };
const at = (c: ReturnType<typeof createClay>, x: number, y: number) => { const i = (Math.round((y - c.y0) * c.res) * c.w + Math.round((x - c.x0) * c.res)) * 4; return [...c.px.slice(i, i + 4)]; };

describe("bộ nặn khối", () => {
  it("nhóm ở gần người xem che nhóm ở xa, dù nặn trước hay sau", () => {
    for (const first of [true, false]) {
      const c = createClay(); c.begin(-20, -20, 20, 20, 1);
      const near = () => { c.group(LOOK); c.ball(0, 0, 10, 6, RED, 1); }, far = () => { c.group(LOOK); c.ball(0, 0, 0, 12, BLUE, 1); };
      if (first) { near(); far(); } else { far(); near(); } c.end();
      expect(at(c, 0, 0)[0]!).toBeGreaterThan(100); expect(at(c, 0, 0)[2]!).toBeLessThan(20); expect(at(c, 0, 9)[2]!).toBeGreaterThan(30); expect(at(c, 18, 18)[3]).toBe(0);
    }
  });
  it("cùng nhóm thì chảy liền vào nhau, khác nhóm thì vẫn hở", () => {
    const mid = (same: boolean) => { const c = createClay(); c.begin(-20, -12, 20, 12, 2); c.group(LOOK); c.ball(-6.6, 0, 0, 6, RED, 5); if (!same) c.group(LOOK); c.ball(6.6, 0, 0, 6, RED, 5); c.end(); return at(c, 0, 0)[3]!; };
    expect(mid(true)).toBeGreaterThan(200); expect(mid(false)).toBe(0);
  });
  it("viên thuốc chúc thẳng về phía người xem vẫn kín, độ sâu đúng", () => {
    for (const dx of [0, 0.03, 1, 4]) { const c = createClay(); c.begin(-20, -20, 20, 20, 2); c.group(LOOK); c.cap(0, 0, -10, 6, dx, 0, 10, 4, RED, 1); c.end(); expect(c.depth(dx, 0)).toBeCloseTo(14, 0); expect(at(c, -4, 0)[3]).toBe(255); }
    const c = createClay(); c.begin(-9, -9, 9, 9, 1); c.end(); expect(c.depth(0, 0)).toBe(-Infinity);
  });
  it("tai: mặt trước và mặt sau khác màu", () => {
    const see = (flip: number) => { const c = createClay(); c.begin(-20, -20, 20, 20, 2); c.group(LOOK); c.plate(-6 * flip, 6, 0, 6 * flip, 6, 0, 0, -8, 0, 1, { a: [200, 0, 0], b: [0, 0, 200] }, 1); c.end(); return at(c, 0, 0); };
    const a = see(1), b = see(-1); expect(a[0]! > a[2]!).not.toBe(b[0]! > b[2]!);
  });
  it("khung quá lớn thì tự hạ độ phân giải; số vô lý không làm treo", () => {
    const c = createClay(); c.begin(0, 0, 900, 900, 2); expect(c.w * c.h).toBeLessThan(CLAY_MAX * 1.05);
    c.group(LOOK); c.ball(5000, 0, 0, 10, RED, 1); c.ball(10, 10, 0, 0, RED, 1); c.end(); expect(c.px.some((v) => v > 0)).toBe(false);
  });
});
