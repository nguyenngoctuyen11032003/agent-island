// Vẽ Umbra bằng nét mực: một khối đen tuyền liền viền (metaball) cộng các chi thuôn, rồi đặt lên những mảng bóng có hình hẳn hoi.
// Mọi vệt sáng tính từ một nguồn sáng ở trên-trái nên trượt trên da khi tua cuộn hay đầu quay; viền xám mảnh tách khỏi nền tối.
import { Blob } from "../../core/symbi/blob";
import { SYMBI_ENERGY, VENOM_BLACK, VENOM_FACET, VENOM_GLOSS, VENOM_MAW, VENOM_RIM, type Rgb } from "../../core/symbi/types";
import { NODES, type Arm, type V3, type VenomPet } from "../../core/symbi/venom-pet";
import { lick, limb, mark, sliver } from "./ink";
import { css, outline, ribbon, shakes, TAU, ticks, type C2, type DrawOptions } from "./kit";

const trunk = new Blob(66), dome = new Blob(44), RAD = Math.PI / 180, N1 = NODES - 1;
const A: V3 = { x: 0, y: 0, z: 0 }, B: V3 = { ...A }, C: V3 = { ...A }, O: V3 = { ...A };
/** hướng tới nguồn sáng trên màn hình */
const LX = -0.55, LY = -0.835;
/** khối đầu: từ (trước, lên, bán kính) tới (trước, lên, bán kính), độ chảy */
const SKULL: readonly (readonly [number, number, number, number, number, number, number])[] = [
  [-0.12, 0.1, 0.9, 0.08, 0.06, 0.95, 0.1], [0.2, -0.12, 0.84, 0.5, -0.5, 0.48, 0.2],
];
/** lọn trên đỉnh đầu: gốc, bụng, ngọn (trước, sang bên, lên) và nửa bề rộng; bay ngược ra sau */
const CREST: readonly (readonly [number, number, number, number, number, number, number, number, number, number])[] = [
  [0, 0.15, 0.72, -0.22, 0.2, 1.72, -1.62, 0.2, 1.52, 0.42], [0.56, -0.36, 0.6, 0.72, -0.46, 1.5, -0.24, -0.5, 1.78, 0.27], [-0.5, 0.62, 0.42, -1, 0.7, 0.86, -1.72, 0.7, 0.5, 0.26],
];
const NEUTRAL = { light: [255, 255, 255] as Rgb, deep: [222, 222, 222] as Rgb };

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

/** nửa bề dày tại từng đốt của từng chi, tính một lần mỗi khung */
const GIRTH = Array.from({ length: 14 }, () => new Float32Array(NODES));
/** độ mở của lỗ màng từng tua */
const HOLE = new Float32Array(14), RIFT = new Float32Array(NODES);
/** Tua: loe ở gốc cho liền thân, phồng quanh lỗ màng, ngọn đọng thành giọt; dựng gai hay lúc chạy thì ngọn nhọn. Chân: đùi dày, cổ chân thắt, bàn loe. Gợn cơ chạy từ gốc ra ngọn. */
function girth(W: Float32Array, a: Arm, c: VenomPet, s: number, n: number): void {
  const w = a.thick * s * a.w, t = c.time * 2.3 + a.phase, k = c.frame!.calm ? 0.06 : 0.22, rp = c.ripple, run = smooth(0.1, 0.8, c.stretch), sharp = Math.max(run, 0.85 * c.spike), q = a.lash, leg = a.leg && !run ? 1 : a.leg ? 1 - run : 0;
  const open = q && q.eye[1] ? (1 - run) * (1 - Math.max(a.hold, a.strike >= 0 ? 1 : 0)) * smooth(0.55, 0.9, a.w) * (1 - 0.6 * c.melt) * (1 - 0.85 * c.spike) * (1 - c.twist) : 0; HOLE[n] = open;
  for (let i = 0; i < NODES; i++) {
    const u = i / N1, x = (u - rp) / 0.13; let v = 0.05 + 0.95 * (1 - u) ** (q ? 1.02 + 0.2 * sharp : 0.88 + 0.35 * sharp) + 0.3 * Math.exp(-u * 11);
    if (q) { const b = (u - 0.97) / 0.055, e = open ? (u - q.eye[0]) / (q.eye[1] * 1.15) : 9; v += (1 - sharp) * ((1.5 * s) / Math.max(w, 1)) * Math.exp(-b * b) + open * q.eye[2] * 0.62 * Math.exp(-e * e) + 0.12 * (1 - sharp) * Math.sin(u * Math.PI); }
    if (leg > 0) { const f = u < 0.8 ? 1.12 - 0.86 * smooth(0, 0.86, u) + 0.12 * Math.exp(-(((u - 0.36) / 0.16) ** 2)) : 0.27 + 0.1 * Math.sin(((u - 0.8) / 0.2) * Math.PI) - 0.13 * ((u - 0.8) / 0.2); v = lerp(v, f, leg); }
    W[i] = w * v * (1 + k * Math.sin(t - u * 7) * u * (1 - u)) * (1 + (rp >= -0.2 ? 0.36 * Math.exp(-x * x) * (1 - u) : 0));
  }
}

const hx = new Float32Array(NODES), hy = new Float32Array(NODES), hw = new Float32Array(NODES), dl = new Float32Array(NODES), nx = new Float32Array(NODES), ny = new Float32Array(NODES), show = new Float32Array(NODES);
/** một dải trên da của chi, từ đốt `from` tới `to`: lệch `off` bề dày về phía sáng (âm = phía khuất) */
function streak(p: Path2D, a: Arm, W: Float32Array, from: number, to: number, off: number, wide: number, least: number, lo: number, hi: number): void {
  const n = to - from + 1;
  for (let j = 0; j < n; j++) { const i = from + j, r = W[i]!, d = dl[i]!, z = RIFT[i]!, o = r * off * clamp(d * 1.8, -1, 1); hx[j] = a.px[i]! + nx[i]! * o; hy[j] = a.py[i]! + ny[i]! * o; hw[j] = (r * wide + least) * smooth(lo, hi, Math.abs(d)) * Math.sin(Math.PI * (j / (n - 1)) ** 0.75) * show[i]! * (1 - z); }
  sliver(p, hx, hy, hw, n);
}
/** Da bóng của một chi: mảng khuất hắt sáng, nét phản quang mảnh ở mép dưới, rồi nét trắng thuôn chạy dọc sống lưng. */
function gloss(g: C2, a: Arm, W: Float32Array, k: number, c: VenomPet, q: number, open: number): void {
  // bóng chỉ hiện từ chỗ tua rời thân
  const { px, py } = a, run = c.stretch, from0 = a.leg && run < 0.5 ? -0.16 : Math.min(0.34, 0.1 + 0.16 * run), least = 0.26 * Math.sqrt(c.s);
  for (let i = 0; i < NODES; i++) { const p = Math.max(0, i - 1), q = Math.min(N1, i + 1), dx = px[q]! - px[p]!, dy = py[q]! - py[p]!, l = Math.hypot(dx, dy) || 1; nx[i] = -dy / l; ny[i] = dx / l; dl[i] = nx[i]! * LX + ny[i]! * LY; const e = open && a.lash ? Math.abs(i / N1 - a.lash.eye[0]) / a.lash.eye[1] : 9; RIFT[i] = Math.min(1, open * 3) * (1 - smooth(1.15, 1.8, e)); show[i] = smooth(from0, from0 + 0.2 + 0.2 * run, i / N1); }
  if (q > 1 && run < 0.7) { const p = new Path2D(); streak(p, a, W, 0, 13, 0.24, 0.42, 0, 0.1, 0.8); g.fillStyle = css(VENOM_FACET, 0.85 * k * (1 - run / 0.7)); g.fill(p); const e = new Path2D(); streak(e, a, W, 2, 12, -0.66, 0.05, least * 0.8, 0.2, 0.8); g.fillStyle = css(VENOM_GLOSS, 0.34 * k * (1 - run / 0.7)); g.fill(e); }
  const p = new Path2D(); streak(p, a, W, 1, 12, 0.52, 0.1, least, 0.18, 0.75); g.fillStyle = css(VENOM_GLOSS, 0.9 * k); g.fill(p);
}

/** bàn chân: vũng nhớt dẹt với ba ngón tròn, hướng theo ngón */
function paw(p: Path2D, a: Arm, s: number, k: number, flat: number): void {
  const i = 12, x = a.px[i]!, y = a.py[i]!, d = a.px[N1]! >= x ? 1 : -1; if (k < 0.05) return;
  const long = (6 + 4 * flat) * s * k, h = 2.1 * s * k; p.moveTo(x + d * 1.2 * s * k + long, y + 0.6 * s); p.ellipse(x + d * 1.2 * s * k, y + 0.6 * s, long, h, 0, 0, TAU, true); // cùng chiều với thân chi, kẻo chỗ chồng nhau bị thủng
  for (let t = 0; t < 3; t++) { const f = [1, 0.45, -0.8][t]!, x1 = x + d * (1.2 * s * k + f * long * 0.86), y1 = y + [0.5, 1.9, 0.6][t]! * s, r = [1.75, 1.6, 1.4][t]! * s * k; p.moveTo(x1 + r, y1); p.arc(x1, y1, r, 0, TAU, true); }
}

/** điểm trên mặt theo góc (sang bên, lên); khuất ra sau thì ép về mép đầu cho mắt mỏng dần chứ không cụt */
function onFace(c: VenomPet, az: number, el: number, out: V3, k = 1): V3 {
  const ce = Math.cos(el);
  c.onHead(0.07 + 0.99 * k * ce * Math.cos(az), 0.97 * k * ce * Math.sin(az), 0.99 * k * Math.sin(el), out);
  if (out.z < 0) { c.onHead(0.07, 0, 0, O); const dx = out.x - O.x, dy = out.y - O.y, l = Math.hypot(dx, dy) || 1, R = c.r * 0.99; out.x = O.x + (dx / l) * R; out.y = O.y + (dy / l) * R; }
  return out;
}

/** mắt hình lá: khoé trong thấp, ngọn ngoài hất cao, bụng lá phình xuống má. Lấy mẫu sẵn: 0..E là mép trên, E..2E là mép dưới. */
const E = 9, EYE = ((): readonly (readonly [number, number])[] => {
  const cub = (t: number, a: number, b: number, c: number, d: number) => { const v = 1 - t; return v * v * v * a + 3 * v * v * t * b + 3 * v * t * t * c + t * t * t * d; };
  return Array.from({ length: 2 * E }, (_, i) => (i <= E ? [cub(i / E, 8, 17, 34, 56), cub(i / E, -13, 6, 18, 35)] : [cub((i - E) / E, 56, 74, 54, 8), cub((i - E) / E, 35, 6, -24, -13)]) as [number, number]);
})();
const arcX = new Float32Array(16), arcY = new Float32Array(16), arcH = new Float32Array(16);
const eyeX = new Float32Array(2 * E), eyeY = new Float32Array(2 * E);
function eyes(g: C2, c: VenomPet, light: Rgb, deep: Rgb, detail: number): void {
  const s = c.r / 20, o = c.open, happy = smooth(0.15, 0.85, c.happy), doze = c.melt * (1 - smooth(0, 0.35, o));
  for (const q of [-1, 1]) {
    onFace(c, q * 38 * RAD, 4 * RAD, C); c.onHead(0.76, q * 0.64, 0.05, A);
    const seen = smooth(-0.3, 0.1, A.z);
    if (seen <= 0) continue;
    if (c.dizzy > 0.5) {
      g.strokeStyle = css(light, seen); g.lineWidth = 1.8 * s; g.lineCap = "round"; g.beginPath();
      const flat = clamp(0.35 + A.z, 0.35, 1);
      for (let i = 0; i <= 22; i++) { const a = i * 0.55 + c.time * 7 * q, r = (0.3 + i * 0.3) * s; g.lineTo(C.x + Math.cos(a) * r * flat, C.y + Math.sin(a) * r); } g.stroke();
      continue;
    }
    // nhắm: ép về đường nối hai khoé (ngủ thì võng xuống); vui: cả lá uốn thành vành trăng úp
    const n = EYE.length, big = 1 + 0.1 * c.jaw * (1 - c.angry), p = new Path2D();
    for (let i = 0; i < n; i++) {
      const [a0, e0] = EYE[i]!, line = -9 + (a0 - 8) * 0.55, up = i > 0 && i < E, lid = up ? 1 - 0.28 * c.angry : 1; let az = 38 + (a0 - 38) * big, e = line + (e0 - line) * (0.09 + 0.91 * o) * lid * big;
      if (doze > 0) { const t = i <= E ? i / E : 2 - i / E; e += (-2 - 9 * Math.sin(t * Math.PI) + (i <= E ? 2.1 : -2.1) * Math.sin(t * Math.PI) - e) * doze; }
      if (happy > 0) { const t = i <= E ? i / E : 2 - i / E, hump = Math.sin(t * Math.PI) ** 0.8, w = 5.2 * Math.sin(Math.PI * clamp(t, 0.02, 0.98)) ** 0.5; az += (13 + 52 * t - az) * happy; e += (-8 + 22 * hump + (i <= E ? w : -w) - e) * happy; }
      onFace(c, q * az * RAD, e * RAD, B); eyeX[i] = B.x; eyeY[i] = B.y;
    }
    // hai khoé nhọn, hai mép trơn
    p.moveTo(eyeX[0]!, eyeY[0]!); for (const [from, to] of [[1, E], [E + 1, n]] as const) { for (let i = from; i < to - 1; i++) p.quadraticCurveTo(eyeX[i]!, eyeY[i]!, (eyeX[i]! + eyeX[i + 1]!) / 2, (eyeY[i]! + eyeY[i + 1]!) / 2); const z = to === n ? 0 : E; p.quadraticCurveTo(eyeX[to - 1]!, eyeY[to - 1]!, eyeX[z]!, eyeY[z]!); }
    p.closePath();
    if (detail > 0 && c.glow > 0.05) { g.strokeStyle = css(deep, 0.3 * c.glow * seen); g.lineWidth = 3 * s; g.lineJoin = "round"; g.stroke(p); }
    const m = g.createLinearGradient(eyeX[0]!, eyeY[0]!, eyeX[E]!, eyeY[E]!); m.addColorStop(0, css(light, seen)); m.addColorStop(0.7, css(light, seen)); m.addColorStop(1, css(deep, seen)); g.fillStyle = m; g.fill(p);
  }
}

/** miệng cười toác tới mang tai, răng nhọn hai hàm cài vào nhau; há to thì lộ họng đen và lưỡi. */
const M = 14, UX = new Float32Array(M + 1), UY = new Float32Array(M + 1), DX = new Float32Array(M + 1), DY = new Float32Array(M + 1), TX = new Float32Array(NODES), TY = new Float32Array(NODES);
function maw(g: C2, c: VenomPet, head: Path2D): void {
  const s = c.r / 20; c.onHead(0.88, 0, -0.45, A); // quay lưng thì không thấy miệng
  const seen = smooth(-0.25, 0.2, A.z), glad = smooth(0.3, 0.8, c.happy), m = c.jaw * seen * (1 - 0.95 * glad);
  if (glad > 0.02 && seen > 0.02) { // vui: miệng khép, chỉ còn một nét cười
    for (let i = 0; i < 12; i++) { const t = (2 * i) / 11 - 1; onFace(c, t * 46 * RAD, (-37 + 21 * t * t) * RAD, A); arcX[i] = A.x; arcY[i] = A.y; arcH[i] = (0.35 + 0.75 * Math.sqrt(1 - t * t)) * s; }
    const p = new Path2D(); sliver(p, arcX, arcY, arcH, 12); g.fillStyle = css(VENOM_GLOSS, glad * seen); g.fill(p);
  }
  if (m < 0.03) return;
  const wide = 66 + 6 * Math.min(1, m), drop = c.r * (0.2 + 0.86 * m) * smooth(0.02, 0.14, m), p = new Path2D(), lower = new Path2D();
  c.onHead(-0.12 * m, 0, -1, B); c.onHead(0, 0, 0, C); const dl = Math.hypot(B.x - C.x, B.y - C.y) || 1, dx = (B.x - C.x) / dl, dy = (B.y - C.y) / dl; // hàm dưới xoay quanh khớp: hạ xuống và hơi lùi
  for (let i = 0; i <= M; i++) { const t = (2 * i) / M - 1; onFace(c, t * wide * RAD, (-31 + 27 * t * t) * RAD, A); const k = (1 - t * t) ** 0.7 * drop; UX[i] = A.x; UY[i] = A.y; DX[i] = A.x + dx * k; DY[i] = A.y + dy * k; }
  p.moveTo(UX[0]!, UY[0]!); for (let i = 1; i <= M; i++) p.lineTo(UX[i]!, UY[i]!); for (let i = M - 1; i > 0; i--) p.lineTo(DX[i]!, DY[i]!); p.closePath();
  lower.moveTo(UX[0]!, UY[0]!); for (let i = 1; i < M; i++) lower.lineTo(DX[i]!, DY[i]!); lower.lineTo(UX[M]!, UY[M]!);
  g.save(); g.clip(head); g.fillStyle = css(VENOM_MAW); g.fill(p);
  const white = css(VENOM_GLOSS), under = new Path2D(), over = new Path2D(), gape = smooth(0.35, 0.8, m);
  row(under, DX, DY, UX, UY, 9, 0.5, lerp(0.74, 0.34, gape), s); g.fillStyle = white; g.fill(under); g.restore();
  if (c.tongue > 0.03) tongue(g, c, s);
  row(over, UX, UY, DX, DY, 10, 0, lerp(0.86, 0.46, gape), s); g.save(); g.clip(head); g.fillStyle = white; g.fill(over);
  g.strokeStyle = css(VENOM_BLACK); g.lineWidth = 1.1 * s; g.stroke(lower); g.restore();
}
/** một hàm răng: n răng tam giác mọc từ mép (X, Y) về phía mép kia, dài `k` lần khoảng cách hai mép; hai răng nanh dài hơn */
function row(p: Path2D, X: Float32Array, Y: Float32Array, Q: Float32Array, W: Float32Array, n: number, shift: number, k: number, s: number): void {
  const at = (V: Float32Array, u: number) => { const z = clamp(u, 0, 0.9999) * M, j = Math.floor(z); return V[j]! + (V[j + 1]! - V[j]!) * (z - j); };
  for (let i = 0; i < n - (shift ? 1 : 0); i++) {
    const u0 = 0.045 + ((i + shift) / n) * 0.91, u1 = 0.045 + ((i + 1 + shift) / n) * 0.91, um = (u0 + u1) / 2, x = at(X, um), y = at(Y, um), fang = Math.abs(Math.abs(um - 0.5) - 0.17) < 0.05 ? 1.14 : 0.94 + 0.08 * Math.sin(i * 2.7), l = Math.min(1, k * fang), gap = (u1 - u0) * 0.04;
    if (Math.hypot(at(Q, um) - x, at(W, um) - y) < 0.9 * s) continue;
    p.moveTo(at(X, u0 + gap), at(Y, u0 + gap)); p.lineTo(x + (at(Q, um) - x) * l, y + (at(W, um) - y) * l); p.lineTo(at(X, u1 - gap), at(Y, u1 - gap)); p.closePath();
  }
}
/** lưỡi: một xúc tua đen bóng thò khỏi hàm, võng xuống rồi hếch về phía con trỏ, uốn sóng như rắn */
function tongue(g: C2, c: VenomPet, s: number): void {
  const k = c.tongue, mid = M / 2, gap = Math.hypot(DX[mid]! - UX[mid]!, DY[mid]! - UY[mid]!), seg = (44 * s * k + 0.3 * gap) / N1, calm = c.frame!.calm ? 0.3 : 1;
  let x = (UX[mid]! + DX[mid]!) / 2, y = UY[mid]! * 0.66 + DY[mid]! * 0.34; const down = Math.PI / 2 - (Math.PI / 2 - 0.95) * clamp(c.side, -1, 1); let to = c.tongueA - down; to -= TAU * Math.round(to / TAU);
  for (let i = 0; i < NODES; i++) { TX[i] = x; TY[i] = y; const u = i / N1, a = down + to * smooth(0.1, 0.75, u) + Math.sin(c.time * 11 - u * 5) * 0.55 * u * calm; x += Math.cos(a) * seg; y += Math.sin(a) * seg; hw[i] = (3.1 * (1 - u) ** 0.6 * smooth(-0.04, 0.2, u) + 0.5) * s * Math.min(1, 0.4 + k); }
  const p = limb(TX, TY, hw); g.strokeStyle = css(VENOM_GLOSS, 0.6); g.lineWidth = 1.3 * s; g.stroke(p); g.fillStyle = css(VENOM_BLACK); g.fill(p);
  g.fillStyle = css(VENOM_GLOSS, 0.85); g.fill(ribbon(TX, TY, 2, 11, (u) => 0.5 * s * Math.sin(Math.min(1, u * 1.3) * Math.PI), (u) => 1.1 * s * (1 - u)));
}

/** vành sáng cong thuôn hai đầu trên một mặt tròn (rx, ry); fat < 0 dồn bụng về đầu kia */
function crescent(p: Path2D, x: number, y: number, rx: number, ry: number, a0: number, a1: number, w: number, lean = 1): void {
  for (let i = 0; i < 14; i++) { const t = i / 13, a = a0 + (a1 - a0) * t; arcX[i] = x + Math.cos(a) * rx; arcY[i] = y + Math.sin(a) * ry; arcH[i] = Math.sin(Math.PI * t ** lean) ** 1.2 * w + 0.01; }
  sliver(p, arcX, arcY, arcH, 14);
}

/** Đầu: quả cầu đen ướt. Một đốm loá, một vành dài ở đỉnh, nét phản quang mảnh dưới cằm và sau gáy; các lọn có sống sáng riêng. */
function shine(g: C2, c: VenomPet, head: Path2D, s: number, q: number): void {
  const r = c.r, rx = r * (1 + 0.5 * c.squash), ry = r * (1 - 0.5 * c.squash), slide = Math.cos(c.yaw) * 0.22, a0 = Math.atan2(LY, LX) - slide, x = c.hx, y = c.hy;
  g.fillStyle = css(VENOM_BLACK); g.fill(head);
  const nape = c.side >= 0 ? Math.PI : 0, still = 1 - c.stretch;
  if (q > 1) { const f = new Path2D(); crescent(f, x + r * 0.1, y + r * 0.05, rx * 0.84, ry * 0.84, a0 - 0.95, a0 + 1.15, r * 0.1); g.fillStyle = css(VENOM_FACET, 0.9); g.fill(f); }
  if (q > 0) { const e = new Path2D(), w = smooth(0, 0.5, Math.abs(c.side)); crescent(e, x, y, rx * 0.965, ry * 0.965, nape - 1.5, nape + 1.5, r * 0.036 * w); g.fillStyle = css(VENOM_GLOSS, 0.5 * (0.35 + 0.65 * still)); g.fill(e); }
  const p = new Path2D(); crescent(p, x, y, rx * 0.8, ry * 0.8, a0 - 0.62, a0 + 0.42, r * 0.07, 0.8); g.fillStyle = css(VENOM_GLOSS, 0.95); g.fill(p);
  const d = a0 + 0.72; g.beginPath(); g.ellipse(x + Math.cos(d) * rx * 0.8, y + Math.sin(d) * ry * 0.8, r * 0.07, r * 0.05, d + Math.PI / 2, 0, TAU); g.fill();
}

/** các lọn trên đỉnh đầu, lắc theo lò xo; edge: chỉ lấy nét sáng dọc sống */
function crest(p: Path2D, c: VenomPet, edge: boolean): void {
  const r = c.r, t = c.time, calm = c.frame!.calm ? 0.2 : 1, bl = Math.hypot(c.x - c.hx, c.y - c.hy) || 1, bx = ((c.x - c.hx) / bl) * r, by = ((c.y - c.hy) / bl) * r, up = 1 + 0.25 * c.spike - 0.45 * c.melt - 0.3 * c.crouch, run = smooth(0.05, 0.9, c.stretch);
  for (let i = 0; i < 3; i++) {
    const h = CREST[i]!, w = h[9]! * r * (1 - 0.35 * run), o = (i - 1) * 0.62, sway = Math.sin(t * 1.9 + i * 1.7) * 0.07 * calm; c.onHead(h[0]!, h[1]!, h[2]!, A); c.onHead(h[3]!, h[4]!, lerp(0.8, h[5]!, up), B); c.onHead(h[6]!, h[7]!, lerp(0.75, h[8]!, up) + sway, C);
    if (run > 0.01) { const y = o + sway; A.x = lerp(A.x, c.hx + bx * 0.35 - by * o, run); A.y = lerp(A.y, c.hy + by * 0.35 + bx * o, run); B.x = lerp(B.x, c.hx + bx * 1.1 - by * y, run); B.y = lerp(B.y, c.hy + by * 1.1 + bx * y, run); C.x = lerp(C.x, c.hx + bx * 2.1 - by * y * 0.62, run); C.y = lerp(C.y, c.hy + by * 2.1 + bx * y * 0.62, run); }
    B.x += c.hornX * 0.35; B.y += c.hornY * 0.35; C.x += c.hornX; C.y += c.hornY;
    if (!edge) lick(p, A.x, A.y, B.x, B.y, C.x, C.y, w);
    else for (let j = 0; j < 8; j++) { const u = 0.2 + (0.66 * j) / 7, v = 1 - u; arcX[j] = v * v * A.x + 2 * v * u * B.x + u * u * C.x + LX * w * 0.34 * v; arcY[j] = v * v * A.y + 2 * v * u * B.y + u * u * C.y + LY * w * 0.34 * v; arcH[j] = Math.sin((j / 7) * Math.PI) * r * 0.028 + 0.01; if (j === 7) sliver(p, arcX, arcY, arcH, 8); }
  }
}

/** Cuộn chuột: trụ xoắn ốc. Mỗi vành là một nét tròn đầu ôm nửa trước, trôi theo chiều lăn; ra khỏi mép trên thì khuất sau đầu, tới đất thì tan. */
function coil(g: C2, c: VenomPet, s: number): void {
  const t = c.twist; if (t < 0.05) return;
  const n = clamp(c.arms.length, 5, 7), y0 = c.hy + 8 * s, y1 = c.ground - 2 * s, off = (((c.orbit * n) % 1) + 1) % 1;
  for (let i = n - 1; i >= 0; i--) {
    const b = (i + off) / n, k = smooth(0, 0.7, t * 1.7 - (1 - b) * 0.7) * smooth(1, 0.86, b); if (k < 0.04) continue; // quấn dần từ dưới lên
    const R = (11 + 15 * b ** 0.9) * s * (0.8 + 0.2 * k), y = y0 + (y1 - y0) * b, w = (4.8 + 3.4 * b) * s * k, x = c.x + (c.hx - c.x) * (1 - b) * 0.6 + Math.sin(c.time * 3 - b * 5) * 0.8 * s;
    const arc = (r: number, dy: number, q0: number, q1: number) => { const p = new Path2D(); for (let j = 0; j <= 12; j++) { const q = q0 + ((q1 - q0) * j) / 12, X = x - Math.cos(q) * r, Y = y + dy + Math.sin(q) * r * 0.26 - Math.cos(q) * 2.4 * s; if (j === 0) p.moveTo(X, Y); else p.lineTo(X, Y); } return p; };
    const band = arc(R, 0, 0.1, Math.PI - 0.1);
    g.strokeStyle = css(VENOM_RIM, 0.55 * k); g.lineWidth = w + 1.5 * Math.sqrt(s); g.stroke(band); g.strokeStyle = css(VENOM_BLACK); g.lineWidth = w; g.stroke(band);
    const lit = arc(R, -w * 0.22, 0.4, 1.7); g.strokeStyle = css(VENOM_GLOSS, 0.22 * k); g.lineWidth = w * 0.42; g.stroke(lit); g.strokeStyle = css(VENOM_GLOSS, 0.85 * k); g.lineWidth = w * 0.15; g.stroke(lit);
  }
}

/** vòng chờ: tám giọt nhớt nối đuôi nhau trên đầu, giọt dẫn đầu to nhất */
function beads(g: C2, c: VenomPet, s: number, light: Rgb): void {
  const k = c.halo; if (k < 0.03) return;
  const x = c.hx, y = c.hy - 43 * s, p = new Path2D(), top = new Path2D(), lead = c.orbit * 1.15;
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU - Math.PI / 2, t = (((lead - i / 8) % 1) + 1) % 1, r = (1.1 + 2.1 * (1 - t) ** 1.6) * s * k, X = x + Math.cos(a) * 9.5 * s * k, Y = y + Math.sin(a) * 9.5 * s * k; p.moveTo(X + r, Y); p.arc(X, Y, r, 0, TAU); if (t < 0.5) { const q = r * 0.55 * (1 - 2 * t); top.moveTo(X + q, Y); top.arc(X, Y, q, 0, TAU); } }
  g.strokeStyle = css(VENOM_RIM, 0.8 * k); g.lineWidth = 1.5 * s; g.stroke(p); g.fillStyle = css(VENOM_BLACK); g.fill(p); g.fillStyle = css(light, k); g.fill(top);
}

/** bóng tiếp đất: vệt dẹt, đậm ở giữa */
function ground(g: C2, x: number, y: number, r: number, a: number): void {
  g.save(); g.translate(x, y); g.scale(1, 0.15); const m = g.createRadialGradient(0, 0, 0, 0, 0, r); m.addColorStop(0, css(VENOM_BLACK, a)); m.addColorStop(0.55, css(VENOM_BLACK, a * 0.6)); m.addColorStop(1, css(VENOM_BLACK, 0)); g.fillStyle = m; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.restore();
}

/** Vẽ ở hệ toạ độ màn hình; người gọi đã dịch gốc và xóa khung cũ. */
export function drawVenomPet(g: C2, c: VenomPet, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = c.s, q = o.detail ?? 2, { light, deep } = o.energy === "white" ? NEUTRAL : SYMBI_ENERGY[o.energy], solid = Math.min(1, f.life * 1.5), melt = c.melt, r = c.r, run = c.stretch, still = 1 - run, side = c.side, low = Math.max(melt, 0.75 * c.crouch), line = Math.sqrt(s), n = c.limbs.length, fine = 0.3 + 0.7 * smooth(0.25, 0.8, s * (o.dpr ?? 1)); // fine: thú quá nhỏ thì bớt nét sáng cho khỏi rối
  g.save(); g.globalAlpha = solid; g.lineCap = "round"; g.lineJoin = "round";
  ground(g, c.x - side * 6 * s * still, c.ground + 3 * s, 46 * s * (1 + 0.16 * low), 0.3 - 0.12 * run);
  for (const o of c.rings) if (o.on) ticks(g, o.x, o.y, o.age / (o.big ? 0.6 : 0.34), s, o.big, VENOM_BLACK, VENOM_GLOSS);

  for (let i = 0; i < n; i++) girth(GIRTH[i]!, c.limbs[i]!, c, s, i);
  const skull = (blob: Blob) => { for (const [f0, u0, r0, f1, u1, r1, m] of SKULL) { c.onHead(f0, 0, u0, A); c.onHead(f1, 0, u1, B); blob.add(A.x, A.y, r0 * r, B.x, B.y, r1 * r, (m + 0.25 * run) * r); } if (c.jaw > 0.25) { const j = c.jaw - 0.2; c.onHead(0.2, 0, -0.45, A); c.onHead(0.46 - 0.1 * j, 0, -0.52 - 0.86 * j, B); blob.add(A.x, A.y, 0.62 * r, B.x, B.y, (0.46 - 0.08 * j) * r, 0.2 * r); } };
  // thân + đầu + gốc chi + giọt đang bay sát mình: một khối liền
  const blob = trunk, whole = 1 - c.split, pad = Math.max(0, c.squash) * 6 * s; blob.begin(c.x, c.y - 6 * s, 1.74 * s);
  if (whole > 0.04) {
    const k = whole, rt = (12.5 - 2 * low - 4 * run) * s * (1 - 0.45 * c.squash) * k, hip = (11.5 - 1.5 * low - 2.5 * run) * s * (1 - 0.35 * c.squash) * k, fx = side * 5 * s * still;
    blob.add(c.x + fx - pad, c.y + 1 * s, rt, c.x + fx + pad, c.y + 1 * s, rt, 0.1); blob.add(c.x + fx, c.y - 2 * s * still, 11 * s * k * (1 - 0.2 * run), c.bx, c.by, hip, 6 * s);
    blob.add(c.x, c.y, 9.5 * s * k, c.hx, c.hy, r * 0.6 * k, 5 * s);
    if (run > 0.05) { const dx = c.x - c.hx, dy = c.y - c.hy, l = Math.hypot(dx, dy) || 1; blob.add(c.x, c.y, 9 * s, c.x + (dx / l) * 27 * s * run, c.y + (dy / l) * 27 * s * run, 3 * s, 4 * s); }
    if (low > 0.05) blob.add(c.x - 34 * s * low, c.ground - 2.5 * s, 3.2 * s * low, c.x + 32 * s * low, c.ground - 2.5 * s, 3.2 * s * low, 10 * s);
    if (c.twist > 0.05) blob.add(c.hx, c.hy + 8 * s, 10 * s * c.twist, c.x, c.ground - 12 * s, 16 * s * c.twist, 5 * s);
  }
  skull(blob);
  for (let i = 0; i < n; i++) { const a = c.limbs[i]!, W = GIRTH[i]!; if (a.w < 0.1) continue; let k = 0, left = 13 * s, l = 1; while (k < 4 && left > (l = Math.hypot(a.px[k + 1]! - a.px[k]!, a.py[k + 1]! - a.py[k]!) || 1)) { left -= l; k++; } const e = k < 4 ? left / l : 0; blob.add(a.px[0]!, a.py[0]!, W[0]!, a.px[k]! + (a.px[k + 1]! - a.px[k]!) * e, a.py[k]! + (a.py[k + 1]! - a.py[k]!) * e, W[k]! + (W[k + 1]! - W[k]!) * e, 5 * s); }
  if (c.split > 0.03) for (const b of c.bits) if (b.r > 0.5) blob.dot(b.x, b.y, b.r, (10 - 5 * c.split) * s);
  const drops = new Path2D();
  // máy yếu: bớt nửa số giọt, bỏ lớp bóng phụ
  for (let i = 0; i < c.drops.length; i += q < 2 ? 2 : 1) { const d = c.drops[i]!; if (!d.on) continue; if (Math.hypot(d.x - c.x, d.y - c.y) < 34 * s) blob.dot(d.x, d.y, d.r, 5 * s); else { drops.moveTo(d.x + d.r, d.y); drops.arc(d.x, d.y, d.r, 0, TAU); } }
  const body = outline(blob), limbs: Path2D[] = [];
  for (let i = 0; i < n; i++) { const a = c.limbs[i]!, e = a.lash?.eye, p = limb(a.px, a.py, GIRTH[i]!, e ? e[0] * N1 : 0, e ? e[1] * N1 : 0, HOLE[i]! * 0.56); if (a.leg) paw(p, a, s, still * smooth(0.3, 0.9, a.w), low); limbs.push(p); }
  const horns = new Path2D(); crest(horns, c, false);

  // viền sáng mảnh nằm dưới cùng: tách khỏi nền tối, không thấy trên nền sáng
  g.strokeStyle = css(VENOM_RIM, 0.74); g.lineWidth = 1.6 * line; g.stroke(body); g.stroke(horns); for (let i = 0; i < n; i++) if (c.limbs[i]!.w > 0.03) { g.lineWidth = 1.6 * line * Math.min(1, c.limbs[i]!.w * 2.2); g.stroke(limbs[i]!); } g.lineWidth = 1; g.stroke(drops);
  g.fillStyle = css(VENOM_BLACK); g.fill(drops); g.fill(horns);
  const arm = (i: number, k: number) => { const a = c.limbs[i]!; if (a.w < 0.03) return; k *= fine; g.fillStyle = css(VENOM_BLACK); g.fill(limbs[i]!); if (q > 0 && a.w > 0.12) gloss(g, a, GIRTH[i]!, k * Math.min(1, a.w * 1.3) * (1 - run * (i % 2 ? 0.7 : 0.1)), c, q, HOLE[i]!); };
  const front = run > 0.5;
  if (!front) { for (let i = 0; i < n; i++) if ((c.limbs[i]!.lash ?? c.limbs[i]!.leg)!.far) arm(i, 0.6); for (let i = 0; i < n; i++) if (c.limbs[i]!.lash && !c.limbs[i]!.lash!.far) arm(i, 1); }
  g.fillStyle = css(VENOM_BLACK); g.fill(body);
  // lưng ướt: nét sáng dài theo sống lưng từ vai xuống mông
  if (q > 0 && c.twist < 0.6 && run < 0.8 && whole > 0.4) {
    const k = (1 - c.twist) * still * whole, x0 = c.x - side * 2 * s, y0 = c.y - 12.5 * s, x2 = c.bx - side * 8 * s, y2 = c.by - 5 * s, x1 = c.bx + side * 3 * s, y1 = c.by - 13.5 * s;
    const p = new Path2D(); for (let j = 0; j < 12; j++) { const t = j / 11, v = 1 - t; arcX[j] = v * v * x0 + 2 * v * t * x1 + t * t * x2; arcY[j] = v * v * y0 + 2 * v * t * y1 + t * t * y2; arcH[j] = Math.sin(t * Math.PI) * 0.85 * s + 0.01; } sliver(p, arcX, arcY, arcH, 12); g.fillStyle = css(VENOM_GLOSS, 0.7 * k); g.fill(p);
  }
  if (c.split > 0.3) for (const b of c.bits) { const p = new Path2D(); crescent(p, b.x, b.y, b.r * 0.66, b.r * 0.66, -2.9, -1.5, b.r * 0.12); p.ellipse(b.x + b.r * 0.16, b.y - b.r * 0.66, b.r * 0.09, b.r * 0.07, 0, 0, TAU); g.fillStyle = css(VENOM_GLOSS, 0.9 * c.split); g.fill(p); }
  if (front) for (let i = 0; i < n; i++) arm(i, 1);
  else for (let i = 0; i < n; i++) { const a = c.limbs[i]!; if (!a.leg || a.leg.far || a.w < 0.03) continue; arm(i, 1); }
  coil(g, c, s);
  beads(g, c, s, light);

  // đầu nằm trên các tua
  dome.begin(c.hx, c.hy + 5 * s, 2 * s); skull(dome);
  const head = outline(dome); g.fillStyle = css(VENOM_BLACK); g.fill(horns);
  if (q > 0) { const p = new Path2D(); crest(p, c, true); g.fillStyle = css(VENOM_GLOSS, 0.8 - 0.45 * run); g.fill(p); }
  shine(g, c, head, s, q);
  if (f.life > 0.45) { g.save(); g.clip(head); eyes(g, c, light, deep, q); g.restore(); maw(g, c, head); }
  if (c.happy > 0.05 && f.act === "purr") shakes(g, c.x, c.y - 8 * s, 58 * s, s, c.time, c.happy, VENOM_BLACK, VENOM_GLOSS);
  if (c.jaw > 0.1 && f.act === "roar") { // sóng âm phía trước miệng
    const d = Math.PI / 2 - c.side * (Math.PI / 2 - 0.3), p = new Path2D();
    for (let i = 0; i < 2; i++) { const R = (56 + i * 7 + ((f.at * 26) % 7)) * s, h = 0.34 - i * 0.03; p.moveTo(c.hx + Math.cos(d - h) * R, c.hy + Math.sin(d - h) * R); p.arc(c.hx, c.hy, R, d - h, d + h); }
    g.strokeStyle = css(VENOM_GLOSS, 0.7 * c.jaw); g.lineWidth = 4 * s; g.stroke(p); g.strokeStyle = css(VENOM_BLACK, c.jaw); g.lineWidth = 2 * s; g.stroke(p);
  }
  // dấu nhỏ cạnh đầu
  { const x = c.hx + side * 27 * s, y = c.hy - 40 * s, t = f.calm ? 0 : c.time; g.globalAlpha *= smooth(0.25, 0.8, Math.abs(side)); mark(g, "?", x, y, s, c.ask, VENOM_BLACK, VENOM_GLOSS); mark(g, "!", x, y, s, c.alarm, VENOM_BLACK, VENOM_GLOSS); mark(g, "x", x, y, s, c.cross, VENOM_BLACK, VENOM_GLOSS);
    if (c.snore > 0.02) for (let i = 0; i < 3; i++) { const u = (t * 0.28 + i / 3) % 1, k = f.calm ? (i ? 0 : 1) : Math.min(1, u * 5) * Math.min(1, (1 - u) * 3); mark(g, "z", x + side * (-8 + 24 * u) * s + Math.sin(u * 7) * 1.5 * s, y + (16 - 34 * u) * s, s * (0.75 + 0.75 * u), c.snore * k, VENOM_BLACK, VENOM_GLOSS); } }
  g.restore();
  if (o.bones) bones(g, c, light, deep);
}

/** khung xương và vận tốc: cho khung thử trong Cài đặt */
function bones(g: C2, c: VenomPet, light: Rgb, deep: Rgb): void {
  const f = c.frame!;
  g.lineWidth = 1; g.strokeStyle = css(light, 0.9); g.fillStyle = css(deep);
  for (const t of c.limbs) {
    g.beginPath(); for (let i = 0; i < NODES; i++) g.lineTo(t.px[i]!, t.py[i]!); g.stroke();
    for (let i = 0; i < NODES; i++) { g.beginPath(); g.arc(t.px[i]!, t.py[i]!, 1.5, 0, TAU); g.fill(); }
  }
  g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(c.x + f.vx * 0.12, c.y + f.vy * 0.12); g.strokeStyle = css(deep); g.lineWidth = 2; g.stroke();
}
