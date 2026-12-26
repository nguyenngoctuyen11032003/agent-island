import { describe, expect, it } from "vitest";
import { createShade, SHADE_BACK } from "../../src/core/symbi/shade";

describe("vùng cửa sổ hệ thống (menu Start, Tìm kiếm)", () => {
  it("vào là né ngay, ra thì đợi một nhịp ngắn mới về", () => {
    const s = createShade(); expect([s.shut(0), s.wait(0)]).toEqual([false, 0]);
    s.over(true, 100); expect([s.shut(100), s.wait(100)]).toEqual([true, null]); expect(s.shut(99_999)).toBe(true);
    s.over(false, 1000); expect(s.shut(1000)).toBe(true); expect(s.wait(1050)).toBe(SHADE_BACK - 50); expect(s.shut(1000 + SHADE_BACK - 1)).toBe(true); expect([s.shut(1000 + SHADE_BACK), s.wait(1000 + SHADE_BACK)]).toEqual([false, 0]);
  });
  it("lướt qua lướt lại mép: né một lần rồi ở yên, lần ra cuối mới tính giờ về", () => {
    const s = createShade(); let flips = 0, was = false; const look = (t: number) => { const v = s.shut(t); if (v !== was) { flips++; was = v; } };
    for (let i = 0; i < 20; i++) { s.over(i % 2 === 0, i * 50); for (let t = 0; t < 50; t += 5) look(i * 50 + t); } expect(flips).toBe(1); expect(s.shut(950 + SHADE_BACK - 1)).toBe(true); look(950 + SHADE_BACK); expect(flips).toBe(2);
  });
  it("báo ra khi đang không ở trong vùng thì không né; báo lại cùng một điều không kéo dài giờ đợi", () => {
    const s = createShade(); s.over(false, 5); expect(s.shut(5)).toBe(false); s.over(true, 10); s.over(false, 20); s.over(false, 120); expect(s.shut(20 + SHADE_BACK)).toBe(false);
  });
});
