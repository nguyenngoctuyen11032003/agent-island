// Mèo mun ánh trăng: lông đen ánh xanh thẫm, viền sáng lạnh dọc lưng và đuôi, túm lông ngực sáng; mắt là điểm nhấn.
import type { Beast, Pt } from "../../core/symbi/beast";
import type { Clay, Look, Tint } from "../../core/symbi/clay";
import { SYMBI_ENERGY, SYMBI_MAW, SYMBI_TONGUE, type Rgb } from "../../core/symbi/types";
import { clamp, drawBeast, lerp, onFace, ramp, tongue, type Skin } from "./draw-beast";
import { css, TAU, type C2, type DrawOptions } from "./kit";

const FUR: Rgb = [38, 43, 66], TUFT: Rgb = [168, 182, 220], INNER: Rgb = [118, 92, 122], INK: Rgb = [7, 8, 14], MOON: Rgb = [178, 206, 255], NOSE: Rgb = [150, 112, 128], PAPER: Rgb = [240, 244, 255];
const LOOK: Look = { dark: [0.2, 0.2, 0.24], rim: MOON, edge: 1.7, edgeAmt: 0.85, rimAmt: 0.9, rimUnder: 0.14, rimPow: 2.3, gloss: [120, 146, 214], glossAmt: 0.3, glossPow: 18, cast: 0.8 };
/** tỉ lệ mặt: cỡ mắt */
export const CAT_FACE = { eye: 1.15 };
const COAT: Tint = { a: FUR }, P: Pt = { x: 0, y: 0, z: 0 }, Q: Pt = { ...P }, R: Pt = { ...P }, T: Pt = { ...P };

function head(k: Clay, c: Beast, s: number, detail: number): void {
  const r = c.head.r, ball = (f: number, x: number, u: number, q: number, t: Tint, b: number): void => { c.headAt(f, x, u, P); k.ball(P.x, P.y, P.z, q * r, t, b * s); };
  // sọ hơi bè, má bầu, mõm ngắn, cằm nhỏ
  c.headAt(-0.06, -0.2, 0.04, P); c.headAt(-0.06, 0.2, 0.04, Q); k.cap(P.x, P.y, P.z, r * 0.9, Q.x, Q.y, Q.z, r * 0.9, COAT, 2 * s);
  for (const d of [-1, 1]) ball(0.3, d * 0.42, -0.34, 0.5, COAT, 2.6); ball(0.68, 0, -0.34, 0.36, COAT, 2.4); for (const d of [-1, 1]) ball(0.84, d * 0.15, -0.42, 0.2, { a: [62, 70, 102] }, 1.4);
  ball(0.66 + 0.16 * c.mouth, 0, -0.62 - 0.32 * c.mouth, 0.2 + 0.08 * c.mouth, COAT, 2); // há miệng thì hàm dưới ôm lấy đáy miệng
  // tai: dựng, hướng ra trước khi để ý, bạt ra sau khi chạy, xoè ngang khi cau có; mỗi bên giật riêng
  for (let i = 0; i < 2; i++) {
    const d = i ? 1 : -1, t = c.twitch[i]!, bk = clamp(c.ear + t * 0.35 - c.prick * 0.3, -0.2, 1), fl = clamp(c.flat + t * 0.25, 0, 1), lag = c.earLag * 0.5, tf = lerp(lerp(0.06, -0.72, bk), -0.28, fl), tx = d * lerp(lerp(0.78, 0.7, bk), 1.42, fl) + lag * 0.4, tu = lerp(lerp(1.56, 1.32, bk), 0.82, fl);
    const plate = (g: number, fw: number, tint: Tint, th: number, kk: number): void => {
      const m = (f: number, x: number, u: number, out: Pt): void => { const cf = lerp(-0.02, tf, 0.33), cx = lerp(d * 0.55, tx, 0.33), cu = lerp(0.68, tu, 0.33); c.headAt(cf + (f - cf) * g + fw, cx + (x - cx) * g, cu + (u - cu) * g, out); };
      m(0.12, d * 0.08, 0.86, P); m(-0.1, d * 1.0, 0.3, Q); m(tf, tx, tu, R); if (d > 0) k.plate(P.x, P.y, P.z, Q.x, Q.y, Q.z, R.x, R.y, R.z, th * s, tint, kk * s); else k.plate(Q.x, Q.y, Q.z, P.x, P.y, P.z, R.x, R.y, R.z, th * s, tint, kk * s);
    };
    plate(1, 0, COAT, 1.1, 1.6); if (detail > 0) plate(0.6, 0.1, { a: INNER, b: FUR }, 0.5, Math.max(2, 1.5 / k.res / s));
  }
}

/** đường mắt hạnh nhân: khóe trong thấp, khóe ngoài xếch nhẹ; up, down: mí trên và mí dưới (1 mở hết, -1 đã gặp mí kia) */
function lidPath(w: number, h: number, up: number, down: number, d: number, tilt = 1): Path2D {
  const p = new Path2D(), ix = -d * w, iy = h * 0.2 * tilt, ox = d * w, oy = -h * 0.22 * tilt, k = 1.3;
  p.moveTo(ix, iy); p.bezierCurveTo(ix + d * w * 0.35, iy - h * k * up * 0.95, ox - d * w * 0.45, oy - h * k * up * 0.9, ox, oy); p.bezierCurveTo(ox - d * w * 0.2, oy + h * k * down * 1.15, ix + d * w * 0.55, iy + h * k * down * 0.85, ix, iy); p.closePath(); return p;
}
function eye(g: C2, c: Beast, d: number, s: number, light: Rgb, deep: Rgb): void {
  const a = d * 0.5, e = 0.1; c.onHead(a, e, 0.99, P); P.z = c.head.z + P.z * c.head.r; const seen = ramp(0.16, 0.34, (P.z - c.head.z) / c.head.r); if (seen < 0.02) return; // phần bị chân che do lớp cắt theo đầu lo
  g.save(); g.globalAlpha *= seen; onFace(g, c, a, e);
  const w = 4.15 * CAT_FACE.eye * s, h = 3.55 * CAT_FACE.eye * s;
  if (c.dizzy > 0.5) { g.strokeStyle = css(deep); g.lineWidth = 1.15 * s; g.beginPath(); for (let i = 0; i <= 24; i++) { const q = i * 0.55 * d + c.time * 7 * d, r = (0.2 + i * 0.15) * s; g.lineTo(Math.cos(q) * r, Math.sin(q) * r); } g.stroke(); g.restore(); return; }
  const up = lerp(-0.62, 1, c.blink), down = lerp(0.95, -0.55, c.happy), p = lidPath(w, h, Math.max(up, -down * 0.8), down, d, lerp(-0.6, 1, ramp(0.2, 0.75, c.blink) * (1 - ramp(0.05, 0.3, c.gape)))); // mí sụp thì khóe ngoài rũ xuống: buồn ngủ chứ không phải cáu
  if (c.blink > 0.18 && c.happy < 0.65) {
    // viền mắt sẫm rồi tới mống mắt: trên sẫm vì bóng mí, dưới sáng như thủy tinh
    g.fillStyle = css(INK); g.strokeStyle = css(INK); g.lineWidth = 1.5 * s; g.stroke(p); g.save(); g.clip(p);
    const iris = g.createRadialGradient(0, h * 0.5, 0, 0, 0, w * 1.1); iris.addColorStop(0, css(light)); iris.addColorStop(0.55, css(deep)); iris.addColorStop(1, css([deep[0] * 0.55, deep[1] * 0.5, deep[2] * 0.6])); g.fillStyle = iris; g.fillRect(-w * 1.2, -h * 1.6, w * 2.4, h * 3.2);
    const lx = c.look.x * 0.9 * s, ly = c.look.y * 0.7 * s, pw = w * lerp(0.13, 0.62, c.pupil), ph = h * lerp(0.98, 0.86, c.pupil); g.fillStyle = css(INK); g.beginPath(); g.ellipse(lx, ly, pw, ph, 0, 0, TAU); g.fill();
    const lid = g.createLinearGradient(0, -h * 1.1, 0, h * 0.2); lid.addColorStop(0, css(INK, 0.6)); lid.addColorStop(1, css(INK, 0)); g.fillStyle = lid; g.fillRect(-w * 1.2, -h * 1.6, w * 2.4, h * 1.9);
    // đốm sáng đứng yên theo nguồn sáng chứ không chạy theo con ngươi
    g.fillStyle = css(PAPER, 0.96); g.beginPath(); g.arc(-w * 0.3, -h * 0.36, h * 0.24, 0, TAU); g.fill(); g.fillStyle = css(PAPER, 0.55); g.beginPath(); g.arc(w * 0.3, h * 0.42, h * 0.12, 0, TAU); g.fill(); g.restore();
  } else { g.strokeStyle = css(deep); g.lineWidth = 1.35 * s; const v = c.happy > 0.5 ? -1 : 1; g.beginPath(); g.moveTo(-w * 0.85, -v * h * 0.12); g.quadraticCurveTo(0, v * h * 0.75, w * 0.85, -v * h * 0.12); g.stroke(); }
  g.restore();
}

function face(g: C2, c: Beast, s: number, _see: (p: Pt, slack?: number) => number, o: DrawOptions): void {
  const { light, deep } = SYMBI_ENERGY[o.energy];
  eye(g, c, -1, s, light, deep); eye(g, c, 1, s, light, deep);
  c.onHead(0, -0.42, 1.06, Q); const k = ramp(0, 0.35, Q.z);
  if (k > 0.02) {
    g.save(); g.globalAlpha *= k; onFace(g, c, 0, -0.3, 1.08);
    g.fillStyle = css(NOSE); g.beginPath(); g.moveTo(-1.35 * s, -0.7 * s); g.quadraticCurveTo(0, -1.1 * s, 1.35 * s, -0.7 * s); g.quadraticCurveTo(0.8 * s, 0.6 * s, 0, 0.8 * s); g.quadraticCurveTo(-0.8 * s, 0.6 * s, -1.35 * s, -0.7 * s); g.fill();
    if (c.mouth > 0.06) { const m = c.mouth, w = (1.8 + 1.5 * m) * s, h = 3.6 * m * s, y = 1.9 * s + h, p = new Path2D(); p.ellipse(0, y, w, h, 0, 0, TAU); g.fillStyle = css(SYMBI_MAW); g.fill(p); g.save(); g.clip(p); g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.ellipse(0, y + h * 0.7, w * 0.8, h * 0.6, 0, 0, TAU); g.fill(); g.restore(); g.fillStyle = css(PAPER); for (const d of [-1, 1]) { g.beginPath(); g.moveTo(d * w * 0.62, y - h * 0.8); g.lineTo(d * w * 0.4, y - h * 0.8 + 1.5 * m * s); g.lineTo(d * w * 0.2, y - h * 0.92); g.fill(); } }
    else { g.strokeStyle = css(MOON, 0.42); g.lineWidth = 0.55 * s; g.beginPath(); g.moveTo(0, 0.9 * s); g.lineTo(0, 1.7 * s); g.moveTo(-1.9 * s, 2.1 * s); g.quadraticCurveTo(-0.7 * s, 2.9 * s, 0, 1.7 * s); g.quadraticCurveTo(0.7 * s, 2.9 * s, 1.9 * s, 2.1 * s); g.stroke(); }
    g.restore();
  }
}
/** phần vươn ra khỏi đầu: ria, lưỡi lúc liếm */
function over(g: C2, c: Beast, s: number, see: (p: Pt, slack?: number) => number, o: DrawOptions): void {
  const front = (f: number, r: number, u: number, slack = 2.2): number => { c.headAt(f, r, u, P); return see(P, slack); };
  // ria mảnh, chỉ khi đủ lớn; chân che tới đâu khuất tới đó
  if (s * (o.dpr ?? 1) > 1.05 && (o.detail ?? 2) > 0) {
    c.onHead(0, -0.25, 1, Q); g.lineWidth = 0.42 * s; for (const d of [-1, 1]) { const q = ramp(-0.35, 0.1, Q.z); if (q < 0.05) continue; g.strokeStyle = css(MOON, 0.62 * q); for (let i = 0; i < 3; i++) { c.headAt(0.78, d * 0.32, -0.36 - i * 0.07, P); c.headAt(0.62 - 0.35 * c.ear, d * 1.5, -0.12 - i * 0.24 - 0.1 * c.flat, R); g.beginPath(); let on = false; for (let j = 0; j <= 8; j++) { const t = j / 8, y = lerp(P.y, R.y, t) - 2.4 * s * t * (1 - t); T.x = lerp(P.x, R.x, t); T.y = y; T.z = lerp(P.z, R.z, t); if (see(T) < 0.5) { on = false; continue; } if (on) g.lineTo(T.x, T.y); else g.moveTo(T.x, T.y); on = true; } g.stroke(); } }
  }
  if (c.lick > 0.5) { // lưỡi thò ra giữa miệng và bàn chân, theo nhịp liếm
    const p = c.paws[c.lickPaw]!, q = ramp(-0.5, 0.8, Math.sin(c.whimT * 13)) * ramp(0.5, 0.9, c.lick) * front(1.02, 0, -0.45); if (q > 0.05) { c.headAt(1, 0, -0.5, P); const dx = p.px - P.x, dy = p.py - 2.4 * s - P.y, l = Math.hypot(dx, dy) || 1, k = (Math.min(4.6 * s, l) * q) / l; g.save(); g.globalAlpha *= ramp(0.05, 0.25, q); tongue(g, P.x, P.y, P.x + dx * k * 0.5, P.y + dy * k * 0.5 + 0.3 * s, P.x + dx * k, P.y + dy * k, 1.25 * s, s); g.strokeStyle = css(SYMBI_MAW); g.lineWidth = 0.8 * s; g.beginPath(); g.moveTo(P.x - 1.6 * s, P.y - 0.2 * s); g.quadraticCurveTo(P.x, P.y + 0.5 * s, P.x + 1.6 * s, P.y - 0.2 * s); g.stroke(); g.restore(); }
  }
}

const SKIN: Skin = {
  look: LOOK, coat: () => COAT, tail: () => COAT, leg: COAT, paw: COAT,
  r: { hind: [5.4, 3.2, 1.9, 2.4], fore: [3.7, 2.6, 2, 2.4], tail: [2.9, 1.9], neck: 6.2 },
  body(k, c, s) { const { chest: h, fore: f, top: t } = c; k.ball(h.x + (f.x * 4.4 + t.x * 0.4) * s, h.y + (f.y * 4.4 + t.y * 0.4) * s, h.z + (f.z * 4.4 + t.z * 0.4) * s, 4.6 * s, { a: FUR, b: TUFT, o: -0.35, x: f.x * 1.5, y: f.y * 1.5, z: f.z * 1.5 }, 1.6 * s); },
  head, face, over, ink: INK, paper: PAPER, dust: [150, 156, 178],
};
export function drawCat(g: C2, c: Beast, o: DrawOptions): void { drawBeast(g, c, SKIN, o); }
