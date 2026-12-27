import { describe, expect, it } from "vitest";
import { bend, createGait } from "../../src/core/symbi/gait";

const SPEC = { reach: 22, slow: 1, more: 4.2, top: 3.2, run: 3.4, raise: [4, 6, 8] as const }, FREE = [false, false, false, false];
const homes = (x: number) => Float32Array.from([x + 9, -4, x + 9, 4, x - 11, 4, x - 11, -4]);
const walk = (v: number, trot: number, gallop: number, hz: number, each: (g: ReturnType<typeof createGait>, x: number, t: number) => void, sec = 4) => { const g = createGait(SPEC); let x = 0; for (let i = 0; i < sec * hz; i++) { x += v / hz; g.step(1 / hz, 1, v, 0, homes(x), trot, gallop, 0, FREE); if (i > hz) each(g, x, i / hz); } return g; };

describe("bước chân", () => {
  it.each([[40, 0, 0], [130, 0, 0], [270, 1, 0], [600, 0, 1], [1000, 0, 1]])("%d đơn vị/giây: chân chống không trượt một li, chân nào cũng bước", (v, trot, gallop) => {
    const last: ({ x: number; z: number } | null)[] = [null, null, null, null], steps = [0, 0, 0, 0]; let slip = 0;
    walk(v, trot, gallop, 60, (g) => g.feet.forEach((f, i) => { if (f.down) { const l = last[i]; if (l && !(g.landed & (1 << i))) slip = Math.max(slip, Math.hypot(f.x - l.x, f.z - l.z)); if (!l) steps[i]!++; last[i] = { x: f.x, z: f.z }; } else last[i] = null; }));
    expect(slip).toBeLessThan(1e-3); for (const n of steps) expect(n).toBeGreaterThan(v > 900 ? 2 : 3);
  });
  it("sải khớp quãng đường: chân không bị bỏ lại quá nửa tầm", () => {
    for (const v of [40, 130, 270, 600, 1000]) { let far = 0; walk(v, v > 200 && v < 400 ? 1 : 0, v > 400 ? 1 : 0, 144, (g) => { for (const f of g.feet) far = Math.max(far, Math.abs(f.rx)); }); expect(far, String(v)).toBeLessThan(20); }
  });
  it("đi thì luôn có chân chống; phi thì có pha bay", () => {
    let none = 0; walk(80, 0, 0, 120, (g) => { if (!g.feet.some((f) => f.down)) none++; }); expect(none).toBe(0);
    let air = 0, all = 0; walk(700, 0, 1, 120, (g) => { all++; if (!g.feet.some((f) => f.down)) air++; }); expect(air / all).toBeGreaterThan(0.25);
  });
  it("đi bốn nhịp: bốn chân chạm đất lần lượt, sau trái → trước trái → sau phải → trước phải", () => {
    const seen: number[] = []; walk(80, 0, 0, 120, (g) => { for (let i = 0; i < 4; i++) if (g.landed & (1 << i)) seen.push(i); }); const k = seen.indexOf(3, 6); expect(seen.slice(k, k + 8)).toEqual([3, 0, 2, 1, 3, 0, 2, 1]);
  });
  it("dừng thì thu chân về chỗ rồi đứng yên hẳn", () => {
    const g = createGait(SPEC); let x = 0; for (let i = 0; i < 90; i++) { x += 2; g.step(1 / 60, 1, 120, 0, homes(x), 0, 0, 0, FREE); } for (let i = 0; i < 90; i++) g.step(1 / 60, 1, 0, 0, homes(x), 0, 0, 0, FREE);
    const at = g.feet.map((f) => f.x); expect(g.feet.every((f) => f.down && Math.abs(f.rx) < 2.7)).toBe(true); g.step(1 / 60, 1, 0, 0, homes(x), 0, 0, 0, FREE); expect(g.feet.map((f) => f.x)).toEqual(at);
  });
  it("số bước gần như nhau ở 30, 60, 144 khung/giây", () => {
    const n = [30, 60, 144].map((hz) => { let c = 0; walk(220, 1, 0, hz, (g) => { for (let i = 0; i < 4; i++) if (g.landed & (1 << i)) c++; }); return c; }); expect(Math.max(...n) - Math.min(...n)).toBeLessThan(4);
  });
});

describe("chi hai đoạn", () => {
  const J = { x: 0, z: 0, u: 16 }, len = (a: typeof J, b: typeof J) => Math.hypot(a.x - b.x, a.z - b.z, a.u - b.u);
  it("xương không giãn, gối gập về phía cực, đích quá tầm thì bị kéo lại", () => {
    for (const x of [-30, -9, 0, 7, 40]) { const t = { x, z: 1, u: 2 }, k = { x: 0, z: 0, u: 0 }; bend(J, t, 9, 10, 1, 0, 0, k); expect(len(J, k)).toBeCloseTo(9, 3); expect(len(k, t)).toBeCloseTo(10, 3); const a = 9 / 19; expect(k.x).toBeGreaterThanOrEqual(t.x * a - 0.6); }
  });
});
