// Vẽ Venom: khối nhớt đen bóng. Mọi vệt sáng tính từ một nguồn sáng ở trên-trái nên trượt trên da khi tua cuộn hay đầu quay; viền mảnh tách khỏi nền tối.
import { Blob } from "../../core/symbi/blob";
import { SYMBI_ENERGY, SYMBI_MAW, SYMBI_TONGUE, SYMBI_TOOTH, VENOM_BLACK, VENOM_GLOSS, VENOM_RIM, type Rgb } from "../../core/symbi/types";
import { NODES, type Arm, type V3, type VenomPet } from "../../core/symbi/venom-pet";
import { css, outline, ribbon, shadow, shakes, TAU, ticks, type C2, type DrawOptions } from "./kit";

const trunk = new Blob(56), dome = new Blob(50), RAD = Math.PI / 180, N1 = NODES - 1;
const A: V3 = { x: 0, y: 0, z: 0 }, B: V3 = { ...A }, C: V3 = { ...A }, O: V3 = { ...A };
/** hướng tới nguồn sáng trên màn hình */
const LX = -0.55, LY = -0.835;
/** ánh than chì trên khối đen: cho thấy khối tròn */
const COAL: Rgb = [52, 58, 74];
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
  for (let i = 0; i < NODES; i++) { const u = i / N1; W[i] = w * CONE[i]! * (1 + k * Math.sin(t - u * 7) * u * (1 - u)); }
}

const hx = new Float32Array(NODES), hy = new Float32Array(NODES), hw = new Float32Array(NODES), dl = new Float32Array(NODES), nx = new Float32Array(NODES), ny = new Float32Array(NODES), show = new Float32Array(NODES);
/** Vệt bóng của một tua: chỉ sáng nơi da quay về phía nguồn sáng, lệch và dày mỏng theo góc nên tự trượt khi tua uốn. */
function gloss(g: C2, a: Arm, W: Float32Array, k: number, c: VenomPet, q: number): void {
  // bóng chỉ hiện từ chỗ tua rời thân (khoảng 14 px), tua dài hay ngắn cũng vậy
  const { px, py } = a, from0 = Math.min(0.4, (14 * a.thick) / (6.5 * (N1 * a.l[4]! + 1)));
  for (let i = 0; i < NODES; i++) { const p = Math.max(0, i - 1), q = Math.min(N1, i + 1), dx = px[q]! - px[p]!, dy = py[q]! - py[p]!, l = Math.hypot(dx, dy) || 1; nx[i] = -dy / l; ny[i] = dx / l; dl[i] = nx[i]! * LX + ny[i]! * LY; show[i] = smooth(from0, from0 + 0.24 + 0.2 * c.stretch, i / N1); }
  const lay = (from: number, to: number, off: number, wide: number, lo: number, hi: number, ends: number): Path2D => {
    const p = new Path2D(), n = to - from + 1;
    for (let j = 0; j < n; j++) {
      const i = from + j, r = W[i]!, d = dl[i]!, o = r * off * d;
      hx[j] = px[i]! + nx[i]! * o; hy[j] = py[i]! + ny[i]! * o; hw[j] = r * wide * smooth(lo, hi, Math.abs(d)) * Math.sin(Math.PI * (j / (n - 1)) ** ends) * show[i]! + 0.02;
    }
    let bx = 0, by = 0;
    for (let side = 1; side >= -1; side -= 2) for (let m = 0; m < n; m++) {
      const j = side > 0 ? m : n - 1 - m, e = Math.max(0, j - 1), q = Math.min(n - 1, j + 1), dx = hx[q]! - hx[e]!, dy = hy[q]! - hy[e]!, l = Math.hypot(dx, dy) || 1, x = hx[j]! - (dy / l) * hw[j]! * side, y = hy[j]! + (dx / l) * hw[j]! * side;
      if (side > 0 && m === 0) p.moveTo(x, y); else if (m === 0) p.lineTo(x, y); else p.quadraticCurveTo(bx, by, m === n - 1 ? x : (bx + x) / 2, m === n - 1 ? y : (by + y) / 2);
      bx = x; by = y;
    }
    p.closePath(); return p;
  };
  if (q > 1) { g.fillStyle = css(COAL, 0.9 * k); g.fill(lay(0, 13, 0.3, 0.5, 0.1, 0.9, 0.75)); }
  g.fillStyle = css(VENOM_GLOSS, 0.92 * k); g.fill(lay(2, 11, 0.5, 0.15, 0.3, 0.95, 0.7));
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
  g.save(); g.clip(p); g.fillStyle = css(VENOM_BLACK, 0.55); g.beginPath(); g.ellipse((UX[6]! + DX[6]!) / 2, UY[6]! + drop * 0.34, c.r * 0.5, drop * 0.34, 0, 0, TAU); g.fill(); g.restore();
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
  g.strokeStyle = css(VENOM_BLACK); g.lineWidth = 1.6 * s; g.stroke(lower);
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
  m.addColorStop(0, css(COAL)); m.addColorStop(0.5, css([20, 22, 30])); m.addColorStop(0.95, css(VENOM_BLACK)); g.fillStyle = m; g.fill(head);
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
    g.strokeStyle = css(VENOM_RIM, 0.5 * k); g.lineWidth = w + 1.5 * Math.sqrt(s); g.stroke(band); g.strokeStyle = css(VENOM_BLACK); g.lineWidth = w; g.stroke(band);
    g.strokeStyle = css(COAL, 0.8 * k); g.lineWidth = w * 0.42; g.stroke(arc(R, -w * 0.16, 0.3, 2.3)); g.strokeStyle = css(VENOM_GLOSS, 0.85 * k); g.lineWidth = w * 0.15; g.stroke(arc(R, -w * 0.24, 0.45, 1.5));
  }
}

/** vòng chờ: tám giọt nhớt nối đuôi nhau trên đầu, giọt dẫn đầu to nhất */
function beads(g: C2, c: VenomPet, s: number, light: Rgb): void {
  const k = c.halo; if (k < 0.03) return;
  const x = c.hx, y = c.hy - 37 * s, p = new Path2D(), top = new Path2D(), lead = c.orbit * 1.15;
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU - Math.PI / 2, t = (((lead - i / 8) % 1) + 1) % 1, r = (1.1 + 2.1 * (1 - t) ** 1.6) * s * k, X = x + Math.cos(a) * 9.5 * s * k, Y = y + Math.sin(a) * 9.5 * s * k; p.moveTo(X + r, Y); p.arc(X, Y, r, 0, TAU); if (t < 0.5) { const q = r * 0.55 * (1 - 2 * t); top.moveTo(X + q, Y); top.arc(X, Y, q, 0, TAU); } }
  g.strokeStyle = css(VENOM_RIM, 0.8 * k); g.lineWidth = 1.5 * s; g.stroke(p); g.fillStyle = css(VENOM_BLACK); g.fill(p); g.fillStyle = css(light, k); g.fill(top);
}

/** Vẽ ở hệ toạ độ màn hình; người gọi đã dịch gốc và xóa khung cũ. */
export function drawVenomPet(g: C2, c: VenomPet, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = c.s, q = o.detail ?? 2, { light, deep } = SYMBI_ENERGY[o.energy], solid = Math.min(1, f.life * 1.5), melt = c.melt, r = c.r;
  g.save(); g.globalAlpha = solid; g.lineCap = "round"; g.lineJoin = "round";
  shadow(g, c.x + 3 * s, c.ground + 5 * s, 40 * s, 1 + c.stretch * 0.35 + 0.12 * melt, 0.36);
  for (const o of c.rings) if (o.on) ticks(g, o.x, o.y, o.age / (o.big ? 0.6 : 0.34), s, o.big, VENOM_BLACK, VENOM_GLOSS);

  cone(c); c.arms.forEach((a, i) => girth(GIRTH[i]!, a, c, s));
  const skull = (blob: Blob) => { for (const [f0, u0, r0, f1, u1, r1, m] of SKULL) { c.onHead(f0, 0, u0, A); c.onHead(f1, 0, u1, B); blob.add(A.x, A.y, r0 * r, B.x, B.y, r1 * r, (m + 0.3 * c.stretch) * r); } if (c.jaw > 0.02) { c.onHead(0.2, 0, -0.45, A); c.onHead(0.5 - 0.1 * c.jaw, 0, -0.62 - 0.95 * c.jaw, B); blob.add(A.x, A.y, 0.62 * r, B.x, B.y, (0.4 - 0.06 * c.jaw) * r, 0.2 * r); } };
  // thân + đầu + gốc tua: một khối liền
  const blob = trunk; blob.begin(c.x, c.y - 4 * s, 1.86 * s);
  const wx = (4 * (1 - c.stretch) + 18 * melt + 7 * Math.max(0, c.squash)) * s, rt = (11.5 - 2.5 * melt - 3.5 * c.stretch) * s * (1 - 0.5 * c.squash), low = c.y + (3 - 3 * c.stretch) * s;
  blob.add(c.x - wx, low, rt, c.x + wx, low, rt, 0.1);
  blob.add(c.x, c.y, 9.5 * s, c.hx, c.hy, r * 0.62, 5 * s);
  if (c.stretch > 0.05) { const k = c.stretch, dx = c.x - c.hx, dy = c.y - c.hy, l = Math.hypot(dx, dy) || 1; blob.add(c.x, c.y, 9 * s, c.x + (dx / l) * 27 * s * k, c.y + (dy / l) * 27 * s * k, 3 * s, 4 * s); }
  if (melt > 0.05) blob.add(c.x - 31 * s * melt, c.ground - 3 * s, 3.4 * s * melt, c.x + 31 * s * melt, c.ground - 3 * s, 3.4 * s * melt, 9 * s);
  if (c.twist > 0.05) blob.add(c.hx, c.hy + 8 * s, 9 * s * c.twist, c.x, c.ground - 12 * s, 15 * s * c.twist, 5 * s);
  skull(blob);
  c.arms.forEach((a, i) => { const W = GIRTH[i]!; let k = 0, left = 13 * s, l = 1; while (k < 4 && left > (l = Math.hypot(a.px[k + 1]! - a.px[k]!, a.py[k + 1]! - a.py[k]!) || 1)) { left -= l; k++; } const e = k < 4 ? left / l : 0; blob.add(a.px[0]!, a.py[0]!, W[0]!, a.px[k]! + (a.px[k + 1]! - a.px[k]!) * e, a.py[k]! + (a.py[k + 1]! - a.py[k]!) * e, W[k]! + (W[k + 1]! - W[k]!) * e, 4.5 * s); });
  const body = outline(blob), limbs = c.arms.map((a, i) => { const W = GIRTH[i]!; return ribbon(a.px, a.py, 0, N1, (u) => W[Math.round(u * N1)]!); }), drops = new Path2D();
  // máy yếu: bớt nửa số giọt, bỏ lớp bóng phụ
  for (let i = 0; i < c.drops.length; i += q < 2 ? 2 : 1) { const d = c.drops[i]!; if (!d.on) continue; drops.moveTo(d.x + d.r, d.y); drops.arc(d.x, d.y, d.r, 0, TAU); }

  // viền sáng mảnh nằm dưới cùng: tách khỏi nền tối, không thấy trên nền sáng
  g.strokeStyle = css(VENOM_RIM, 0.72); g.lineWidth = 1.7 * Math.sqrt(s); g.stroke(body); limbs.forEach((p, i) => { g.lineWidth = 1.7 * Math.sqrt(s) * Math.min(1, c.arms[i]!.w * 2.2); g.stroke(p); }); g.lineWidth = 1; g.stroke(drops);
  g.fillStyle = css(VENOM_BLACK); g.fill(drops);
  const arm = (i: number) => { const a = c.arms[i]!; g.fillStyle = css(VENOM_BLACK); g.fill(limbs[i]!); if (q > 0 && a.w > 0.12) gloss(g, a, GIRTH[i]!, solid * Math.min(1, a.w * 1.3) * (1 - c.stretch * (i % 2 ? 0.75 : 0.25)), c, q); };
  const front = c.stretch > 0.5; if (!front) for (let i = 0; i < limbs.length; i++) arm(i);
  { const m = g.createRadialGradient(c.x - 7 * s, c.y - 5 * s, s, c.x, c.y + 2 * s, 24 * s); const q = 1 - smooth(0, 0.6, c.stretch); m.addColorStop(0, css([4 + 26 * q, 4 + 29 * q, 6 + 37 * q])); m.addColorStop(0.7, css([4 + 5 * q, 4 + 6 * q, 6 + 8 * q])); m.addColorStop(1, css(VENOM_BLACK)); g.fillStyle = m; g.fill(body); }
  // vệt ướt trên vai và sườn, trượt nhẹ khi xoay người
  if (q > 0 && c.twist < 0.6 && c.stretch < 0.8) {
    const k = (1 - c.twist) * (1 - c.stretch), wide = wx + rt, x = c.x - c.side * 2 * s, y = low; 
    for (const [a0, a1, R, w] of [[2.9, 4.5, 0.86, 1.9], [3.1, 4.05, 0.92, 0.5]] as const) { const p = new Path2D();  for (let j = 0; j <= 20; j++) { const t = j <= 10 ? j / 10 : (20 - j) / 10, a = a0 + (a1 - a0) * t, e = Math.sin(t * Math.PI) * w * s * (j <= 10 ? 1 : -1), X = x + Math.cos(a) * (wide * R + e), Y = y + Math.sin(a) * (rt * R + e); if (j === 0) p.moveTo(X, Y); else p.lineTo(X, Y); } p.closePath(); g.fillStyle = w > 1 ? css(COAL, 0.6 * k) : css(VENOM_GLOSS, 0.6 * k); g.fill(p); }
  }
  if (front) for (let i = 0; i < limbs.length; i++) arm(i);
  coil(g, c, s);
  beads(g, c, s, light);

  // đầu nằm trên các tua
  dome.begin(c.hx, c.hy + 5 * s, 1.52 * s); skull(dome);
  const head = outline(dome);
  shine(g, c, head);
  if (f.life > 0.45) { g.save(); g.clip(head); eyes(g, c, light, deep, q); g.restore(); maw(g, c); }
  if (c.happy > 0.05 && f.act === "purr") shakes(g, c.x, c.y - 8 * s, 56 * s, s, c.time, c.happy, VENOM_BLACK, VENOM_GLOSS);
  if (c.jaw > 0.1 && f.act === "roar") { // sóng âm phía trước miệng
    const d = Math.PI / 2 - c.side * (Math.PI / 2 - 0.3), p = new Path2D();
    for (let i = 0; i < 2; i++) { const R = (52 + i * 7 + ((f.at * 26) % 7)) * s, h = 0.34 - i * 0.03; p.moveTo(c.hx + Math.cos(d - h) * R, c.hy + Math.sin(d - h) * R); p.arc(c.hx, c.hy, R, d - h, d + h); }
    g.strokeStyle = css(VENOM_GLOSS, 0.7 * c.jaw); g.lineWidth = 4 * s; g.stroke(p); g.strokeStyle = css(VENOM_BLACK, c.jaw); g.lineWidth = 2 * s; g.stroke(p);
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
