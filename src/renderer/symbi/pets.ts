// Các nhân vật sau cùng một mặt: bước theo khung của não, vẽ lên canvas. Lớp phủ và khung thử trong Cài đặt đều dùng.
import { createBeast } from "../../core/symbi/beast";
import type { SymbiFrame, SymbiKind } from "../../core/symbi/types";
import { createVenomPet } from "../../core/symbi/venom-pet";
import { drawBeast } from "./draw-beast";
import { drawVenomPet } from "./draw-venom";
import type { C2, DrawOptions } from "./kit";

export interface Pet { readonly kind: SymbiKind; step(f: SymbiFrame, scale: number): void; draw(g: C2, o: DrawOptions): void; tendrils(n: number): void; /** bàn chân vừa chạm đất trong khung cuối */ steps(): number }

export function createPet(kind: SymbiKind, tendrils: number, rand: () => number = Math.random): Pet {
  if (kind !== "venom") { const c = createBeast(kind, rand); return { kind, step: c.step, draw: (g, o) => drawBeast(g, c, o), tendrils: () => {}, steps: () => c.landed }; }
  const v = createVenomPet(tendrils, rand);
  return { kind, step: v.step, draw: (g, o) => drawVenomPet(g, v, o), tendrils: v.count, steps: () => 0 };
}
