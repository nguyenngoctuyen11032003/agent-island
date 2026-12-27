// Vẽ Venom: khối nhớt đen bóng. Mọi vệt sáng tính từ một nguồn sáng ở trên-trái nên trượt trên da khi tua cuộn hay đầu quay; viền mảnh tách khỏi nền tối.
// Màu da là màu nền đảo đang dùng (o.skin); co giật, bóng, màng, tơ và tua nhú của tua nằm ở venom-flesh.ts.
import { Blob } from "../../core/symbi/blob";
import { SYMBI_ENERGY, SYMBI_MAW, SYMBI_TONGUE, SYMBI_TOOTH, VENOM_BLACK, VENOM_GLOSS, VENOM_RIM, type Rgb } from "../../core/symbi/types";
import { NODES, type Arm, type V3, type VenomPet } from "../../core/symbi/venom-pet";
import { css, outline, ribbon, shadow, shakes, taper, TAU, ticks, type C2, type DrawOptions } from "./kit";
import { VENOM_POINTS } from "../../core/venom-sim";
import { drawVenom } from "../venom/draw";
import { fibres, flex, QX, QY, sheen, swell, webs } from "./venom-flesh";
import { canWet, wet } from "./venom-gloss";

const trunk = new Blob(56), dome = new Blob(50), RAD = Math.PI / 180, N1 = NODES - 1;
const A: V3 = { x: 0, y: 0, z: 0 }, B: V3 = { ...A }, C: V3 = { ...A }, O: V3 = { ...A };
/** hướng tới nguồn sáng trên màn hình */
const LX = -0.55, LY = -0.835;
/** màu da lúc này, và các sắc xám trung tính pha từ nó để thấy khối tròn */
let INK: Rgb = VENOM_BLACK, COAL: Rgb = VENOM_BLACK, DUSK: Rgb = VENOM_BLACK;
const lift = (c: Rgb, k: number): Rgb => [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k].map(Math.round) as unknown as Rgb;
function dye(skin: Rgb): void { if (skin === INK && COAL !== INK) return; INK = skin; COAL = lift(skin, 0.2); DUSK = lift(skin, 0.075); }
/** khối đầu: từ (trước, lên, bán kính) tới (trước, lên, bán kính), độ chảy */
const SKULL: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [-0.3, 0.2, 0.8, 0.1, 0.08, 0.96, 0.1], [0.2, -0.1, 0.82, 0.62, -0.62, 0.4, 0.2],
];
/** mắt: đa giác răng cưa trên mặt cầu (độ sang bên, độ lên) — khoé trong, sống trên, hai gai ngoài, mép dưới */
const EYE: readonly (readonly [number, number, boolean])[] = [
  [9, -15, false], [17, 8, true], [40, 28, true], [74, 50, false], [60, 28, true], [80, 21, false], [59, 10, true], [66, -4, false], [44, -12, true], [26, -19, true],
];

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

/** nửa bề dày tại từng đốt của từng tua, tính một lần mỗi khung: loe ở gốc cho liền thân, thuôn dần, ngọn như kim; bắp cơ phồng chạy từ gốc ra ngọn */
const GIRTH = Array.from({ length: 10 }, () => new Float32Array(NODES));
/** dạng thuôn theo độ sắc hiện tại (chung cho mọi tua) */
const CONE = new Float32Array(NODES);
function cone(c: VenomPet): void {
  const sharp = 0.88 + 0.5 * c.spike, rp = c.ripple;
  for (let i = 0; i < NODES; i++) { const u = i / N1, x = (u - rp) / 0.13, v = 0.045 + 0.955 * (1 - u) ** sharp + 0.32 * Math.exp(-u * 11); CONE[i] = (v) * (1 + (rp >= -0.2 ? 0.42 * Math.exp(-x * x) * (1 - u) : 0)); }
}
function girth(W: Float32Array, a: Arm, c: VenomPet, s: number): void {
  const w = a.thick * s * a.w, t = c.time * 2.3 + a.phase, k = c.frame!.calm ? 0.12 : 0.4;
  for (let i = 0; i < NODES; i++) { const u = i / N1; W[i] = w * CONE[i]! * (1 + k * Math.sin(t - u * 7) * u * (1 - u)) * swell(a, u, c.time, c.frame!.calm); }
}

/** điểm trên mặt theo góc (sang bên, lên); khuất ra sau thì ép về mép đầu cho mắt mỏng dần chứ không cụt */
function onFace(c: VenomPet, az: number, el: number, out: V3, k = 1): V3 {
  const ce = Math.cos(el);
  c.onHead(0.07 + 0.99 * k * ce * Math.cos(az), 0.97 * k * ce * Math.sin(az), 0.99 * k * Math.sin(el), out);
  if (out.z < 0) { c.onHead(0.07, 0, 0, O); const dx = out.x - O.x, dy = out.y - O.y, l = Math.hypot(dx, dy) || 1, R = c.r * 0.99; out.x = O.x + (dx / l) * R; out.y = O.y + (dy / l) * R; }
  return out;
}

function eyes(g: C2, c: VenomPet, light: Rgb, deep: Rgb, detail: number): void {
  const s = c.r / 16.6, o = c.open, happy = c.happy;
  for (const q of [-1, 1]) {
    onFace(c, q * 42 * RAD, 4 * RAD, C); c.onHead(0.74, q * 0.68, 0.05, A);
    const seen = smooth(-0.3, 0.1, A.z);
    if (seen <= 0) continue;
    if (c.dizzy > 0.5) {
      g.strokeStyle = css(light, seen); g.lineWidth = 1.7 * s; g.lineCap = "round"; g.beginPath();
      const flat = clamp(0.35 + A.z, 0.35, 1);
      for (let i = 0; i <= 22; i++) { const a = i * 0.55 + c.time * 7 * q, r = (0.3 + i * 0.29) * s; g.lineTo(C.x + Math.cos(a) * r * flat, C.y + Math.sin(a) * r); } g.stroke();
      continue;
    }
    // nhắm: mọi điểm ép về đường nối khoé trong với gai ngoài; cười: mép dưới dâng lên thành vành trăng
    const p = new Path2D(), n = EYE.length, big = 1 + 0.1 * c.jaw * (1 - c.angry) - 0.04 * c.angry;
    const at = (i: number, out: V3) => {
      const [a0, e0] = EYE[i]!, line = -10 + (a0 - 9) * 0.3, lid = e0 > line ? 1 - 0.16 * c.angry * (1 - a0 / 90) : 1; let e = line + (e0 - line) * (0.1 + 0.9 * o) * lid * big;
      if (happy > 0) { const top = 21 - ((a0 - 36) / 36) ** 2 * 26, t = i >= 6 || i === 0 ? top - 12 : top; e += (t - e) * happy; }
      return onFace(c, q * (42 + (a0 - 42) * big) * RAD, e * RAD, out);
    };
    at(0, A); p.moveTo(A.x, A.y);
    for (let i = 1; i <= n; i++) { at(i % n, B); if (i < n && EYE[i]![2]) { at((i + 1) % n, C); const last = !EYE[(i + 1) % n]![2]; p.quadraticCurveTo(B.x, B.y, last ? C.x : (B.x + C.x) / 2, last ? C.y : (B.y + C.y) / 2); if (last) i++; } else p.lineTo(B.x, B.y); }
    p.closePath();
    if (detail > 0 && c.glow > 0.05) { g.strokeStyle = css(deep, 0.24 * c.glow * seen); g.lineWidth = 3.6 * s; g.lineJoin = "round"; g.stroke(p); }
    at(0, A); at(3, B); const m = g.createLinearGradient(A.x, A.y, B.x, B.y); m.addColorStop(0, css(light, seen)); m.addColorStop(0.62, css(light, seen)); m.addColorStop(1, css(deep, seen)); g.fillStyle = m; g.fill(p);
  }
}

/** miệng: họng đỏ thẫm, răng kim so le, lưỡi dài uốn ra ngoài. Hé ít thì thành hàm răng nghiến. */
const UX = new Float32Array(13), UY = new Float32Array(13), DX = new Float32Array(13), DY = new Float32Array(13), TX = new Float32Array(NODES), TY = new Float32Array(NODES);
function maw(g: C2, c: VenomPet): void {
  const s = c.r / 16.6; c.onHead(0.88, 0, -0.45, A); // quay lưng thì không thấy miệng
  const m = c.jaw * smooth(-0.25, 0.2, A.z);
  if (m < 0.03) return;
  const wide = 62 + 8 * Math.min(1, m), drop = c.r * (0.16 + 0.92 * m) * smooth(0.02, 0.16, m), p = new Path2D(), lower = new Path2D();
  for (let i = 0; i <= 12; i++) {
    const t = i / 6 - 1; onFace(c, t * wide * RAD, (-37 + 19 * t * t) * RAD, A); UX[i] = A.x; UY[i] = A.y;
    // hàm dưới xoay quanh khớp: hạ xuống và hơi lùi
    c.onHead(-0.12 * m, 0, -1, B); c.onHead(0, 0, 0, C); const k = (1 - t * t) ** 0.62 * drop, l = Math.hypot(B.x - C.x, B.y - C.y) || 1; DX[i] = A.x + ((B.x - C.x) / l) * k; DY[i] = A.y + ((B.y - C.y) / l) * k;
  }
  p.moveTo(UX[0]!, UY[0]!); for (let i = 1; i <= 12; i++) p.lineTo(UX[i]!, UY[i]!); for (let i = 11; i > 0; i--) p.lineTo(DX[i]!, DY[i]!); p.closePath();
  lower.moveTo(UX[0]!, UY[0]!); for (let i = 1; i < 12; i++) lower.lineTo(DX[i]!, DY[i]!); lower.lineTo(UX[12]!, UY[12]!);
  g.fillStyle = css(SYMBI_MAW); g.fill(p);
  g.save(); g.clip(p); g.fillStyle = css(INK, 0.55); g.beginPath(); g.ellipse((UX[6]! + DX[6]!) / 2, UY[6]! + drop * 0.34, c.r * 0.5, drop * 0.34, 0, 0, TAU); g.fill(); g.restore();
  // răng: mọc từ hai mép, dài ngắn so le, hai răng nanh dài nhất
  const teeth = new Path2D(), row = (X: Float32Array, Y: Float32Array, Q: Float32Array, W: Float32Array, n: number, grow: number) => {
    for (let i = 0; i < n; i++) {
      const at = (u: number) => { const z = clamp(u, 0, 0.9999) * 12, j = Math.floor(z), r = z - j; return [X[j]! + (X[j + 1]! - X[j]!) * r, Y[j]! + (Y[j + 1]! - Y[j]!) * r, Q[j]! + (Q[j + 1]! - Q[j]!) * r, W[j]! + (W[j + 1]! - W[j]!) * r] as const; };
      const u0 = 0.05 + (i / n) * 0.9, u1 = 0.05 + ((i + 1) / n) * 0.9, a = at(u0), b = at(u1), q = at((u0 + u1) / 2), gap = Math.hypot(q[2] - q[0], q[3] - q[1]) || 1, fang = Math.abs(Math.abs((i + 0.5) / n - 0.5) - 0.23) < 0.075 ? 1.45 : 0.8 + 0.25 * Math.sin(i * 2.7), len = Math.min(gap * 0.82, grow * fang * s);
      teeth.moveTo(a[0], a[1]); teeth.lineTo(q[0] + ((q[2] - q[0]) / gap) * len, q[1] + ((q[3] - q[1]) / gap) * len); teeth.lineTo(b[0], b[1]);
    }
  };
  // lưỡi mọc từ trong họng, đè lên răng và môi dưới; răng trên trùm gốc lưỡi
  const under = new Path2D(); teethLow(under, s, m); g.fillStyle = css(SYMBI_TOOTH); g.fill(under);
  g.strokeStyle = css(INK); g.lineWidth = 1.6 * s; g.stroke(lower);
  if (c.tongue > 0.03) tongue(g, c, s);
  row(UX, UY, DX, DY, 11, 7.2); g.fillStyle = css(SYMBI_TOOTH); g.fill(teeth);
}
function teethLow(p: Path2D, s: number, m: number): void {
  for (let i = 0; i < 9; i++) {
    const z0 = 1 + (i / 9) * 10, z1 = 1 + ((i + 1) / 9) * 10, at = (z: number) => { const j = Math.min(11, Math.floor(z)), r = z - j; return [DX[j]! + (DX[j + 1]! - DX[j]!) * r, DY[j]! + (DY[j + 1]! - DY[j]!) * r, UX[j]! + (UX[j + 1]! - UX[j]!) * r, UY[j]! + (UY[j + 1]! - UY[j]!) * r] as const; };
    const a = at(z0), b = at(z1), q = at((z0 + z1) / 2), gap = Math.hypot(q[2] - q[0], q[3] - q[1]) || 1, len = Math.min(gap * 0.7, (4.6 + 1.2 * Math.sin(i * 2.1)) * s * (0.6 + 0.4 * m));
    p.moveTo(a[0], a[1]); p.lineTo(q[0] + ((q[2] - q[0]) / gap) * len, q[1] + ((q[3] - q[1]) / gap) * len); p.lineTo(b[0], b[1]);
  }
}
/** lưỡi: thò ra khỏi hàm, võng xuống rồi hếch về phía con trỏ, uốn sóng như rắn */
function tongue(g: C2, c: VenomPet, s: number): void {
  const k = c.tongue, gap = Math.hypot(DX[6]! - UX[6]!, DY[6]! - UY[6]!), seg = (46 * s * k + 0.3 * gap) / N1, x0 = (UX[6]! + DX[6]!) / 2, y0 = UY[6]! * 0.66 + DY[6]! * 0.34, calm = c.frame!.calm ? 0.3 : 1;
  let x = x0, y = y0; const down = Math.PI / 2 - (Math.PI / 2 - 0.95) * clamp(c.side, -1, 1); let to = c.tongueA - down; to -= TAU * Math.round(to / TAU);
  for (let i = 0; i < NODES; i++) { TX[i] = x; TY[i] = y; const u = i / N1, a = down + to * smooth(0.1, 0.75, u) + Math.sin(c.time * 11 - u * 5) * 0.55 * u * calm; x += Math.cos(a) * seg; y += Math.sin(a) * seg; }
  const p = ribbon(TX, TY, 0, N1, (u) => (3.1 * (1 - u) ** 0.6 + 0.35) * s * Math.min(1, 0.4 + k)); g.strokeStyle = css(SYMBI_MAW); g.lineWidth = 1.2 * s; g.stroke(p); const deep = g.createLinearGradient(x0, y0, x0 + Math.cos(down) * (0.45 * gap + 3 * s), y0 + Math.sin(down) * (0.45 * gap + 3 * s)); deep.addColorStop(0, css(SYMBI_MAW)); deep.addColorStop(1, css(SYMBI_TONGUE)); g.fillStyle = deep; g.fill(p);
  g.fillStyle = css(VENOM_GLOSS, 0.55); g.fill(ribbon(TX, TY, 2, 10, (u) => 0.5 * s * Math.sin(Math.min(1, u * 1.3) * Math.PI), (u) => 1.2 * s * (1 - u)));
}

/** Đầu bóng ướt: mảng than chì phía sáng, một vệt loá lớn hình trăng khuyết, vài thớ mảnh chạy ra gáy trượt theo khi đầu quay. */
function shine(g: C2, c: VenomPet, head: Path2D): void {
  const r = c.r, x = c.hx + LX * r * 0.42, y = c.hy + LY * r * 0.42, m = g.createRadialGradient(x, y, r * 0.08, c.hx, c.hy, r * 1.25);
  m.addColorStop(0, css(COAL)); m.addColorStop(0.5, css(DUSK)); m.addColorStop(0.95, css(INK)); g.fillStyle = m; g.fill(head);
  // trăng khuyết trên đỉnh đầu
  const slide = Math.cos(c.yaw) * 0.16, a0 = Math.atan2(LY, LX) + slide, p = new Path2D(), R = r * 0.8;
  for (let i = 0; i <= 14; i++) { const t = i / 14, a = a0 - 0.62 + t * 1.24, w = Math.sin(t * Math.PI) ** 0.8 * r * 0.085; p.lineTo(c.hx + Math.cos(a) * (R + w), c.hy + Math.sin(a) * (R + w) * 0.97); }
  for (let i = 14; i >= 0; i--) { const t = i / 14, a = a0 - 0.62 + t * 1.24, w = Math.sin(t * Math.PI) ** 0.8 * r * 0.085; p.lineTo(c.hx + Math.cos(a) * (R - w), c.hy + Math.sin(a) * (R - w) * 0.97); }
  p.closePath(); g.fillStyle = css(VENOM_GLOSS, 0.93); g.fill(p);
  const d = a0 + 0.86; g.beginPath(); g.ellipse(c.hx + Math.cos(d) * R, c.hy + Math.sin(d) * R * 0.97, r * 0.075, r * 0.055, d + Math.PI / 2, 0, TAU); g.fill();
}

/** Cuộn chuột: trụ xoắn ốc. Mỗi vành là một nét tròn đầu ôm nửa trước, trôi theo chiều lăn; ra khỏi mép trên thì khuất sau đầu, tới đất thì tan. */
function coil(g: C2, c: VenomPet, s: number): void {
  const t = c.twist; if (t < 0.05) return;
  const n = clamp(c.arms.length, 5, 7), y0 = c.hy + 6 * s, y1 = c.ground - 2 * s, off = (((c.orbit * n) % 1) + 1) % 1;
  for (let i = n - 1; i >= 0; i--) {
    const b = (i + off) / n, k = smooth(0, 0.7, t * 1.7 - (1 - b) * 0.7) * smooth(1, 0.86, b); if (k < 0.04) continue; // quấn dần từ dưới lên
    const R = (9.5 + 14.5 * b ** 0.9) * s * (0.8 + 0.2 * k), y = y0 + (y1 - y0) * b, w = (4.6 + 3.4 * b) * s * k, x = c.x + (c.hx - c.x) * (1 - b) * 0.6 + Math.sin(c.time * 3 - b * 5) * 0.8 * s;
    const arc = (r: number, dy: number, q0: number, q1: number) => { const p = new Path2D(); for (let j = 0; j <= 12; j++) { const q = q0 + ((q1 - q0) * j) / 12, X = x - Math.cos(q) * r, Y = y + dy + Math.sin(q) * r * 0.26 - Math.cos(q) * 2.4 * s; if (j === 0) p.moveTo(X, Y); else p.lineTo(X, Y); } return p; };
    const band = arc(R, 0, 0.1, Math.PI - 0.1);
    g.strokeStyle = css(VENOM_RIM, 0.5 * k); g.lineWidth = w + 1.5 * Math.sqrt(s); g.stroke(band); g.strokeStyle = css(INK); g.lineWidth = w; g.stroke(band);
    g.strokeStyle = css(COAL, 0.8 * k); g.lineWidth = w * 0.42; g.stroke(arc(R, -w * 0.16, 0.3, 2.3)); g.strokeStyle = css(VENOM_GLOSS, 0.85 * k); g.lineWidth = w * 0.15; g.stroke(arc(R, -w * 0.24, 0.45, 1.5));
  }
}

/** vòng chờ: tám giọt nhớt nối đuôi nhau trên đầu, giọt dẫn đầu to nhất */
function beads(g: C2, c: VenomPet, s: number, light: Rgb): void {
  const k = c.halo; if (k < 0.03) return;
  const x = c.hx, y = c.hy - 37 * s, p = new Path2D(), top = new Path2D(), lead = c.orbit * 1.15;
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU - Math.PI / 2, t = (((lead - i / 8) % 1) + 1) % 1, r = (1.1 + 2.1 * (1 - t) ** 1.6) * s * k, X = x + Math.cos(a) * 9.5 * s * k, Y = y + Math.sin(a) * 9.5 * s * k; p.moveTo(X + r, Y); p.arc(X, Y, r, 0, TAU); if (t < 0.5) { const q = r * 0.55 * (1 - 2 * t); top.moveTo(X + q, Y); top.arc(X, Y, q, 0, TAU); } }
  g.strokeStyle = css(VENOM_RIM, 0.8 * k); g.lineWidth = 1.5 * s; g.stroke(p); g.fillStyle = css(INK); g.fill(p); g.fillStyle = css(light, k); g.fill(top);
}

/** đuôi tua cuộn: chĩa ngược hướng mặt nên nhìn là biết đang quay đi đâu */
const EX = new Float32Array(NODES), EY = new Float32Array(NODES);
function tail(g: C2, c: VenomPet, s: number, bare = false): void {
  const k = (1 - c.twist) * (1 - 0.7 * c.melt) * (1 - c.stretch);
  if (k < 0.1) return;
  const fx = Math.cos(c.yaw), fy = Math.sin(c.yaw), calm = c.frame!.calm ? 0.2 : 1, dx = -fx - 0.55 * fy * c.side, dy = -0.45 * fy - 0.12, a = Math.atan2(dy, dx), turn = dx >= 0 ? -1 : 1, seg = 2.25 * s * k;
  let x = c.x - (fx * 8 + fy * c.side * 6) * s, y = c.y + (6 - fy * 3) * s;
  for (let i = 0; i < NODES; i++) { EX[i] = x; EY[i] = y; const u = i / N1, o = a + turn * 2.3 * u * u + Math.sin(c.time * 3.4 - u * 4) * 0.5 * u * calm; x += Math.cos(o) * seg; y += Math.sin(o) * seg; }
  const p = taper(EX, EY, 4.6 * s, 2.1 * s);
  if (!bare) { g.strokeStyle = css(VENOM_RIM, 0.72); g.lineWidth = 1.7 * Math.sqrt(s); g.stroke(p); }
  g.fillStyle = css(INK); g.fill(p); g.beginPath(); g.arc(EX[0]!, EY[0]!, 4.6 * s, 0, TAU); g.fill();
  if (bare) return;
  g.beginPath(); for (let i = 2; i < NODES - 4; i++) g.lineTo(EX[i]! + LX * 2 * s, EY[i]! + LY * 2 * s); g.strokeStyle = css(VENOM_GLOSS, 0.7); g.lineWidth = 1.1 * s; g.stroke();
}

/** hai "tai" tròn mũm trên đỉnh đầu, xoay theo đầu nên nhìn là biết đang quay hướng nào */
function ears(blob: Blob, c: VenomPet, s: number): void {
  const k = 1 - c.stretch;
  for (const q of [-1, 1]) {
    c.onHead(-0.05, q * 0.6, 0.66, A); c.onHead(-0.16 - 0.3 * c.spike, q * (0.9 + 0.05 * Math.sin(c.time * 2.3 + q)), 1.12 + 0.06 * Math.sin(c.time * 3.1 + q * 2), B);
    blob.add(A.x, A.y, 6 * s, A.x + (B.x - A.x) * k, A.y + (B.y - A.y) * k, 4.2 * s, 2.2 * s);
  }
}

/** lưới tơ gãy khúc giữa các sợi đang quấn, như mạng nhớt kéo căng; toạ độ của bộ mô phỏng sợi */
function net(g: C2, c: VenomPet, color: string): void {
  const held = c.goo.strands.filter((t) => t.on && t.kind === "reach" && t.state !== "recoil");
  if (held.length < 2) return;
  g.beginPath();
  for (let n = 0; n + 1 < held.length; n++) {
    const a = held[n]!.pts, b = held[n + 1]!.pts;
    for (const i of [2, 5, 7]) {
      const j = Math.min(VENOM_POINTS - 1, i + 1 + (n % 2)), ax = a[2 * i]!, ay = a[2 * i + 1]!, bx = b[2 * j]!, by = b[2 * j + 1]!, len = Math.hypot(bx - ax, by - ay);
      if (len < 4 || len > 60) continue;
      const jag = Math.sin(n * 5.3 + i * 2.7 + c.time * 1.3) * Math.min(5, len * 0.22), nx = -(by - ay) / len, ny = (bx - ax) / len;
      g.moveTo(ax, ay); g.lineTo(ax + (bx - ax) * 0.34 + nx * jag, ay + (by - ay) * 0.34 + ny * jag); g.lineTo(ax + (bx - ax) * 0.68 - nx * jag * 0.6, ay + (by - ay) * 0.68 - ny * jag * 0.6); g.lineTo(bx, by);
    }
  }
  g.strokeStyle = color; g.lineWidth = 0.9; g.stroke();
}

/** khung vừa khít mọi thứ thuộc lớp da (tua, sợi, thân, giọt): phủ sáng càng ít điểm ảnh càng nhẹ */
const BOX = { x: 0, y: 0, w: 0, h: 0 };
function bounds(c: VenomPet, s: number, strands: boolean): typeof BOX {
  let x0 = c.x - 34 * s, x1 = c.x + 34 * s, y0 = c.hy - 30 * s, y1 = c.ground + 6 * s;
  const add = (x: number, y: number, r: number) => { if (x - r < x0) x0 = x - r; if (x + r > x1) x1 = x + r; if (y - r < y0) y0 = y - r; if (y + r > y1) y1 = y + r; };
  for (let i = 0; i < c.arms.length; i++) for (let k = 2; k < NODES; k++) add(QX[i]![k]!, QY[i]![k]!, GIRTH[i]![k]! + 3 * s);
  if (strands) {
    for (const t of c.goo.strands) if (t.on) { for (let i = 0; i < VENOM_POINTS; i++) add(t.pts[2 * i]! * s, t.pts[2 * i + 1]! * s, 7 * s); for (let i = 0; i < t.coilN; i++) add(t.coil[2 * i]! * s, t.coil[2 * i + 1]! * s, 4 * s); }
    if (c.goo.knot.r > 0) add(c.goo.knot.x * s, c.goo.knot.y * s, c.goo.knot.r * 1.5 * s);
    for (const k of c.goo.spikes) if (k.on) add(k.tx * s, k.ty * s, 3 * s);
  }
  for (const d of c.drops) if (d.on) add(d.x, d.y, d.r + 2 * s);
  BOX.x = x0; BOX.y = y0; BOX.w = x1 - x0; BOX.h = y1 - y0;
  return BOX;
}

/** Vẽ ở hệ toạ độ màn hình; người gọi đã dịch gốc và xóa khung cũ. */
export function drawVenomPet(g: C2, c: VenomPet, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = c.s, q = o.detail ?? 2, { light, deep } = SYMBI_ENERGY[o.energy], melt = c.melt, r = c.r;
  dye(o.skin ?? VENOM_BLACK);
  // da sơn mài: chỉ ở mức vẽ đủ, máy đuối thì vẽ phẳng như cũ
  const gloss = q > 1 && canWet();
  g.save(); g.lineCap = "round"; g.lineJoin = "round";
  shadow(g, c.x + 3 * s, c.ground + 5 * s, 40 * s, 1 + c.stretch * 0.35 + 0.12 * melt, 0.36);
  for (const o of c.rings) if (o.on) ticks(g, o.x, o.y, o.age / (o.big ? 0.6 : 0.34), s, o.big, INK, VENOM_GLOSS);

  cone(c); c.arms.forEach((a, i) => { girth(GIRTH[i]!, a, c, s); flex(c, i, s); });
  const skull = (blob: Blob) => { for (const [f0, u0, r0, f1, u1, r1, m] of SKULL) { c.onHead(f0, 0, u0, A); c.onHead(f1, 0, u1, B); blob.add(A.x, A.y, r0 * r, B.x, B.y, r1 * r, (m + 0.3 * c.stretch) * r); } if (c.jaw > 0.02) { c.onHead(0.2, 0, -0.45, A); c.onHead(0.5 - 0.1 * c.jaw, 0, -0.62 - 0.95 * c.jaw, B); blob.add(A.x, A.y, 0.62 * r, B.x, B.y, (0.4 - 0.06 * c.jaw) * r, 0.2 * r); } };
  // thân + đầu + gốc tua: một khối liền
  const blob = trunk; blob.begin(c.x, c.y - 4 * s, 1.86 * s);
  const wx = (1.8 * (1 - c.stretch) + 19 * melt + 7 * Math.max(0, c.squash)) * s, rt = (13 - 4 * melt - 5 * c.stretch) * s * (1 - 0.5 * c.squash), low = c.y + (2 - 2 * c.stretch) * s;
  blob.add(c.x - wx, low, rt, c.x + wx, low, rt, 0.1);
  blob.add(c.x, c.y, 10 * s, c.hx, c.hy, r * 0.6, 6 * s);
  if (c.stretch > 0.05) { const k = c.stretch, dx = c.x - c.hx, dy = c.y - c.hy, l = Math.hypot(dx, dy) || 1; blob.add(c.x, c.y, 9 * s, c.x + (dx / l) * 27 * s * k, c.y + (dy / l) * 27 * s * k, 3 * s, 4 * s); }
  if (melt > 0.05) blob.add(c.x - 31 * s * melt, c.ground - 3 * s, 3.4 * s * melt, c.x + 31 * s * melt, c.ground - 3 * s, 3.4 * s * melt, 9 * s);
  if (c.twist > 0.05) blob.add(c.hx, c.hy + 8 * s, 9 * s * c.twist, c.x, c.ground - 12 * s, 15 * s * c.twist, 5 * s);
  // khối thịt trườn dưới da: viền thân gồ lên rồi lặn
  if (q > 0 && !f.calm && c.twist < 0.3 && c.stretch < 0.5) {
    for (let i = 0; i < 2; i++) {
      const a = c.time * (0.8 + 0.25 * i) * (i % 2 ? -1 : 1) + i * 3.1, p = 0.5 + 0.5 * Math.sin(c.time * 3.1 + i * 1.7), x = c.x + Math.cos(a) * (wx + rt * 0.6), y = low + Math.sin(a) * rt * 0.6, R = (2.6 + 1.8 * p) * s;
      blob.add(x, y, R, x, y, R, 4.5 * s);
    }
  }
  skull(blob); ears(blob, c, s);
  c.arms.forEach((_, i) => { const W = GIRTH[i]!, X = QX[i]!, Y = QY[i]!; let k = 0, left = 13 * s, l = 1; while (k < 4 && left > (l = Math.hypot(X[k + 1]! - X[k]!, Y[k + 1]! - Y[k]!) || 1)) { left -= l; k++; } const e = k < 4 ? left / l : 0; blob.add(X[0]!, Y[0]!, W[0]!, X[k]! + (X[k + 1]! - X[k]!) * e, Y[k]! + (Y[k + 1]! - Y[k]!) * e, W[k]! + (W[k + 1]! - W[k]!) * e, 4.5 * s); });
  const body = outline(blob), limbs = c.arms.map((_, i) => { const W = GIRTH[i]!; return ribbon(QX[i]!, QY[i]!, 0, N1, (u) => W[Math.round(u * N1)]!); }), drops = new Path2D();
  // máy yếu: bớt nửa số giọt, bỏ lớp bóng phụ
  for (let i = 0; i < c.drops.length; i += q < 2 ? 2 : 1) { const d = c.drops[i]!; if (!d.on) continue; drops.moveTo(d.x + d.r, d.y); drops.arc(d.x, d.y, d.r, 0, TAU); }

  // viền sáng mảnh nằm dưới cùng: tách khỏi nền tối, không thấy trên nền sáng
  const away = smooth(0.05, 0.6, -Math.sin(c.yaw));
  g.strokeStyle = css(VENOM_RIM, 0.72); g.lineWidth = 1.7 * Math.sqrt(s); g.stroke(body); limbs.forEach((p, i) => { g.lineWidth = 1.7 * Math.sqrt(s) * Math.min(1, c.arms[i]!.w * 2.2); g.stroke(p); }); g.lineWidth = 1; g.stroke(drops);
  g.fillStyle = css(INK); g.fill(drops);
  /** chùm sợi nhỏ vẽ bằng đúng nét của đảo: cùng màu da, cùng bóng hai lớp, vòng quấn và khối nhớt ôm con trỏ */
  const strands = () => {
    g.save(); g.scale(s, s);
    // viền xám mảnh như tua to: sợi vẫn tách khỏi nền tối
    g.strokeStyle = css(VENOM_RIM, 0.62);
    for (const t of c.goo.strands) { if (!t.on) continue; const p = t.pts; g.lineWidth = 2 * t.rad[VENOM_POINTS >> 1]! + 1.5 / Math.sqrt(s); g.beginPath(); g.moveTo(p[0]!, p[1]!); for (let i = 1; i < VENOM_POINTS; i++) g.lineTo(p[2 * i]!, p[2 * i + 1]!); g.stroke(); }
    drawVenom(g, c.goo, css(INK), q > 0 ? css(VENOM_GLOSS) : ""); net(g, c, css(INK)); g.restore();
  };
  // đang phóng sợi quấn thì sợi vẽ riêng ở trên, có bóng của nó; không tô thêm lần nữa vào lớp da
  const roping = c.goo.strands.some((t) => t.on && t.kind === "reach");
  if (gloss) {
    // cả khối một lớp da: thân, tua, sợi nhỏ, màng, giọt tan vào nhau
    const box = bounds(c, s, !roping);
    wet(g, box.x, box.y, box.w, box.h, s, (m) => {
      m.fillStyle = css(INK); m.fill(drops); webs(m, c, GIRTH, s, INK, false);
      if (away <= 0.4) tail(m, c, s, true);
      limbs.forEach((p) => { m.fillStyle = css(INK); m.fill(p); }); for (let i = 0; i < limbs.length; i++) fibres(m, c, i, s, INK);
      if (!roping) { m.save(); m.scale(s, s); drawVenom(m, c.goo, css(INK), ""); m.restore(); }
      m.fillStyle = css(INK); m.fill(body);
    });
    // tua đang quấn, đang quật và sợi quấn: thêm vệt bóng riêng để từng sợi không dính thành một cục
    c.arms.forEach((a, i) => { const busy = a.strike >= 0 && a.late <= 0 ? 1 : a.hold; if (busy > 0.15) sheen(g, QX[i]!, QY[i]!, GIRTH[i]!, Math.min(1, busy), true); });
    if (roping) strands();
  } else {
  // quay lưng thì đuôi ở phía người xem, còn lại nấp sau thân
  if (away <= 0.4) tail(g, c, s);
  if (q > 0) webs(g, c, GIRTH, s, INK);
  const arm = (i: number) => { const a = c.arms[i]!; g.fillStyle = css(INK); g.fill(limbs[i]!); if (q > 0 && a.w > 0.12) sheen(g, QX[i]!, QY[i]!, GIRTH[i]!, Math.min(1, a.w * 1.3) * (1 - c.stretch * (i % 2 ? 0.75 : 0.25)), q > 1); if (q > 1) fibres(g, c, i, s, INK); };
  const front = c.stretch > 0.5; if (!front) for (let i = 0; i < limbs.length; i++) arm(i);
  strands();
  { const m = g.createRadialGradient(c.x - 7 * s, c.y - 5 * s, s, c.x, c.y + 2 * s, 24 * s); const q = 1 - smooth(0, 0.6, c.stretch); m.addColorStop(0, css(lift(INK, 0.12 * q))); m.addColorStop(0.7, css(lift(INK, 0.022 * q))); m.addColorStop(1, css(INK)); g.fillStyle = m; g.fill(body); }
  // một đốm bóng tròn trên bụng, không vẽ cung dài để khỏi trông như thêm mắt
  if (c.stretch < 0.6) { const k = (1 - c.twist) * (1 - c.stretch); g.fillStyle = css(VENOM_GLOSS, 0.5 * k); g.beginPath(); g.ellipse(c.x - 7.5 * s, c.y + 1.5 * s, 3.4 * s, 1.7 * s, -0.85, 0, TAU); g.fill(); g.beginPath(); g.arc(c.x - 9.2 * s, c.y + 6.4 * s, 0.9 * s, 0, TAU); g.fill(); }
  if (front) for (let i = 0; i < limbs.length; i++) arm(i);
  }
  coil(g, c, s);
  beads(g, c, s, light);

  // đầu nằm trên các tua
  dome.begin(c.hx, c.hy + 5 * s, 1.52 * s); skull(dome); ears(dome, c, s);
  const head = outline(dome);
  if (gloss) {
    // đầu là một lớp da riêng nằm trên, viền sáng của nó tách đầu khỏi thân; thêm đốm loá cho mắt nhìn
    const R = c.r * 1.9;
    wet(g, c.hx - R, c.hy - R, 2 * R, 2 * R, s, (m) => { m.fillStyle = css(INK); m.fill(head); });
    // vệt đèn hộp cong trên trán (quầng mờ rồi vạch sáng) và một đốm loá
    g.strokeStyle = css(VENOM_GLOSS); g.beginPath(); g.arc(c.hx, c.hy + r * 0.04, r * 0.76, 3.55, 4.55); g.globalAlpha = 0.2; g.lineWidth = r * 0.2; g.stroke(); g.globalAlpha = 0.85; g.lineWidth = r * 0.065; g.stroke(); g.globalAlpha = 1;
    g.fillStyle = css(VENOM_GLOSS, 0.95); g.beginPath(); g.ellipse(c.hx + r * 0.1, c.hy - r * 0.79, r * 0.085, r * 0.055, 0.15, 0, TAU); g.fill();
  } else shine(g, c, head);
  { g.save(); g.clip(head); eyes(g, c, light, deep, q); g.restore(); maw(g, c); }
  if (away > 0.4) { if (gloss) { const R = 42 * s; wet(g, c.x - R, c.y - R, 2 * R, 2 * R, s, (m) => tail(m, c, s, true)); } else tail(g, c, s); }
  if (c.happy > 0.05 && f.act === "purr") shakes(g, c.x, c.y - 8 * s, 56 * s, s, c.time, c.happy, INK, VENOM_GLOSS);
  if (c.jaw > 0.1 && f.act === "roar") { // sóng âm phía trước miệng
    const d = Math.PI / 2 - c.side * (Math.PI / 2 - 0.3), p = new Path2D();
    for (let i = 0; i < 2; i++) { const R = (52 + i * 7 + ((f.at * 26) % 7)) * s, h = 0.34 - i * 0.03; p.moveTo(c.hx + Math.cos(d - h) * R, c.hy + Math.sin(d - h) * R); p.arc(c.hx, c.hy, R, d - h, d + h); }
    g.strokeStyle = css(VENOM_GLOSS, 0.7 * c.jaw); g.lineWidth = 4 * s; g.stroke(p); g.strokeStyle = css(INK, c.jaw); g.lineWidth = 2 * s; g.stroke(p);
  }
  g.restore();
  if (o.bones) bones(g, c, light, deep);
}

/** khung xương và vận tốc: cho khung thử trong Cài đặt */
function bones(g: C2, c: VenomPet, light: Rgb, deep: Rgb): void {
  const f = c.frame!;
  g.lineWidth = 1; g.strokeStyle = css(light, 0.9); g.fillStyle = css(deep);
  for (const t of c.arms) {
    g.beginPath(); for (let i = 0; i < NODES; i++) g.lineTo(t.px[i]!, t.py[i]!); g.stroke();
    for (let i = 0; i < NODES; i++) { g.beginPath(); g.arc(t.px[i]!, t.py[i]!, 1.5, 0, TAU); g.fill(); }
  }
  g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(c.x + f.vx * 0.12, c.y + f.vy * 0.12); g.strokeStyle = css(deep); g.lineWidth = 2; g.stroke();
}
