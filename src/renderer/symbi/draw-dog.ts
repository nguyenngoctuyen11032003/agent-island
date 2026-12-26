// Chó con vàng nâu: yên lưng sẫm, tai rủ sẫm, ngực, bụng, mõm và bốn tất màu kem; mắt tròn ướt, lưỡi thè theo quán tính.
import type { Beast, Pt } from "../../core/symbi/beast";
import type { Clay, Look, Tint } from "../../core/symbi/clay";
import { DOG_COAT, DOG_CREAM, DOG_DUST, DOG_EAR, DOG_LINE, DOG_NOSE, DOG_SADDLE } from "../../core/symbi/dog-body";
import { STICKER, SYMBI_ENERGY, SYMBI_MAW, type Rgb } from "../../core/symbi/types";
import { clamp, drawBeast, lerp, onFace, ramp, tongue, type Skin } from "./draw-beast";
import { css, TAU, type C2, type DrawOptions } from "./kit";

const LOOK: Look = { dark: [0.62, 0.5, 0.5], rim: [255, 246, 224], edge: 1.5, edgeAmt: 0.42, rimAmt: 0.5, rimUnder: 0.1, rimPow: 2.6, gloss: [255, 250, 236], glossAmt: 0.16, glossPow: 14, cast: 0.55 };
const COAT: Tint = { a: DOG_COAT }, CREAM: Tint = { a: DOG_CREAM }, EAR: Tint = { a: DOG_EAR }, BROW: Tint = { a: [246, 200, 146] }, P: Pt = { x: 0, y: 0, z: 0 }, Q: Pt = { ...P }, WET: Rgb = [30, 18, 16];
/** lưỡi có quán tính: ngọn văng ngược lại gia tốc của đầu */
const lick = new WeakMap<Beast, { x: number; y: number; vx: number; vy: number; hx: number; hy: number; t: number }>();

function head(k: Clay, c: Beast, s: number): void {
  const r = c.head.r, m = c.mood!, ball = (f: number, x: number, u: number, q: number, t: Tint, b: number): void => { c.headAt(f, x, u, P); k.ball(P.x, P.y, P.z, q * r, t, b * s); };
  c.headAt(-0.08, -0.16, 0.06, P); c.headAt(-0.08, 0.16, 0.06, Q); k.cap(P.x, P.y, P.z, r * 0.92, Q.x, Q.y, Q.z, r * 0.92, COAT, 2 * s);
  for (const d of [-1, 1]) ball(0.34, d * 0.4, -0.32, 0.5, CREAM, 2);
  // vệt kem giữa trán chạy xuống mõm
  for (let i = 0; i < 12; i++) { const p = (j: number, o: Pt): number => { const u = j / 12, q = lerp(0.07, 0.28, u), e = lerp(0.62, -0.06, u), l = 0.93 - q * 0.72; c.headAt(Math.cos(e) * l + 0.02, 0, 0.06 + Math.sin(e) * l, o); return q * r; }, a = p(i, P), b = p(i + 1, Q); k.cap(P.x, P.y, P.z, a, Q.x, Q.y, Q.z, b, CREAM, 1.1 * s); }
  c.headAt(0.7, 0, -0.26, P); c.headAt(1.12, 0, -0.3, Q); k.cap(P.x, P.y, P.z, r * 0.44, Q.x, Q.y, Q.z, r * 0.33, CREAM, 2.2 * s);
  const jaw = Math.max(c.mouth, 0.35 * c.pant); c.headAt(0.6, 0, -0.56 - 0.1 * jaw, P); c.headAt(1.0 - 0.12 * jaw, 0, -0.6 - 0.34 * jaw, Q); k.cap(P.x, P.y, P.z, r * 0.24, Q.x, Q.y, Q.z, r * 0.19, CREAM, 1 * s);
  if (jaw > 0.05) { c.headAt(0.62, 0, -0.5, P); c.headAt(1.02 - 0.1 * jaw, 0, -0.5 - 0.17 * jaw, Q); k.cap(P.x, P.y, P.z, r * 0.24, Q.x, Q.y, Q.z, r * (0.06 + 0.12 * jaw), { a: SYMBI_MAW }, 0.3 * s); }
  // hai đốm lông mày
  for (const d of [-1, 1]) ball(0.53, d * 0.39, 0.5 + 0.06 * m.perk - 0.05 * m.glum, 0.15, BROW, 2);
  // tai rủ: gốc bám đỉnh đầu, bản rộng dần rồi bo tròn
  for (const e of c.flaps) {
    const mx = e.rx + e.x * 0.52 + (e.rx - c.head.x) * 0.14, my = e.ry + e.y * 0.42, top = (x: number, y: number): number => { const dx = x - c.head.x, dy = y - c.head.y, q = r * r - dx * dx - dy * dy; return e.rz > c.head.z && q > 0 ? Math.max(e.rz + 1.2 * s, c.head.z + Math.sqrt(q) - 2.2 * s) : e.rz + 1.2 * s; }, tz = top(mx, my), nz = Math.max(tz + 0.4 * s, top(e.rx + e.x * 0.94, e.ry + e.y * 0.94)); k.cap(e.rx, e.ry, e.rz - 0.6 * s, 2.7 * s, mx, my, tz, 3.9 * s, EAR, 1.6 * s); k.cap(mx, my, tz, 3.9 * s, e.rx + e.x * 0.94, e.ry + e.y * 0.94, nz, 3 * s, EAR, 0.3 * s);
  }
}

function eye(g: C2, c: Beast, d: number, s: number, see: (p: Pt, slack?: number) => number, light: Rgb, deep: Rgb): void {
  const a = d * 0.5, e = 0.12; c.onHead(a, e, 0.99, P); const face = P.z; P.z = c.head.z + face * c.head.r; const seen = ramp(0.14, 0.32, face) * see(P, 0.8); if (seen < 0.02) return;
  g.save(); g.globalAlpha *= seen; onFace(g, c, a, e); const w = 2.95 * s, h = 3.35 * s;
  if (c.dizzy > 0.5) { g.strokeStyle = css(WET); g.lineWidth = 1.2 * s; g.beginPath(); for (let i = 0; i <= 24; i++) { const q = i * 0.55 * d + c.time * 7 * d, r = (0.2 + i * 0.14) * s; g.lineTo(Math.cos(q) * r, Math.sin(q) * r); } g.stroke(); g.restore(); return; }
  const open = c.blink * (1 - 0.92 * c.happy);
  if (open > 0.2) {
    const hh = h * open; g.fillStyle = css(WET); g.beginPath(); g.ellipse(0, (h - hh) * 0.3, w, hh, 0, 0, TAU); g.fill(); g.save(); g.clip();
    const x = c.look.x * 0.55 * s, y = c.look.y * 0.45 * s, iris = g.createRadialGradient(x, y + h * 0.45, 0, x, y, w * 1.05); iris.addColorStop(0, css(light)); iris.addColorStop(0.62, css(deep)); iris.addColorStop(1, css([deep[0] * 0.5, deep[1] * 0.42, deep[2] * 0.4])); g.fillStyle = iris; g.beginPath(); g.ellipse(x, y, w * 0.84, h * 0.86, 0, 0, TAU); g.fill();
    g.fillStyle = css(WET); g.beginPath(); g.ellipse(x, y - 0.1 * s, w * 0.56, h * 0.6, 0, 0, TAU); g.fill();
    g.fillStyle = css(STICKER); g.beginPath(); g.arc(-w * 0.32, -h * 0.4, h * 0.27, 0, TAU); g.fill(); g.fillStyle = css(STICKER, 0.6); g.beginPath(); g.arc(w * 0.3, h * 0.36, h * 0.13, 0, TAU); g.fill(); g.restore();
  } else { g.strokeStyle = css(DOG_LINE); g.lineWidth = 1.35 * s; const v = c.happy > 0.4 ? -1 : 1; g.beginPath(); g.moveTo(-w * 0.95, -v * h * 0.1); g.quadraticCurveTo(0, v * h * 0.62, w * 0.95, -v * h * 0.1); g.stroke(); }
  // mày cau nhẹ khi buồn, bị làm phiền
  const gl = c.mood!.glum; if (gl > 0.1) { g.strokeStyle = css(DOG_LINE, 0.8 * gl); g.lineWidth = 0.9 * s; g.beginPath(); g.moveTo(-d * w * 0.9, -h * 1.45); g.lineTo(d * w * 0.8, -h * 1.05); g.stroke(); }
  g.restore();
}

function face(g: C2, c: Beast, s: number, see: (p: Pt, slack?: number) => number, o: DrawOptions): void {
  const { light, deep } = SYMBI_ENERGY[o.energy], m = c.mood!; eye(g, c, -1, s, see, light, deep); eye(g, c, 1, s, see, light, deep);
  mouth(g, c, s, see); nose(g, c, s, see); // mũi vẽ sau cùng: môi và răng không bao giờ đè lên mũi
}
function mouth(g: C2, c: Beast, s: number, see: (p: Pt, slack?: number) => number): void {
  const m = c.mood!; c.onHead(0, -0.25, 1, Q); const front = ramp(-0.12, 0.22, Q.z); if (front < 0.02) return;
  const jaw = Math.max(c.mouth, 0.35 * c.pant), fx = Math.cos(c.headYaw);
  // miệng: khoang sẫm giữa mõm và hàm dưới, lưỡi thè ra
  c.headAt(1.3, 0, -0.5, P); const mk = front * see(P, 3);
  if (jaw > 0.05 && mk > 0.05) {
    // khoang miệng ôm từ mép này qua đầu mõm sang mép kia, đáy là môi dưới
    c.headAt(1.27, 0, -0.5, P); c.headAt(1.05, 0, -0.6 - 0.36 * jaw, Q); const bx = P.x, by = P.y, lx = Q.x, ly = Math.max(Q.y, by + 0.9 * s); c.headAt(0.72, 0.42, -0.47, P); c.headAt(0.72, -0.42, -0.47, Q); const ka = see(P, 0.6), kz = see(Q, 0.6), ax = lerp(bx, P.x, ka), ay = lerp(by, P.y, ka), zx = lerp(bx, Q.x, kz), zy = lerp(by, Q.y, kz); // mép khuất sau mõm thì thu về đầu mõm
    const lip = (): void => { g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo((ax + bx) / 2 + (bx - lx) * 0.15, (ay + by) / 2 + 0.4 * s, bx, by); g.quadraticCurveTo((zx + bx) / 2 + (bx - lx) * 0.15, (zy + by) / 2 + 0.4 * s, zx, zy); };
    const x = lerp(bx, lx, 0.45), y = lerp(by, ly, 0.35); g.globalAlpha *= mk; g.save(); g.lineJoin = g.lineCap = "round"; g.fillStyle = css(SYMBI_MAW); lip(); g.quadraticCurveTo((zx + lx) / 2, ly, lx, ly); g.quadraticCurveTo((ax + lx) / 2, ly, ax, ay); g.fill();
    let t = lick.get(c); if (!t) lick.set(c, (t = { x: 0, y: 4 * s, vx: 0, vy: 0, hx: c.head.x, hy: c.head.y, t: c.time }));
    const dt = clamp(c.time - t.t, 0, 0.05); t.t = c.time; if (dt > 0) { const f = c.frame!, puff = Math.sin(c.time * 17) * 0.5 * c.pant, gx = (fx * 1.2 - f.vx * 0.0035) * s, gy = (lerp(2, 4.2, c.pant) + puff - Math.min(1.4, Math.abs(f.vx) * 0.0016)) * s; t.vx -= clamp((c.head.x - t.hx) / dt - f.vx, -300, 300) * 0.05; t.vy -= clamp((c.head.y - t.hy) / dt - f.vy, -300, 300) * 0.06; const n = Math.ceil(dt / 0.008), q = dt / n; for (let i = 0; i < n; i++) { t.vx += ((gx - t.x) * 260 - t.vx * 16) * q; t.vy += ((gy - t.y) * 260 - t.vy * 16) * q; t.x += t.vx * q; t.y += t.vy * q; } t.x = clamp(t.x, gx - 3 * s, gx + 3 * s); t.y = clamp(t.y, -1 * s, 7 * s); t.hx = c.head.x; t.hy = c.head.y; }
    const out = Math.max(c.pant, 0.5 * c.mouth), curl = m.curlTongue;
    if (curl > 0.35) { if (jaw > 0.25) { c.headAt(0.86, 0, -0.55 - 0.2 * jaw, P); const n = ramp(0.25, 0.6, jaw) * s; tongue(g, P.x, P.y, lerp(P.x, lx, 0.6), lerp(P.y, ly, 0.6) - 0.3 * n, lx + fx * 1.3 * n, ly - 0.7 * n, 1.05 * n, s, false); } } else if (out > 0.05) { const ex = lx + (t.x * 0.9 + fx * 0.7 * s) * out + fx * 1.2 * curl * s, ey = ly + Math.max(0.5 * s, t.y * 0.95 * out) * (1 - 1.5 * curl); tongue(g, x, y, lx + fx * 0.5 * s, ly - 0.1 * s, ex, ey, lerp(0.9, 1.75, out) * s, s); }
    // môi trên đè lên gốc lưỡi
    g.strokeStyle = css(DOG_CREAM); g.lineWidth = 0.9 * s; g.translate(0, -0.45 * s); lip(); g.stroke(); g.translate(0, 0.45 * s); g.strokeStyle = css(DOG_LINE, 0.85); g.lineWidth = 0.5 * s; lip(); g.stroke(); g.restore();
    g.globalAlpha /= mk;
  } else if (mk > 0.05) {
    // mép khép: hai nét cong từ mũi, buồn thì trĩu xuống
    g.save(); g.globalAlpha *= mk; g.strokeStyle = css(DOG_LINE, 0.8); g.lineWidth = 0.65 * s; const dip = lerp(1.3, -0.6, m.glum); g.beginPath(); for (const d of [-1, 1]) { c.headAt(1.34, 0, -0.52, P); c.headAt(1.08, d * 0.3, -0.52 + 0.04 * dip, Q); g.moveTo(P.x, P.y); g.quadraticCurveTo((P.x + Q.x) / 2, Math.max(P.y, Q.y) + dip * s, Q.x, Q.y); } g.stroke(); g.restore();
  }
}
/** mũi: hạt ướt ở đầu mõm */
function nose(g: C2, c: Beast, s: number, see: (p: Pt, slack?: number) => number): void {
  const fz = Math.max(0, Math.sin(c.headYaw)); c.headAt(1.42, 0, -0.18, P); const nk = ramp(-0.34, -0.16, Math.sin(c.headYaw)) * see(P, 3.4); if (nk > 0.03) { const w = lerp(1.5, 2.2, fz) * s, h = 1.6 * s; g.save(); g.globalAlpha *= nk; g.fillStyle = css(DOG_NOSE); g.beginPath(); g.ellipse(P.x, P.y, w, h, 0, 0, TAU); g.fill(); g.fillStyle = css(STICKER, 0.75); g.beginPath(); g.ellipse(P.x - w * 0.3, P.y - h * 0.45, w * 0.34, h * 0.22, 0, 0, TAU); g.fill(); g.restore(); }
}

const saddle = (c: Beast): Tint => { const t = c.top; return { a: DOG_COAT, b: DOG_SADDLE, o: -0.95, x: t.x * 2.2, y: t.y * 2.2, z: t.z * 2.2 }; };
const SKIN: Skin = {
  look: LOOK, coat: saddle, tail: () => ({ a: DOG_SADDLE, b: DOG_CREAM, o: -2.2, u: 3.6 }), leg: COAT, paw: CREAM,
  r: { hind: [5.3, 3.5, 2.3, 2.7], fore: [3.9, 2.9, 2.35, 2.7], tail: [2.7, 2], neck: 6.3 },
  body(k, c, s) {
    // yếm và bụng kem
    const { chest: h, waist: w, fore: f, top: t } = c; k.ball(h.x + (f.x * 3.4 - t.x * 0.8) * s, h.y + (f.y * 3.4 - t.y * 0.8) * s, h.z + (f.z * 3.4 - t.z * 0.8) * s, 5.7 * s, CREAM, 2 * s);
    k.ball(w.x - t.x * 1.8 * s, w.y - t.y * 1.8 * s, w.z - t.z * 1.8 * s, w.r * 0.86, CREAM, 2 * s);
  },
  head, face, ink: DOG_LINE, paper: STICKER, dust: DOG_DUST,
};
export function drawDog(g: C2, c: Beast, o: DrawOptions): void { drawBeast(g, c, SKIN, o); }
