// Vẽ chấm mờ thay con trỏ trên canvas của khung thử, cùng nét với chấm trong input-script.ts.
import { atPointer } from "../../core/symbi/brain";
import { SOLO_SCALE, type SymbiFrame } from "../../core/symbi/types";
import type { C2 } from "./kit";

/** đang rê hoặc thú cưng còn ở xa thì hiện, dừng tay và thú cưng đã tới thì tan */
export function createDot(): (g: C2, f: SymbiFrame, scale: number, dt: number) => void {
  let a = 1, still = 0, px = 0, py = 0;
  return (g, f, scale, dt) => {
    still = Math.hypot(f.cx - px, f.cy - py) > 0.5 ? 0 : still + dt; px = f.cx; py = f.cy;
    a = still < 0.45 || !atPointer(f, Math.max(scale, SOLO_SCALE)) ? 1 : Math.max(0, a - dt / 0.13);
    if (a <= 0) return;
    const p = g.createRadialGradient(px, py, 0, px, py, 10.4);
    p.addColorStop(0, "rgba(58,58,58,.52)"); p.addColorStop(0.54, "rgba(58,58,58,.52)"); p.addColorStop(0.8, "rgba(200,200,200,.38)"); p.addColorStop(1, "rgba(250,250,250,0)");
    g.globalAlpha = a; g.fillStyle = p; g.fillRect(px - 11, py - 11, 22, 22); g.globalAlpha = 1;
  };
}
