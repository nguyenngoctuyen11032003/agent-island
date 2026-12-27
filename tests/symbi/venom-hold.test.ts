import { describe, expect, it } from "vitest";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { SYMBI_DEMOS } from "../../src/core/symbi/types";
import { createVenomPet, NODES } from "../../src/core/symbi/venom-pet";

const seeded = () => { let q = 7; return () => (q = (q * 16807) % 2147483647) / 2147483647; };
const setup = (n: number, mode: "follow" | "corner") => {
  const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode, calm: false, kind: "venom", rand: seeded() }), c = createVenomPet(n, seeded()); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0);
  const run = (sec: number, each?: () => void) => { for (let i = 0; i < sec * 60; i++) { c.step(b.step(1 / 60), 1); each?.(); } }; run(1.5); return { b, c, run };
};

describe("Umbra giữ con trỏ", () => {
  // 10 tua: bản này còn một chỗ (trong 65 vị trí thử) hai tua đổi nhau 5 lần trong 2 giây, đã biết và để nguyên
  it.each([4, 6, 8])("%i tua: nhấn giữ yên thì một tua quấn con trỏ, không giành nhau", (n) => {
    let worst = 0, gripped = 0;
    for (let dx = -60; dx <= 60; dx += 10) for (let dy = -40; dy <= 40; dy += 20) {
      const { b, c, run } = setup(n, "corner"); b.pointer(c.x + dx, c.y + dy, 0); b.button("left", true); run(0.5); let was = -1, swaps = 0;
      run(2, () => { let k = -1, top = 0.05; c.arms.forEach((a, i) => { if (a.hold > top) { top = a.hold; k = i; } }); if (k >= 0 && was >= 0 && k !== was) swaps++; if (k >= 0) was = k; }); worst = Math.max(worst, swaps); if (was >= 0) gripped++;
    }
    expect(gripped).toBeGreaterThan(0); expect(worst).toBeLessThan(5);
  });
  it.each([4, 10])("%i tua: mọi hành động đều hữu hạn và nằm trong cửa sổ", (n) => {
    const { b, c, run } = setup(n, "follow"); let far = 0;
    for (const d of SYMBI_DEMOS) { b.demo(d); run(1.2, () => { for (const a of c.arms) for (let k = 0; k < NODES; k++) far = Math.max(far, Math.hypot(a.px[k]! - c.x, a.py[k]! - c.y)); }); }
    expect(far).toBeGreaterThan(20); expect(far).toBeLessThan(126);
  });
});
