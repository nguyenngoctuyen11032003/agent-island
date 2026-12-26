// Các nhân vật sau cùng một mặt: bước theo khung của não, vẽ lên canvas. Lớp phủ và khung thử trong Cài đặt đều dùng.
import { createBeast } from "../../core/symbi/beast";
import type { SymbiFrame, SymbiKind } from "../../core/symbi/types";
import { mouthOf, type Cue, type Voice } from "../../core/symbi/voice";
import { createVenomPet } from "../../core/symbi/venom-pet";
import { drawCat } from "./draw-cat";
import { drawDog } from "./draw-dog";
import { drawVenomPet } from "./draw-venom";
import type { C2, DrawOptions } from "./kit";

export interface Pet { readonly kind: SymbiKind; step(f: SymbiFrame, scale: number): void; draw(g: C2, o: DrawOptions): void; tendrils(n: number): void;
  /** tiếng vừa phát (biến thể mà player.play trả về): miệng nhép theo đúng tiếng ấy; tiếng bị tắt thì ngậm lại */ hear(cue: Cue, variant: number): void; }

/** miệng theo tiếng: nhớ tiếng đang kêu và giây đã qua */
function createLips(kind: SymbiKind) {
  let voice: Voice | null = null, open = (_: number): number => 0, at = 0;
  return {
    hear(cue: Cue, variant: number): void { const [v, how] = cue.split(":") as [Voice, string?]; if (cue === "mute" || (how === "stop" && v === voice)) { voice = null; return; } if (cue === "unmute" || how === "stop" || variant < 0) return; const o = mouthOf(kind, v, variant); if (v === "tap" || v === "pounce") return; voice = v; open = o; at = 0; },
    step(dt: number): number { if (!voice) return 0; at += dt; if (at > 6) voice = null; return open(at); },
  };
}

export function createPet(kind: SymbiKind, tendrils: number, rand: () => number = Math.random): Pet {
  if (kind !== "venom") { const c = createBeast(kind, rand), lips = createLips(kind); return { kind, hear: lips.hear, step: (f, scale) => { c.step(f, scale); c.mouth = Math.max(c.mouth, lips.step(f.dt)); }, draw: (g, o) => (kind === "dog" ? drawDog : drawCat)(g, c, o), tendrils: () => {} }; }
  const v = createVenomPet(tendrils, rand), lips = createLips(kind);
  return { kind, hear: lips.hear, step: (f, scale) => { v.say = lips.step(f.dt); v.step(f, scale); }, draw: (g, o) => drawVenomPet(g, v, o), tendrils: v.count };
}
