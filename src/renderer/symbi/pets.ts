// Các nhân vật sau cùng một mặt: bước theo khung của não, vẽ lên canvas. Lớp phủ và khung thử trong Cài đặt đều dùng.
import { createBeast } from "../../core/symbi/beast";
import { breathSeen, createBreath, SLEEP_BREATH } from "../../core/symbi/cues";
import type { SymbiFrame, SymbiKind } from "../../core/symbi/types";
import { mouthOf, type Cue, type Voice } from "../../core/symbi/voice";
import { createVenomPet, venomBreath } from "../../core/symbi/venom-pet";
import { drawCat } from "./draw-cat";
import { drawDog } from "./draw-dog";
import { drawVenomPet } from "./draw-venom";
import type { C2, DrawOptions } from "./kit";

export interface Pet { readonly kind: SymbiKind; step(f: SymbiFrame, scale: number): void; draw(g: C2, o: DrawOptions): void; tendrils(n: number): void;
  /** tiếng vừa phát (biến thể mà player.play trả về): miệng nhép theo đúng tiếng ấy, kể từ giây `from` của tiếng; tiếng bị tắt thì ngậm lại */ hear(cue: Cue, variant: number, from?: number): void; }

/** tiếng gọi dài nhất chừng này giây */
const CALL_SEC = 1.3;
/** miệng theo tiếng: nhớ tiếng đang kêu và giây đã qua */
function createLips(kind: SymbiKind) {
  let voice: Voice | null = null, open = (_: number): number => 0, at = 0;
  return {
    /** đang kêu meo, gâu: miệng chỉ theo tiếng, không há thừa sau khi tiếng đã tắt */
    calling: (): boolean => voice === "call" && at < CALL_SEC,
    hear(cue: Cue, variant: number, from = 0): void { const [v, how] = cue.split(":") as [Voice, string?]; if (cue === "mute" || (how === "stop" && v === voice)) { voice = null; return; } if (cue === "unmute" || how === "stop" || variant < 0) return; const o = mouthOf(kind, v, variant); if (v === "tap" || v === "pounce") return; voice = v; open = o; at = from; },
    step(dt: number): number { if (!voice) return 0; at += dt; if (at > 20) voice = null; return open(at); },
  };
}

/** Hiện ra và tan đi: vẽ đủ nét, đúng cỡ đã đặt, rồi làm mờ cả hình một lượt. Không phóng to thu nhỏ, và không lộ các lớp chồng nhau. */
function faded(f: SymbiFrame | null, g: C2, draw: () => void): void {
  if (!f || f.life <= 0.01) return; draw(); if (f.life >= 1) return;
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "destination-in"; g.fillStyle = `rgb(0 0 0 / ${f.life})`; g.fillRect(0, 0, g.canvas.width, g.canvas.height); g.restore();
}

export function createPet(kind: SymbiKind, tendrils: number, rand: () => number = Math.random): Pet {
  if (kind !== "venom") {
    const c = createBeast(kind, rand), lips = createLips(kind), breath = createBreath(SLEEP_BREATH[kind]);
    const step = (f: SymbiFrame, scale: number): void => {
      c.step(f, scale);
      // đang meo, gâu thì miệng theo tiếng; đang ngáp, vươn vai, vừa tỉnh thì giữ độ há của việc đó
      const m = lips.step(f.dt); c.mouth = lips.calling() && !f.whim && f.act !== "wake" ? m : Math.max(c.mouth, m);
      // hông mèo, ngực chó chỉ phập phồng theo hơi thở (không đổi theo lúc cuộn người)
      const sec = breath((kind === "cat" ? c.hip : c.chest).r, f.dt); if (f.act === "sleep") { breathSeen.sec = sec; breathSeen.at = performance.now(); }
    };
    return { kind, hear: lips.hear, step, draw: (g, o) => faded(c.frame, g, () => (kind === "dog" ? drawDog : drawCat)(g, c, o)), tendrils: () => {} };
  }
  const v = createVenomPet(tendrils, rand), lips = createLips(kind);
  return { kind, hear: lips.hear, step: (f, scale) => { v.say = lips.step(f.dt); v.step(f, scale); if (f.act === "sleep") { breathSeen.sec = venomBreath(v.time); breathSeen.at = performance.now(); } }, draw: (g, o) => faded(v.frame, g, () => drawVenomPet(g, v, o)), tendrils: v.count };
}
