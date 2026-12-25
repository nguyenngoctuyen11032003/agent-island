// Hai nhân vật sau cùng một mặt: bước theo khung của não, vẽ lên canvas. Lớp phủ và khung thử trong Cài đặt đều dùng.
import { createCat } from "../../core/symbi/cat";
import { createCreature } from "../../core/symbi/creature";
import type { SymbiFrame, SymbiKind } from "../../core/symbi/types";
import { drawCat } from "./draw-cat";
import { drawInk, type DrawOptions } from "./draw-ink";

export interface Pet { readonly kind: SymbiKind; step(f: SymbiFrame, scale: number): void; draw(g: CanvasRenderingContext2D, o: DrawOptions): void; tendrils(n: number): void }

export function createPet(kind: SymbiKind, tendrils: number, rand: () => number = Math.random): Pet {
  if (kind === "cat") { const c = createCat(rand); return { kind, step: c.step, draw: (g, o) => drawCat(g, c, o), tendrils: () => {} }; }
  const v = createCreature(tendrils, rand);
  return { kind, step: v.step, draw: (g, o) => drawInk(g, v, o), tendrils: v.count };
}
