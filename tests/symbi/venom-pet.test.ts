import { describe, expect, it, vi } from "vitest";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import type { SymbiButton } from "../../src/core/symbi/types";
import { createVenomPet } from "../../src/core/symbi/venom-pet";
import { drawVenomPet } from "../../src/renderer/symbi/draw-venom";

const setup = () => { const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: true, kind: "venom", rand: () => 0.5 }), c = createVenomPet(8, () => 0.5); b.pointer(900, 500, 0); const run = (sec: number, each?: (t: number) => void) => { for (let i = 1; i <= sec * 120; i++) { c.step(b.step(1 / 120), 1); each?.(i / 120); } }; run(1.5); return { b, c, run }; };

describe("Umbra khớp với tiếng", () => {
  it.each(["left", "right", "middle"] as SymbiButton[])("nút %s: tua chạm điểm bấm cùng lúc có tiếng (84 ms, lệch dưới 30)", (button) => {
    const { b, c, run } = setup(); b.button(button, true); b.button(button, false);
    let hit = -1; run(0.4, (t) => { if (hit < 0 && c.rings.some((r) => r.on)) hit = t; });
    expect(Math.abs(hit - 0.084)).toBeLessThan(0.03);
  });
  it("chạy nhiều giờ rồi gầm: tua vẫn chuyển mượt như lúc mới bật", () => {
    const worst = (after: number) => {
      const { b, c, run } = setup(), px = c.arms.map(() => [0, 0, 0, 0]); c.time = after; run(0.5); let top = 0, n = 0;
      b.demo("roar"); run(1.6, () => { c.arms.forEach((a, i) => { const q = px[i]!, x = a.px.at(-1)!, y = a.py.at(-1)!; if (n > 1) top = Math.max(top, Math.hypot(x - 2 * q[0]! + q[2]!, y - 2 * q[1]! + q[3]!)); px[i] = [x, y, q[0]!, q[1]!]; }); n++; });
      return top;
    };
    expect(worst(3600)).toBeLessThan(worst(0) * 1.5);
  });
  it("máy yếu: mỗi mức bớt nét vẽ, mức đủ vẽ đủ", () => {
    vi.stubGlobal("Path2D", class { constructor() { return new Proxy({}, { get: () => () => undefined }); } });
    try {
      const { c } = setup(), count = (detail: 0 | 1 | 2) => { let n = 0; const g = new Proxy({} as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : /Gradient$/.test(String(k)) ? () => ({ addColorStop: () => undefined }) : () => { if (k === "fill" || k === "stroke") n++; }) }) as unknown as CanvasRenderingContext2D; drawVenomPet(g, c, { energy: "gold", scale: 1, detail }); return n; };
      expect(count(1)).toBeLessThan(count(2)); expect(count(0)).toBeLessThan(count(1));
    } finally { vi.unstubAllGlobals(); }
  });
  it("kêu thì há miệng, hết tiếng thì ngậm lại", () => {
    const { c, run } = setup(), rest = c.jaw; c.say = 1; run(0.3); expect(c.jaw).toBeGreaterThan(rest + 0.4); c.say = 0; run(0.6); expect(c.jaw).toBeLessThan(rest + 0.05);
  });
});
