import { describe, expect, it } from "vitest";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { SYMBI_DEMOS } from "../../src/core/symbi/types";
import { createVenomPet, NODES } from "../../src/core/symbi/venom-pet";

const seeded = () => { let q = 7; return () => (q = (q * 16807) % 2147483647) / 2147483647; };
const setup = (n: number) => { const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind: "venom", rand: seeded() }), c = createVenomPet(n, seeded()); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0); const run = (sec: number, each?: () => void) => { for (let i = 0; i < sec * 60; i++) { c.step(b.step(1 / 60), 1); each?.(); } }; run(1.5); return { b, c, run }; };

describe("dáng Umbra", () => {
  it.each([4, 5, 6, 7, 8, 9, 10])("đặt %i tua: đủ số tua, luôn có bốn chân và ít nhất hai tua lưng", (n) => {
    const { c } = setup(n); expect(c.arms).toHaveLength(n); expect(c.limbs.filter((a) => a.leg)).toHaveLength(4); expect(c.limbs.filter((a) => a.lash).length).toBeGreaterThanOrEqual(2); expect(c.limbs.slice(0, n)).toEqual(c.arms);
  });
  it("đứng yên: đầu ở trước, chân chạm đất, tua đuôi ở sau", () => {
    const { c } = setup(8), f = Math.sign(c.side); expect((c.hx - c.x) * f).toBeGreaterThan(10); expect((c.bx - c.x) * f).toBeLessThan(-10);
    for (const a of c.limbs) if (a.leg) expect(Math.abs(a.py[NODES - 1]! - c.ground)).toBeLessThan(9);
    const tail = c.arms[0]!; expect((tail.px[NODES - 1]! - c.x) * f).toBeLessThan(-50);
  });
  it("choáng: tách thành nhiều cục rồi về một khối", () => {
    const { b, c, run } = setup(8); b.demo("dizzy"); let top = 0; run(2, () => { top = Math.max(top, c.split); }); expect(top).toBeGreaterThan(0.9); run(3); expect(c.split).toBeLessThan(0.02);
  });
  it.each([4, 10])("%i tua: mọi hành động đều hữu hạn và nằm trong cửa sổ", (n) => {
    const { b, c, run } = setup(n); let far = 0;
    for (const d of SYMBI_DEMOS) { b.demo(d); run(1.2, () => { for (const a of c.limbs) for (let k = 0; k < NODES; k++) far = Math.max(far, Math.hypot(a.px[k]! - c.x, a.py[k]! - c.y)); }); }
    expect(far).toBeLessThan(126);
  });
  it.each([4, 6, 8, 10])("%i tua: nhấn giữ yên thì một chi quấn con trỏ, không giành nhau", (n) => {
    let worst = 0;
    for (let dx = -60; dx <= 60; dx += 10) for (let dy = -40; dy <= 40; dy += 20) {
      const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "corner", calm: false, kind: "venom", rand: seeded() }), c = createVenomPet(n, seeded()); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0);
      const run = (sec: number, each?: () => void) => { for (let i = 0; i < sec * 60; i++) { c.step(b.step(1 / 60), 1); each?.(); } };
      run(1.5); b.pointer(c.x + dx, c.y + dy, 0); b.button("left", true); run(0.5); let was = -1, swaps = 0;
      run(2, () => { let k = -1, top = 0.05; c.arms.forEach((a, i) => { if (a.hold > top) { top = a.hold; k = i; } }); if (k >= 0 && was >= 0 && k !== was) swaps++; if (k >= 0) was = k; }); worst = Math.max(worst, swaps);
    }
    expect(worst).toBeLessThan(5);
  });
});
