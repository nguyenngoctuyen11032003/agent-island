// Vẽ chó con kiểu nhãn dán: một bóng liền khối viền trắng ngà dày, mảng màu phẳng, rất ít nét gấp.
// Mọi mảng lông (yên lưng, ngực, trán, mõm) là chỏm cầu dán trên khối tròn rồi chiếu ra, nên quay góc nào cũng trượt êm, không bật ra hay bị cắt sai.
import { TAIL, type Beast } from "../../core/symbi/beast";
import { Blob } from "../../core/symbi/blob";
import { DOG_BODY, DOG_COAT, DOG_CREAM, DOG_DUST, DOG_EAR, DOG_FAR, DOG_LINE, DOG_NOSE, DOG_SADDLE, DOG_SOCK, type DogMood, type V3 } from "../../core/symbi/dog-body";
import { STICKER, SYMBI_ENERGY, SYMBI_INK, SYMBI_MAW, SYMBI_TONGUE, SYMBI_TOOTH, type Rgb } from "../../core/symbi/types";
import { css, pats, ripple, shadow, shakes, speech, TAU, type C2, type DrawOptions } from "./kit";

type PawT = Beast["paws"][number];
const blob = new Blob(112);
const A = { x: 0, y: 0, z: 0 }, B = { ...A }, D = { ...A }, E = { ...A }, F = { ...A };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ramp = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** khe hở nhỏ giữa các chân: khép dần theo diện tích, khỏi thành đốm nhấp nháy */
const gaps: { p: Path2D; k: number; w: number }[] = [];
/** đường viền của bóng */
function outline(small: number): Path2D {
  gaps.length = 0;
  const all = new Path2D(); let p = new Path2D(), x0 = 0, y0 = 0, area = 0;
  blob.trace((x, y) => { p = new Path2D(); p.moveTo(x, y); x0 = x; y0 = y; area = 0; }, (cx, cy, x, y) => { p.quadraticCurveTo(cx, cy, x, y); area += x0 * y - x * y0; x0 = x; y0 = y; }, () => { p.closePath(); all.addPath(p); if (area < 0 && area > -9 * small) gaps.push({ p, k: 1 - ramp(2 * small, 5.5 * small, -area), w: 1 - ramp(6 * small, 9 * small, -area) }); });
  return all;
}

/** viên thuốc thuôn thành một nét kín */
function cone(p: Path2D, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): void {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d <= Math.abs(r0 - r1) + 1e-3) { const big = r0 > r1; p.moveTo((big ? x0 : x1) + Math.max(r0, r1), big ? y0 : y1); p.arc(big ? x0 : x1, big ? y0 : y1, Math.max(r0, r1), 0, TAU); p.closePath(); return; }
  const q = Math.atan2(dy, dx), w = Math.acos((r0 - r1) / d);
  p.moveTo(x0 + Math.cos(q + w) * r0, y0 + Math.sin(q + w) * r0); p.arc(x0, y0, r0, q + w, q - w + TAU); p.arc(x1, y1, r1, q - w, q + w); p.closePath();
}

/** chỏm cầu hướng d, nửa góc mở `open`, dán trên hình cầu (x, y, r): phần khuất sau lưng được cắt đúng theo mép cầu */
function cap(p: Path2D, x: number, y: number, r: number, d: V3, open: number): void {
  const m = Math.hypot(d.x, d.y) || 1e-4, l = Math.hypot(m, d.z) || 1, dz = d.z / l, dm = m / l, ux = d.x / m, uy = d.y / m, c = Math.cos(open), n = Math.sin(open);
  // điểm trên vành: dọc theo u là c·dm − n·cosφ·dz, ngang là n·sinφ, độ gần là c·dz + n·cosφ·dm
  const edge = (-c * dz) / (n * Math.max(dm, 1e-4));
  if (edge >= 0.999) return;
  const at = (f: number, first: boolean) => { const a = (c * dm - n * Math.cos(f) * dz) * r, b = n * Math.sin(f) * r, X = x + ux * a - uy * b, Y = y + uy * a + ux * b; if (first) p.moveTo(X, Y); else p.lineTo(X, Y); };
  if (edge <= -0.999) { for (let i = 0; i <= 20; i++) at((i / 20) * TAU, i === 0); p.closePath(); return; }
  const f0 = Math.acos(edge); for (let i = 0; i <= 16; i++) at(-f0 + (i / 16) * 2 * f0, i === 0);
  // khép lại theo mép cầu, nới ra ngoài một chút
  const base = Math.atan2(uy, ux), b0 = Math.atan2(n * Math.sin(f0), c * dm - n * Math.cos(f0) * dz); p.arc(x, y, r * 1.12, base + b0, base - b0, true); p.closePath();
}

/** dải lông chạy dọc thân (yên lưng, bụng): hai chỏm ở hai đầu, nối bằng hai mép thẳng nên không gợn sóng */
const edgeL = { x: 0, y: 0 }, edgeR = { x: 0, y: 0 };
function strip(g: C2, c: Beast, k0: number, k1: number, grow: number, d: V3, r: V3, open: number): void {
  const X = (k: number) => lerp(c.hip.x, c.chest.x, k), Y = (k: number) => lerp(c.hip.y, c.chest.y, k), W = (k: number) => lerp(c.hip.r, c.chest.r, k) + grow;
  for (const k of [k0, k1]) { const p = new Path2D(); cap(p, X(k), Y(k), W(k), d, open); g.fill(p); }
  let any = 0;
  for (const q of [-1, 1]) {
    // mép khuất sau lưng thì dừng ở mép khối
    let w = open; const z = d.z * Math.cos(w) + q * r.z * Math.sin(w), e = q < 0 ? edgeL : edgeR;
    if (z < 0) { if (d.z <= 0) { w = 0; any--; } else w = Math.atan2(d.z, -q * r.z); }
    e.x = d.x * Math.cos(w) + q * r.x * Math.sin(w); e.y = d.y * Math.cos(w) + q * r.y * Math.sin(w);
  }
  if (any === -2) return;
  const a = W(k0), b = W(k1), q = new Path2D(); q.moveTo(X(k0) + edgeL.x * a, Y(k0) + edgeL.y * a); q.lineTo(X(k1) + edgeL.x * b, Y(k1) + edgeL.y * b); q.lineTo(X(k1) + edgeR.x * b, Y(k1) + edgeR.y * b); q.lineTo(X(k0) + edgeR.x * a, Y(k0) + edgeR.y * a); q.closePath(); g.fill(q);
}

/** mõm: hộp vuông bo góc nhô hẳn ra trước, hàm dưới hạ xuống khi há miệng */
function muzzleParts(c: Beast, put: (ax: number, ay: number, ra: number, bx: number, by: number, rb: number) => void, gape: number): void {
  const r = c.head.r;
  c.onHead(0, -0.42, 0.6, A); c.onHead(0, -0.3, 1.34, B); put(A.x, A.y, r * 0.47, B.x, B.y, r * 0.38);
  c.onHead(-0.2, -0.33, 1.28, A); c.onHead(0.2, -0.33, 1.28, B); put(A.x, A.y, r * 0.36, B.x, B.y, r * 0.36);
  if (gape > 0.03) { c.onHead(0, -0.6, 0.75, A); c.onHead(0, -0.5 - 0.42 * gape, 1.3, B); put(A.x, A.y, r * 0.34, B.x, B.y, r * 0.25); }
}
function skullParts(c: Beast, put: (ax: number, ay: number, ra: number, bx: number, by: number, rb: number) => void): void {
  const r = c.head.r; c.onHead(-1.57, 0.05, 0.14, A); c.onHead(1.57, 0.05, 0.14, B); put(A.x, A.y, r * 0.92, B.x, B.y, r * 0.92);
  c.onHead(-0.8, -0.45, 0.42, A); c.onHead(0.8, -0.45, 0.42, B); put(A.x, A.y, r * 0.6, B.x, B.y, r * 0.6);
}
const gapeOf = (c: Beast) => Math.max(c.mouth, 0.34 * c.pant);

/** lưỡi: gốc ở môi, lả theo hơi thở và theo gió */
const lick = { x0: 0, y0: 0, x1: 0, y1: 0, kx: 0, ky: 0, on: 0 };
function tongue(c: Beast, s: number, m: DogMood): void {
  const k = c.pant * (1 - ramp(0.1, 0.4, c.mouth)); lick.on = 0;
  c.onHead(0.06, -0.52, 1.4, A); if (k < 0.04 || A.z < -0.25) return;
  const f = c.frame!, puff = 0.5 + 0.5 * Math.sin(c.time * 26), wind = clamp(f.vx * 0.006, -4.5, 4.5), l = (3.6 + 2.4 * puff + Math.min(2.5, Math.abs(f.vx) * 0.003)) * k * ramp(-0.25, 0.15, A.z);
  lick.on = k; lick.x0 = A.x; lick.y0 = A.y; lick.x1 = A.x + (0.9 * Math.cos(c.headYaw) - wind + m.tilt * 3) * s * k; lick.y1 = A.y + (l + 0.6) * s; lick.kx = A.x + 1.2 * Math.cos(c.headYaw) * s * k; lick.ky = A.y + l * 0.5 * s;
}

function build(c: Beast, s: number): Path2D {
  blob.begin((c.hip.x + c.head.x) / 2, (c.hip.y + c.chest.y) / 2 - 6 * s, 1.35 * s);
  blob.add(c.hip.x, c.hip.y, c.hip.r, c.chest.x, c.chest.y, c.chest.r, 1);
  blob.add(c.chest.x, c.chest.y, c.chest.r * 0.84, c.head.x, c.head.y, c.head.r * 0.62, 5 * s);
  for (const p of c.paws) {
    blob.add(p.jx, p.jy, (p.front ? 5 : 6.6) * s, p.kx, p.ky, (p.front ? 4 : 4.3) * s, 3 * s);
    blob.add(p.kx, p.ky, (p.front ? 4 : 4.3) * s, p.px, p.py - 3.4 * s, 3.8 * s, 2 * s);
    const t = Math.cos(c.yaw) * 1.6 * s; blob.add(p.px - t * 0.3, p.py - 2.9 * s, 4.1 * s, p.px + t, p.py - 2.7 * s, 4.1 * s, 1.2 * s);
  }
  const { x, y } = c.tail; for (let i = 0; i < TAIL - 1; i++) blob.add(x[i]!, y[i]!, tailW(i) * s, x[i + 1]!, y[i + 1]!, tailW(i + 1) * s, (i < 2 ? 3 : 0.8) * s);
  const put = (ax: number, ay: number, ra: number, bx: number, by: number, rb: number) => blob.add(ax, ay, ra, bx, by, rb, 2.4 * s);
  skullParts(c, put); muzzleParts(c, put, gapeOf(c));
  c.onHead(0, -0.16, 1.62, A); const tipR = ramp(-0.9, -0.6, A.z); if (tipR > 0.1) blob.dot(A.x, A.y, 2.3 * s * tipR, 1.5 * s);
  if (lick.on > 0.2) blob.add(lick.x0, lick.y0, 2.2 * s, lick.x1, lick.y1, 2.3 * s, 0.8 * s);
  return outline(80 * s * s);
}
/** đuôi hình lưỡi kiếm: dày ở gốc, thon về ngọn */
const tailW = (i: number) => lerp(3.7, 1.7, (i / (TAIL - 1)) ** 0.9);

/** chân ở phía gần hay xa: ngồi quay lưng thì bàn chân sau thò ra trước bụng, phải khuất */
const deepOf = (c: Beast, p: PawT, s: number) => (p.front ? p.z : Math.min(p.z, (p.py - c.ground) / (0.55 * s) + 3));
/** chân: ống thẳng, đi tất kem, bàn chân to */
function limb(g: C2, c: Beast, p: PawT, s: number, coat: string, cream: string, near: boolean): void {
  const ex = p.px, ey = p.py - 3.4 * s, w = (p.front ? 7.4 : 7.6) * s;
  g.strokeStyle = coat; g.lineWidth = w; g.beginPath(); g.moveTo(p.jx, p.jy); g.quadraticCurveTo(p.kx, p.ky, ex, ey); g.stroke();
  if (!p.front) { g.fillStyle = coat; g.beginPath(); g.arc(lerp(p.jx, p.kx, 0.3), lerp(p.jy, p.ky, 0.3), 6.6 * s, 0, TAU); g.fill(); }
  const t = p.front ? 0.72 : 0.9, ax = lerp(lerp(p.jx, p.kx, t), lerp(p.kx, ex, t), t), ay = lerp(lerp(p.jy, p.ky, t), lerp(p.ky, ey, t), t);
  if (near) { g.strokeStyle = cream; g.lineWidth = w + 0.6 * s; g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(lerp(p.kx, ex, t), lerp(p.ky, ey, t), ex, ey); g.stroke(); }
  g.fillStyle = cream; g.beginPath(); g.ellipse(ex + Math.cos(c.yaw) * 0.8 * s, p.py - 2.4 * s, 5.4 * s, 4.6 * s, 0, 0, TAU); g.fill(); if (!near) { g.strokeStyle = css(DOG_LINE, 0.2); g.lineWidth = 0.9 * s; g.stroke(); }
  // kẽ ngón
  if (near) { g.strokeStyle = css(DOG_LINE, 0.42); g.lineWidth = 0.95 * s; const o = Math.cos(c.yaw) * 1.6; g.beginPath(); for (const q of [-1.3, 1.3]) { g.moveTo(ex + (o + q) * s, p.py - 1.9 * s); g.lineTo(ex + (o + q * 1.08) * s, p.py + 0.1 * s); } g.stroke(); }
}

/** tai rủ: chiếc lá dày mọc từ mép đỉnh đầu, bầu ở phần dưới, cong theo hướng đang văng */
function flap(c: Beast, i: 0 | 1, s: number): Path2D {
  const side = i ? 1 : -1, q = c.flaps[i], p = new Path2D(), m = c.mood!, up = 0.2 * m.perk - 0.12 * m.back, far = ramp(0.12, -0.22, side * Math.cos(c.headYaw)), k = 1 - 0.1 * far;
  c.onHead(side * (1.25 + 0.34 * far), 0.8 + up, k, A); c.onHead(side * 1.85, 0.5 + up, k, B);
  const l = Math.hypot(q.x, q.y) || 1, dx = q.x / l, dy = q.y / l; let nx = -dy, ny = dx; if ((A.x - B.x) * nx + (A.y - B.y) * ny < 0) { nx = -nx; ny = -ny; }
  const half = Math.max(3.6 * s, Math.abs((A.x - B.x) * nx + (A.y - B.y) * ny) * 0.5), mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, ax = mx + nx * half, ay = my + ny * half, bx = mx - nx * half, by = my - ny * half, tx = q.rx + q.x, ty = q.ry + q.y, w = (4.7 + 1.4 * Math.abs(Math.cos(c.headYaw))) * s;
  const at = (k: number, o: number): [number, number] => [lerp(mx, tx, k) + nx * o, lerp(my, ty, k) + ny * o];
  p.moveTo(ax, ay); p.bezierCurveTo(...at(0.3, half + 1.1 * s), ...at(0.6, w * 1.12), ...at(0.82, w * 0.92)); p.bezierCurveTo(...at(0.98, w * 0.7), ...at(1.07, w * 0.32), ...at(1.07, 0)); p.bezierCurveTo(...at(1.07, -w * 0.32), ...at(0.98, -w * 0.7), ...at(0.82, -w * 0.92)); p.bezierCurveTo(...at(0.6, -w * 1.12), ...at(0.3, -half - 1.1 * s), bx, by); p.bezierCurveTo(bx - dx * half * 0.95, by - dy * half * 0.95, ax - dx * half * 0.95, ay - dy * half * 0.95, ax, ay); p.closePath();
  return p;
}

/** đường mí; o: độ mở */
function lids(w: number, h: number, o: number): Path2D {
  const p = new Path2D(), k = 1.33; p.moveTo(-w, 0); p.bezierCurveTo(-w, -h * k * o, w, -h * k * o, w, 0); p.bezierCurveTo(w, h * k * Math.max(0.25, o), -w, h * k * Math.max(0.25, o), -w, 0); p.closePath(); return p;
}
/** mắt cún: tròng to theo màu đã chọn quanh đồng tử tròn, viền mi sẫm, hai đốm sáng */
function eye(g: C2, c: Beast, side: number, s: number, light: Rgb, deep: Rgb): void {
  const at = side * 0.5, up = 0.13;
  c.onHead(at, up, 0.95, A);
  const seen = ramp(0.08, 0.4, A.z);
  if (seen < 0.02) return;
  c.onHead(at, up + 0.2, 0.95, B);
  const q = clamp(Math.atan2(B.x - A.x, A.y - B.y) * 0.75, -0.6, 0.6), thin = Math.min(1, 0.16 + A.z * 1.02) * (0.4 + 0.6 * seen), shut = c.blink < 0.2 || c.happy > 0.5;
  g.save(); g.globalAlpha *= Math.min(1, seen * 2.5); g.translate(A.x, A.y); g.rotate(q); g.scale(thin, 0.8 + 0.2 * seen); g.lineCap = "round"; g.lineJoin = "round";
  if (c.dizzy > 0.5) { g.strokeStyle = css(DOG_LINE); g.lineWidth = 1.4 * s; g.beginPath(); for (let i = 0; i <= 22; i++) { const a = i * 0.52 + side * c.time * 7, r = (0.3 + i * 0.2) * s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); }
  else if (shut) { const u = c.happy > 0.5 ? -1 : 1; g.strokeStyle = css(DOG_LINE); g.lineWidth = 1.9 * s; g.beginPath(); g.moveTo(-3.8 * s, -u * 0.9 * s); g.quadraticCurveTo(0, u * 3.6 * s, 3.8 * s, -u * 0.9 * s); g.stroke(); }
  else {
    const p = lids(4 * s, 4.5 * s, c.blink); g.strokeStyle = css(DOG_LINE); g.lineWidth = 2.1 * s; g.stroke(p);
    const m = g.createLinearGradient(0, -4 * s, 0, 4.4 * s); m.addColorStop(0, css(deep)); m.addColorStop(0.5, css(deep)); m.addColorStop(1, css(light)); g.fillStyle = m; g.fill(p);
    g.save(); g.clip(p);
    g.fillStyle = css(DOG_NOSE); g.beginPath(); g.arc(c.look.x * 1 * s, c.look.y * 0.9 * s, (1.95 + 0.85 * c.pupil) * s, 0, TAU); g.fill();
    g.fillStyle = css(SYMBI_TOOTH); g.beginPath(); g.arc((-1.15 + c.look.x * 0.7) * s, (-1.5 + c.look.y * 0.5) * s, 1.15 * s, 0, TAU); g.fill();
    g.restore();
  }
  g.restore();
}

/** mũi, miệng, lưỡi trên mõm; quay lưng thì vẽ trước sọ để sọ tự che */
function snout(g: C2, c: Beast, s: number, show: number): void {
  c.onHead(0, -0.13, 1.6, A);
  g.save(); g.globalAlpha *= show;
  const gape = gapeOf(c), m = c.mood!;
  // khóe miệng hai bên, môi trên, hàm dưới; khóe khuất thì co về giữa
  c.onHead(0, -0.4, 1.52, B); const sad = 0.5 + 0.34 * m.glum; c.onHead(-0.62, -sad, 1.14, D); c.onHead(0.62, -sad, 1.14, E);
  const kl = ramp(-0.1, 0.3, D.z), kr = ramp(-0.1, 0.3, E.z), lx = lerp(B.x, D.x, kl), ly = lerp(B.y, D.y, kl), rx = lerp(B.x, E.x, kr), ry = lerp(B.y, E.y, kr);
  if (gape > 0.05) {
    c.onHead(0, -0.56 - 0.44 * gape, 1.5, F);
    const p = new Path2D(); p.moveTo(lx, ly); p.quadraticCurveTo((lx + B.x) / 2, (ly + B.y) / 2 + 1.6 * s, B.x, B.y); p.quadraticCurveTo((rx + B.x) / 2, (ry + B.y) / 2 + 1.6 * s, rx, ry); p.quadraticCurveTo(lerp(rx, F.x, 0.55), F.y + 0.6 * s, F.x, F.y); p.quadraticCurveTo(lerp(lx, F.x, 0.55), F.y + 0.6 * s, lx, ly); p.closePath();
    g.fillStyle = css(SYMBI_MAW); g.fill(p); g.strokeStyle = css(DOG_LINE); g.lineWidth = 1 * s; g.stroke(p);
    if (c.mouth > 0.1) {
      g.save(); g.clip(p); g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.ellipse(F.x, F.y + 0.4 * s, 3.4 * s, 3.4 * s * c.mouth, 0, 0, TAU); g.fill(); g.restore();
      // ngáp: đầu lưỡi cuộn lên
      if (m.curlTongue > 0.1) { g.strokeStyle = css(SYMBI_TONGUE); g.lineWidth = 2.8 * s; g.beginPath(); g.moveTo(F.x, F.y - 1 * s); g.quadraticCurveTo(F.x + (F.x - c.head.x) * 0.2 * m.curlTongue, F.y + 0.5 * s, F.x + (F.x - c.head.x) * 0.16 * m.curlTongue, F.y - 3.2 * m.curlTongue * s); g.stroke(); }
    }
  } else { g.strokeStyle = css(DOG_LINE, 0.85); g.lineWidth = 1.15 * s; g.beginPath(); g.moveTo(lx, ly); g.quadraticCurveTo((lx + B.x) / 2, (ly + B.y) / 2 + 2 * s, B.x, B.y); g.quadraticCurveTo((rx + B.x) / 2, (ry + B.y) / 2 + 2 * s, rx, ry); g.moveTo(B.x, B.y); g.lineTo(lerp(B.x, A.x, 0.6), lerp(B.y, A.y, 0.6)); g.stroke(); }
  if (lick.on > 0.05) {
    g.strokeStyle = css(SYMBI_TONGUE); g.lineWidth = 4.3 * s * Math.min(1, lick.on * 2); g.beginPath(); g.moveTo(lick.x0, lick.y0); g.quadraticCurveTo(lick.kx, lick.ky, lick.x1, lick.y1); g.stroke();
    g.strokeStyle = css(SYMBI_MAW, 0.4); g.lineWidth = 0.8 * s; g.beginPath(); g.moveTo(lick.x0, lick.y0 + 0.6 * s); g.quadraticCurveTo(lick.kx, lick.ky, lerp(lick.x0, lick.x1, 0.75), lerp(lick.y0, lick.y1, 0.75)); g.stroke();
  }
  // mũi to, ướt
  const back = ramp(-0.9, -0.6, A.z), wide = 0.62 + 0.38 * Math.max(0, Math.sin(c.headYaw)), nw = 3.7 * s * wide * back, nh = 2.75 * s * back, n = new Path2D();
  n.moveTo(A.x - nw, A.y - nh * 0.35); n.bezierCurveTo(A.x - nw, A.y - nh * 1.15, A.x + nw, A.y - nh * 1.15, A.x + nw, A.y - nh * 0.35); n.bezierCurveTo(A.x + nw, A.y + nh * 0.5, A.x + nw * 0.35, A.y + nh, A.x, A.y + nh); n.bezierCurveTo(A.x - nw * 0.35, A.y + nh, A.x - nw, A.y + nh * 0.5, A.x - nw, A.y - nh * 0.35); n.closePath();
  g.fillStyle = css(DOG_NOSE); g.fill(n); g.fillStyle = css(SYMBI_TOOTH, 0.7); g.beginPath(); g.ellipse(A.x - nw * 0.25, A.y - nh * 0.5, nw * 0.36, nh * 0.2, 0, 0, TAU); g.fill();
  g.restore();
}

/** vòng cổ: vành tròn quanh cổ chiếu ra, chỉ vẽ nửa phía trước; thẻ tên treo dưới cằm */
function collar(g: C2, c: Beast, m: DogMood, s: number, torso: Path2D, light: Rgb, deep: Rgb): void {
  const k = 0.25, x = lerp(c.chest.x, c.head.x, k), y = lerp(c.chest.y, c.head.y, k), R = 9.4 * s, l = Math.hypot(m.neck.x, m.neck.y, m.neck.z) || 1, nx = m.neck.x / l, ny = m.neck.y / l, nz = m.neck.z / l, h = Math.max(0.12, Math.hypot(nx, ny)), ex = -ny / h, ey = nx / h;
  const at = (f: number, o: number): [number, number] => [x + (Math.cos(f) * ex - (Math.sin(f) * nx * nz) / h) * R + nx * o, y + (Math.cos(f) * ey - (Math.sin(f) * ny * nz) / h) * R + ny * o];
  g.save(); g.clip(torso); g.lineCap = "butt"; g.beginPath(); for (let i = 0; i <= 12; i++) { const q = at(-0.25 + (i / 12) * (Math.PI + 0.5), 0); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); } g.strokeStyle = css(DOG_LINE, 0.55); g.lineWidth = 6 * s; g.stroke(); g.strokeStyle = css(deep); g.lineWidth = 4.2 * s; g.stroke(); g.restore();
  // thẻ: hướng trước của thân, bỏ phần dọc cổ
  const d = m.fore.x * nx + m.fore.y * ny + m.fore.z * nz, tx = m.fore.x - nx * d, ty = m.fore.y - ny * d, tz = m.fore.z - nz * d, tl = Math.hypot(tx, ty, tz) || 1, a = ramp(-0.15, 0.2, tz / tl);
  if (a > 0.02) { const X = x + (tx / tl) * R, Y = y + (ty / tl) * R + 5 * s; g.save(); g.globalAlpha *= a; g.fillStyle = css(DOG_LINE); g.beginPath(); g.arc(X, Y, 3.5 * s, 0, TAU); g.fill(); g.fillStyle = css(deep); g.beginPath(); g.arc(X, Y, 2.7 * s, 0, TAU); g.fill(); g.fillStyle = css(light); g.beginPath(); g.arc(X - 0.7 * s, Y - 0.7 * s, 1.1 * s, 0, TAU); g.fill(); g.restore(); }
}

function heart(x: number, y: number, r: number): Path2D { const p = new Path2D(); p.moveTo(x, y + r); p.bezierCurveTo(x - r * 1.7, y - r * 0.2, x - r * 0.8, y - r * 1.3, x, y - r * 0.4); p.bezierCurveTo(x + r * 0.8, y - r * 1.3, x + r * 1.7, y - r * 0.2, x, y + r); return p; }

export function drawDog(g: C2, c: Beast, o: DrawOptions): void {
  const f = c.frame, m = c.mood;
  if (!f || !m || f.life <= 0.01) return;
  const s = c.head.r / DOG_BODY.head, { light, deep } = SYMBI_ENERGY[o.energy], coat = css(DOG_COAT), cream = css(DOG_CREAM);
  g.save(); g.globalAlpha = Math.min(1, f.life * 1.4); g.lineCap = "round"; g.lineJoin = "round";
  const mid = (c.hip.x + c.chest.x) / 2;
  shadow(g, mid + 4 * s, c.ground + 1.5 * s, 27 * s, 1.05 + Math.abs(Math.cos(c.yaw)) * 0.35, Math.max(0.1, 0.32 - c.high * 0.006));
  for (const r of c.rings) if (r.on) { ripple(g, r.x, r.y + 1 * s, r.age / 0.36, s, DOG_LINE, STICKER); pats(g, r.x, r.y - 2 * s, r.dir ?? 0, r.age / 0.36, s, DOG_LINE, STICKER); }
  for (const q of c.motes) if (q.on && q.kind === "dust") { const u = q.age / q.life; g.fillStyle = css(DOG_DUST, 0.55 * (1 - u) ** 1.4); g.beginPath(); g.arc(q.x, q.y, q.size * (0.6 + u), 0, TAU); g.arc(q.x + q.size * 0.9, q.y + q.size * 0.35, q.size * (0.35 + 0.7 * u), 0, TAU); g.fill(); }

  tongue(c, s, m);
  const body = build(c, s), ears = [flap(c, 0, s), flap(c, 1, s)] as const, near = [0, 0];
  // tai: phía xa nằm sau đầu, phía gần nằm trước; ở giữa thì lộ dần từ mép đầu vào, không bật ra
  for (const i of [0, 1] as const) near[i] = ramp(-0.3, 0, (i ? 1 : -1) * Math.cos(c.headYaw));

  // viền nhãn dán: vành tối rất mờ bên ngoài, vành ngà bên trong
  g.strokeStyle = css(SYMBI_INK, 0.16); g.lineWidth = 6.8 * s; g.stroke(body); for (const e of ears) g.stroke(e);
  g.strokeStyle = css(STICKER); g.lineWidth = 4.8 * s; g.stroke(body); for (const e of ears) g.stroke(e);

  for (const h of gaps) { g.fillStyle = css(STICKER, h.w); g.fill(h.p); }
  g.fillStyle = coat; g.fill(body);
  for (const h of gaps) { g.fillStyle = g.strokeStyle = css(DOG_COAT, h.k); g.lineWidth = 1.2 * s; g.fill(h.p); g.stroke(h.p); }
  g.save(); g.clip(body);
  const { x: tx, y: ty } = c.tail, tip = () => { g.strokeStyle = cream; g.lineWidth = 5.4 * s; g.beginPath(); g.moveTo(tx[TAIL - 3]!, ty[TAIL - 3]!); g.lineTo(tx[TAIL - 2]!, ty[TAIL - 2]!); g.lineTo(tx[TAIL - 1]!, ty[TAIL - 1]!); g.stroke(); };
  if (!c.tailNear) tip();
  for (const p of c.paws) if (deepOf(c, p, s) < -1.5) limb(g, c, p, s, css(DOG_FAR), css(DOG_SOCK), false);
  const torso = new Path2D(); cone(torso, c.hip.x, c.hip.y, c.hip.r + 0.2 * s, c.chest.x, c.chest.y, c.chest.r + 0.2 * s); cone(torso, c.chest.x, c.chest.y, c.chest.r * 0.84, c.head.x, c.head.y, c.head.r * 0.62);
  g.fillStyle = coat; g.fill(torso);
  g.save(); g.clip(torso);
  // yên lưng sẫm: chỏm hướng lên trải từ hông tới vai
  g.fillStyle = css(DOG_SADDLE); strip(g, c, 0, 0.72, 0.4 * s, m.top, m.right, 0.98);
  g.fillStyle = cream; { A.x = -m.top.x; A.y = -m.top.y; A.z = -m.top.z; strip(g, c, 0.3, 0.85, 0.4 * s, A, m.right, 0.75 * ramp(-0.35, 0.2, A.z)); }
  g.restore();
  for (const p of c.paws) if (deepOf(c, p, s) >= -1.5) limb(g, c, p, s, coat, cream, true);
  // yếm kem trùm từ dưới cổ xuống giữa hai chân trước
  g.fillStyle = cream; { A.x = m.fore.x * 0.9 - m.top.x * 0.3; A.y = m.fore.y * 0.9 - m.top.y * 0.3; A.z = m.fore.z * 0.9 - m.top.z * 0.3; const p = new Path2D(); cap(p, c.chest.x, c.chest.y, c.chest.r + 0.2 * s, A, 0.7); g.fill(p); }
  // một nét gấp duy nhất: vòng đùi
  g.strokeStyle = css(DOG_LINE, 0.4); g.lineWidth = 1.1 * s;
  for (const p of c.paws) if (!p.front && deepOf(c, p, s) >= -1.5) { const w = Math.cos(c.yaw) >= 0 ? -0.35 : Math.PI + 0.35, x = lerp(p.jx, p.kx, 0.3), y = lerp(p.jy, p.ky, 0.3); g.beginPath(); g.arc(x, y, 6.4 * s, w - 0.75, w + 0.75); g.stroke(); }
  const over = c.tailNear ? ramp(0.1, 0.5, -Math.sin(c.yaw)) : ramp(0.35, 0.8, m.coil);
  const nearTail = () => { g.save(); if (!c.tailNear) g.globalAlpha *= over; const n = c.tailNear ? 1 : 3; g.beginPath(); g.moveTo(tx[n]!, ty[n]!); for (let i = n + 1; i < TAIL - 1; i++) g.quadraticCurveTo(tx[i]!, ty[i]!, (tx[i]! + tx[i + 1]!) / 2, (ty[i]! + ty[i + 1]!) / 2); g.strokeStyle = css(DOG_LINE, 0.45 * over); g.lineWidth = 7.6 * s; g.stroke(); g.strokeStyle = coat; g.lineWidth = 5.8 * s; g.stroke(); tip(); g.restore(); };
  if (c.tailNear || over > 0.02) nearTail();
  collar(g, c, m, s, torso, light, deep);
  g.restore();

  const ear = (i: 0 | 1, a: number) => { g.save(); if (a < 1) { const w = new Path2D(); w.rect(c.head.x - 60 * s, c.head.y - 60 * s, 120 * s, 120 * s); w.arc(c.head.x, c.head.y, c.head.r * 1.06 * (1 - a), 0, TAU); g.clip(w, "evenodd"); } g.fillStyle = css(DOG_EAR); g.fill(ears[i]); g.strokeStyle = css(DOG_LINE, 0.55); g.lineWidth = 1 * s; g.stroke(ears[i]); g.restore(); };
  for (const i of [0, 1] as const) if (near[i]! < 1) ear(i, 1);

  // đầu: sọ, mõm, vệt kem giữa trán
  const skull = new Path2D(), snoutP = new Path2D(), k = gapeOf(c), face = ramp(-0.5, -0.05, Math.sin(c.headYaw));
  skullParts(c, (ax, ay, ra, bx, by, rb) => cone(skull, ax, ay, ra + 0.15 * s, bx, by, rb + 0.15 * s)); muzzleParts(c, (ax, ay, ra, bx, by, rb) => cone(snoutP, ax, ay, ra + 0.15 * s, bx, by, rb + 0.15 * s), k);
  c.onHead(0, -0.3, 1.3, D); const front = ramp(-0.12, 0.2, D.z);
  g.save(); g.clip(body); g.strokeStyle = css(DOG_LINE, 0.42 * face); g.lineWidth = 1.7 * s; g.stroke(skull); g.lineWidth = 4.4 * s; g.stroke(snoutP);
  g.fillStyle = cream; g.strokeStyle = cream; g.lineWidth = 2.6 * s; g.stroke(snoutP); g.fill(snoutP); if (front < 1) snout(g, c, s, 1); g.fillStyle = coat; g.fill(skull);
  g.save(); g.clip(skull);
  // chỏm sẫm sau gáy: nhìn từ sau hay lúc cuộn tròn vẫn ra đầu chó, không thành quả bóng trơn
  c.onHead(Math.PI, -0.12, 1, A); if (A.z > -0.8) { A.x = (A.x - c.head.x) / c.head.r; A.y = (A.y - c.head.y) / c.head.r; const p = new Path2D(); cap(p, c.head.x, c.head.y, c.head.r * 1.02, A, 0.7); g.fillStyle = css(DOG_SADDLE); g.fill(p); }
  g.fillStyle = cream;
  c.onHead(0, -0.5, 1, A); A.x = (A.x - c.head.x) / c.head.r; A.y = (A.y - c.head.y) / c.head.r; { const p = new Path2D(); cap(p, c.head.x, c.head.y, c.head.r * 1.02, A, 0.52); g.fill(p); }
  if (front > 0) { const p = new Path2D(); for (let i = 0; i <= 12; i++) { const u = i < 6.5 ? i / 6 : (12 - i) / 6, v = Math.min(1, u), e = lerp(-0.25, 0.98, Math.sin(v * 1.57)); c.onHead((i < 6.5 ? -1 : 1) * lerp(0.3, 0.17, ramp(0, 0.7, v)) * Math.sqrt(1 - v ** 4), e, 1, B); if (i) p.lineTo(B.x, B.y); else p.moveTo(B.x, B.y); } p.closePath(); g.save(); g.globalAlpha *= front; g.fill(p); g.restore(); }
  g.restore();
  // mõm đi ra phía trước: hiện dần trên nền sọ, phần nhô ngoài sọ đã vẽ đặc ở trên
  if (front > 0) { g.save(); if (front < 1) g.clip(skull); g.globalAlpha *= front; g.fillStyle = cream; g.fill(snoutP); g.restore(); }
  g.restore();
  // quay lưng: đuôi gần người xem nhất nên trùm lên vòng cổ và đầu
  if (c.tailNear && over > 0.6 && front <= 0) { g.save(); g.clip(body); nearTail(); g.restore(); }
  eye(g, c, -1, s, light, deep); eye(g, c, 1, s, light, deep); if (front > 0) { g.save(); if (front < 1) g.clip(skull); snout(g, c, s, front); g.restore(); }
  for (const i of [0, 1] as const) if (near[i]! > 0) ear(i, near[i]!);

  for (const p of c.paws) if (p.front && p.strike > 0.03 && p.strike < 0.8 && Math.sin(c.headYaw) > -0.2) {
    const a = ramp(0.04, 0.14, p.strike) * (1 - ramp(0.6, 0.8, p.strike)), y = p.py - 3.4 * s, wx = p.kx - p.px, wy = p.ky - y, l = Math.hypot(wx, wy) || 1, k = Math.min(1, (4.5 * s) / l), q = new Path2D(), arm = new Path2D(); if (a < 0.02) continue;
    // chỉ bàn chân và cổ chân nằm trước mặt; cẳng chân ở sau mõm, không thành một khúc vắt ngang miệng
    arm.moveTo(p.px + wx * k, y + wy * k); arm.lineTo(p.px, y); q.ellipse(p.px, p.py - 2.4 * s, 5.4 * s, 4.6 * s, 0, 0, TAU);
    g.save(); g.globalAlpha *= a; g.clip(body); g.strokeStyle = css(DOG_LINE, 0.5); g.lineWidth = 9.2 * s; g.stroke(arm); g.lineWidth = 1.8 * s; g.stroke(q); g.strokeStyle = coat; g.lineWidth = 7.4 * s; g.stroke(arm); g.fillStyle = cream; g.fill(q);
    g.strokeStyle = css(DOG_LINE, 0.42); g.lineWidth = 0.95 * s; g.beginPath(); for (const o of [-1.4, 1.4]) { g.moveTo(p.px + o * s, p.py - 1.9 * s); g.lineTo(p.px + o * 1.08 * s, p.py + 0.1 * s); } g.stroke(); g.restore();
  }
  // gãi tai: cẳng chân sau nằm trước tai
  if (m.scratch > 0.12) for (const p of c.paws) if (!p.front && p.side === m.near) {
    const a = ramp(0.12, 0.2, m.scratch), q = new Path2D(); g.save(); g.globalAlpha *= a; g.clip(body); g.beginPath(); g.moveTo(p.jx, p.jy); g.quadraticCurveTo(p.kx, p.ky, p.px, p.py - 3.4 * s); g.strokeStyle = css(DOG_LINE, 0.55); g.lineWidth = 9.2 * s; g.stroke(); q.ellipse(p.px, p.py - 2.4 * s, 5.4 * s, 4.6 * s, 0, 0, TAU); g.lineWidth = 2 * s; g.stroke(q); g.strokeStyle = coat; g.lineWidth = 7.4 * s; g.stroke(); g.fillStyle = cream; g.fill(q); g.strokeStyle = css(DOG_LINE, 0.42); g.lineWidth = 0.95 * s; g.beginPath(); for (const o of [-1.6, 1.6]) { g.moveTo(p.px + o * s, p.py - 5.6 * s); g.lineTo(p.px + o * 1.1 * s, p.py - 3.7 * s); } g.stroke(); g.restore();
  }
  if (c.shaking > 0.05) shakes(g, mid, (c.head.y + c.ground) / 2, 38 * s, s, c.time, c.shaking, DOG_LINE, STICKER);

  // chờ máy: vòng xoay tám chấm trên đầu
  if (c.wait > 0.05) for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, x = c.head.x + Math.cos(a) * 8 * s, y = c.head.y - 25 * s + Math.sin(a) * 4.6 * s, q = ((((a - c.time * 5.2) / TAU) % 1) + 1) % 1, r = (1.1 + 1.1 * q) * s * c.wait;
    g.fillStyle = css(STICKER, c.wait); g.beginPath(); g.arc(x, y, r + 1 * s, 0, TAU); g.fill(); g.fillStyle = css(deep, (0.2 + 0.8 * q) * c.wait); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  for (const q of c.motes) {
    if (!q.on || q.kind === "dust") continue;
    const u = q.age / q.life, a = Math.min(1, (1 - u) * 2.2) * (q.kind === "heart" ? 1 : Math.min(1, u * 6));
    if (q.kind === "heart") { const p = heart(q.x + Math.sin(q.age * 5) * 2 * s, q.y, q.size * a * Math.sin(Math.min(1, u * 6) * 1.9) / Math.sin(1.9)); g.strokeStyle = css(STICKER); g.lineWidth = 2.8 * s; g.stroke(p); g.fillStyle = css(deep); g.fill(p); }
    else { const z = q.size * (0.5 + 0.7 * u), p = new Path2D(); p.moveTo(q.x - z, q.y - z); p.lineTo(q.x + z, q.y - z); p.lineTo(q.x - z, q.y + z); p.lineTo(q.x + z, q.y + z); g.strokeStyle = css(STICKER, a * 0.9); g.lineWidth = 3.6 * s; g.stroke(p); g.strokeStyle = css(SYMBI_INK, a); g.lineWidth = 1.5 * s; g.stroke(p); }
  }
  const down = ramp(0, 0.6, m.top.y); // nằm ngửa: sao dạt về phía trán, không che bụng
  if (c.dizzy > 0.1) for (let i = 0; i < 4; i++) { const a = c.time * 5 + (i * TAU) / 4, x = c.head.x + (Math.cos(a) * (19 - 4 * down) + Math.sign(Math.cos(c.yaw)) * 11 * down) * s, y = c.head.y - 16 * s + Math.sin(a) * 5 * s, r = 3 * s * c.dizzy, p = new Path2D(); for (let j = 0; j < 10; j++) { const q = (j * TAU) / 10 + a, R = j % 2 ? r * 0.45 : r; p.lineTo(x + Math.cos(q) * R, y + Math.sin(q) * R); } p.closePath(); g.strokeStyle = css(STICKER); g.lineWidth = 2.4 * s; g.stroke(p); g.fillStyle = css(deep); g.fill(p); }
  if (f.act === "roar" && o.say) { const q = Math.min(1, f.at / 0.12) * Math.min(1, Math.max(0, (1.25 - f.at) / 0.12)); speech(g, c.head.x + Math.cos(c.headYaw) * 6 * s, c.head.y - 20 * s, s, o.say, q * (1 + 0.12 * Math.sin(Math.min(1, f.at / 0.25) * Math.PI)), SYMBI_INK, STICKER); }
  if (o.bones) bones(g, c, light, deep);
  g.restore();
}

function bones(g: C2, c: Beast, light: Rgb, deep: Rgb): void {
  g.strokeStyle = css(light); g.fillStyle = css(deep); g.lineWidth = 1; g.beginPath(); g.moveTo(c.hip.x, c.hip.y); g.lineTo(c.chest.x, c.chest.y); g.lineTo(c.head.x, c.head.y);
  for (const p of c.paws) { g.moveTo(p.jx, p.jy); g.lineTo(p.kx, p.ky); g.lineTo(p.px, p.py); } g.moveTo(c.tail.x[0]!, c.tail.y[0]!); for (let i = 1; i < TAIL; i++) g.lineTo(c.tail.x[i]!, c.tail.y[i]!); g.stroke();
  for (const q of [c.hip, c.chest, c.head]) { g.beginPath(); g.arc(q.x, q.y, 2.4, 0, TAU); g.fill(); g.beginPath(); g.arc(q.x, q.y, q.r, 0, TAU); g.stroke(); }
  for (const p of c.paws) { g.beginPath(); g.arc(p.px, p.py, 2, 0, TAU); g.fill(); g.beginPath(); g.arc(p.kx, p.ky, 1.6, 0, TAU); g.fill(); }
}
