import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { PET_SAYS, SYMBI_NATURAL, type SymbiKind } from "../../src/core/symbi/types";
import { createPet } from "../../src/renderer/symbi/pets";

/* Umbra từng "nhòe, vỡ hình": một canvas phụ sống qua nhiều khung bị xóa trong lúc còn phép biến đổi của khung trước,
 * nên xóa trượt ra ngoài và các bóng cũ chồng lên nhau. Ở đây dùng canvas giả chỉ nhớ phép biến đổi: lệnh xóa từ gốc
 * (0, 0) phải phủ hết canvas, trên canvas chính lẫn mọi canvas phụ mà nét vẽ tự tạo. */

let misses = 0;

function canvas(width = 0, height = 0) {
  let m = [1, 0, 0, 1, 0, 0];
  const stack: number[][] = [];
  const own: Record<string, unknown> = {
    save: () => stack.push([...m]),
    restore: () => { m = stack.pop() ?? m; },
    setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) => { m = [a, b, c, d, e, f]; },
    getTransform: () => ({ a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] }),
    translate: (x: number, y: number) => { m[4]! += m[0]! * x; m[5]! += m[3]! * y; },
    scale: (x: number, y: number) => { m[0]! *= x; m[3]! *= y; },
    clearRect: (x: number, y: number, w: number, h: number) => {
      if (x !== 0 || y !== 0) return; // xóa một dải ở mép, không phải xóa cả tấm
      const [a, , , d, e, f] = m as [number, number, number, number, number, number];
      if (e > 0.5 || f > 0.5 || e + w * a < el.width - 0.5 || f + h * d < el.height - 0.5) misses++;
    },
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
  };
  const ctx = new Proxy(own, {
    get: (t, k: string) => (k in t ? t[k] : k.startsWith("create") ? () => ({ addColorStop() {} }) : () => {}),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const el = {
    get width() { return width; },
    set width(v: number) { width = v; m = [1, 0, 0, 1, 0, 0]; },
    get height() { return height; },
    set height(v: number) { height = v; m = [1, 0, 0, 1, 0, 0]; },
    getContext: () => ctx,
  };
  own.canvas = el;
  return { el, ctx };
}

const g = globalThis as unknown as { document?: unknown; Path2D?: unknown };
const had = { document: g.document, Path2D: g.Path2D };
beforeAll(() => {
  g.document = { createElement: () => canvas().el };
  g.Path2D = class { moveTo() {} lineTo() {} quadraticCurveTo() {} bezierCurveTo() {} arc() {} ellipse() {} rect() {} closePath() {} addPath() {} };
});
afterAll(() => { Object.assign(g, had); });

/** như khung phủ thật: canvas nhỏ đi theo thú, vẽ bằng toạ độ màn hình */
function run(kind: SymbiKind, scale: number) {
  let q = 5;
  const rand = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const dpr = 1.25, side = Math.ceil((Math.ceil((300 * scale) / 4) + 1) * 4 * dpr);
  const pet = createPet(kind, 10, rand), brain = createSymbiBrain({ scale, sleepSec: 300, mode: "follow", calm: false, kind, rand });
  const main = canvas(side, side);
  brain.room({ x: 0, y: 0, width: 1536, height: 864 });
  for (let i = 0; i < 600; i++) {
    if (i % 120 === 5) brain.wheel(4);
    if (i % 90 === 10) brain.button("left", true);
    if (i % 90 === 20) brain.button("left", false);
    brain.pointer(800, 450, (i * 1000) / 60);
    const f = brain.step(1 / 60);
    pet.step(f, scale);
    main.ctx.setTransform(1, 0, 0, 1, 0, 0);
    main.ctx.clearRect(0, 0, side, side);
    main.ctx.setTransform(dpr, 0, 0, dpr, -Math.round((f.x - side / dpr / 2) * dpr), -Math.round((f.y - (side / dpr) * 0.52) * dpr));
    pet.draw(main.ctx, { energy: SYMBI_NATURAL[kind], scale, say: PET_SAYS[kind].vi, dpr, detail: 2, res: 1 });
  }
}

describe("canvas của thú cưng được xóa sạch mỗi khung", () => {
  for (const kind of ["venom", "cat", "dog"] as const)
    it(`${kind}: không lệnh xóa nào trượt ra ngoài canvas`, () => {
      misses = 0;
      for (const scale of [0.6, 1.15]) run(kind, scale);
      expect(misses).toBe(0);
    }, 120_000);
});
