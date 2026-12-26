// Vẽ mèo đen và chó con kiểu nhãn dán: một bóng liền khối bo mềm, viền trắng ngà dày, vài nét gấp mảnh, mắt có chiều sâu.
import { TAIL, type Beast } from "../../core/symbi/beast";
import { Blob } from "../../core/symbi/blob";
import { PUP_COAT, PUP_CREAM, PUP_EAR, PUP_LINE, PUP_SHADE, STICKER, SYMBI_ENERGY, SYMBI_INK, SYMBI_MAW, SYMBI_SHEEN, SYMBI_TONGUE, SYMBI_TOOTH, type Rgb } from "../../core/symbi/types";
import { css, outline, shadow, pats, shakes, speech, TAU, type C2, type DrawOptions } from "./kit";

const blob = new Blob(112);
const A = { x: 0, y: 0, z: 0 }, B = { ...A }, D = { ...A };
const ramp = (a: number, b: number, v: number) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** hộp sọ, mõm và tai dựng của mèo vào blob */
function skull(c: Beast, k: number): void {
  const r = c.head.r, dog = c.kind === "dog";
  c.onHead(-1.57, 0, 0.13, A); c.onHead(1.57, 0, 0.13, B);
  blob.add(A.x, A.y, r * 0.93, B.x, B.y, r * 0.93, k);
  // má: mặt tròn ở dưới, thon lên trên
  c.onHead(-0.62, -0.42, 0.42, A); c.onHead(0.62, -0.42, 0.42, B); blob.add(A.x, A.y, r * 0.62, B.x, B.y, r * 0.62, k);
  if (dog) { c.onHead(0, -0.34, 0.55, A); c.onHead(0, -0.34, 1.02, B); blob.add(A.x, A.y, r * 0.56, B.x, B.y, r * 0.4, 3); return; }
  c.onHead(0, -0.36, 0.7, A); blob.dot(A.x, A.y, r * 0.4, 2);
  for (const side of [-1, 1]) {
    const q = c.ear;
    c.onHead(side * (0.8 + 0.15 * q), 0.72, 0.66, A); c.onHead(side * (0.98 + 0.75 * q), 0.98 - 0.36 * q, 1.86 - 0.16 * q, B);
    blob.add(A.x, A.y, r * 0.47, B.x, B.y, r * 0.055, 3.4);
  }
}

function build(c: Beast, s: number): Path2D {
  blob.begin((c.hip.x + c.head.x) / 2, (c.hip.y + c.chest.y) / 2 - 6 * s, 1.35 * s);
  blob.add(c.hip.x, c.hip.y, c.hip.r, c.chest.x, c.chest.y, c.chest.r, 1);
  blob.add(c.chest.x, c.chest.y, c.chest.r * 0.86, c.head.x, c.head.y, c.head.r * 0.6, 6 * s);
  for (const p of c.paws) {
    blob.add(p.jx, p.jy, (p.front ? 5 : 6.4) * s, p.kx, p.ky, 4.2 * s, 3.5 * s);
    blob.add(p.kx, p.ky, 4.2 * s, p.px, p.py - 3 * s, 3.7 * s, 3 * s);
    const t = Math.cos(c.yaw) * 1.8 * s; blob.add(p.px, p.py - 2.9 * s, 3.5 * s, p.px + t, p.py - 2.6 * s, 3.4 * s, 1.5 * s);
  }
  const w = c.kind === "dog" ? [3.3, 1.7] : [2.9, 1.9], { x, y } = c.tail;
  for (let i = 0; i < TAIL - 1; i++) blob.add(x[i]!, y[i]!, lerp(w[0]!, w[1]!, i / (TAIL - 1)) * s, x[i + 1]!, y[i + 1]!, lerp(w[0]!, w[1]!, (i + 1) / (TAIL - 1)) * s, (i < 2 ? 4 : 1) * s);
  skull(c, 3.5 * s);
  return outline(blob);
}

/** thân và cổ, không chân không đuôi: che các chân ở phía xa */
function trunk(c: Beast, s: number): Path2D {
  blob.begin((c.hip.x + c.chest.x) / 2, (c.hip.y + c.chest.y) / 2 - 4 * s, 1.1 * s);
  blob.add(c.hip.x, c.hip.y, c.hip.r, c.chest.x, c.chest.y, c.chest.r, 1); blob.add(c.chest.x, c.chest.y, c.chest.r * 0.86, c.head.x, c.head.y, c.head.r * 0.6, 6 * s);
  return outline(blob);
}
function leg(g: C2, p: Beast["paws"][number], s: number, color: string): void {
  g.strokeStyle = color; g.lineWidth = (p.front ? 7.6 : 8.4) * s; g.beginPath(); g.moveTo(p.jx, p.jy); g.quadraticCurveTo(p.kx, p.ky, p.px, p.py - 3.2 * s); g.stroke();
}
function paw(g: C2, c: Beast, p: Beast["paws"][number], s: number, color: string): void { g.fillStyle = color; g.beginPath(); g.ellipse(p.px + Math.cos(c.yaw) * s, p.py - 1.2 * s, 4.9 * s, 3.5 * s, 0, 0, TAU); g.fill(); }

/** tai rủ: giọt nước mềm mọc từ mép đỉnh đầu, bầu ở ngọn, cong theo hướng đang văng */
function flap(c: Beast, i: 0 | 1, s: number): Path2D {
  const side = i ? 1 : -1, q = c.flaps[i], p = new Path2D();
  c.onHead(side * 1.12, 0.84, 0.94, A); c.onHead(side * 1.95, 0.44, 0.93, B);
  const l = Math.hypot(q.x, q.y) || 1, dx = q.x / l, dy = q.y / l; let nx = -dy, ny = dx; if ((A.x - B.x) * nx + (A.y - B.y) * ny < 0) { nx = -nx; ny = -ny; }
  // gốc tai không hẹp quá dù đầu quay bên nào
  const half = Math.max(3.4 * s, Math.abs((A.x - B.x) * nx + (A.y - B.y) * ny) * 0.5), mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, ax = mx + nx * half, ay = my + ny * half, bx = mx - nx * half, by = my - ny * half, tx = q.rx + q.x, ty = q.ry + q.y, w = 5.7 * s;
  const at = (k: number, o: number): [number, number] => [lerp(mx, tx, k) + nx * o, lerp(my, ty, k) + ny * o];
  p.moveTo(ax, ay); p.bezierCurveTo(...at(0.4, half + 1.2 * s), ...at(0.72, w * 1.06), ...at(0.86, w * 0.92)); p.bezierCurveTo(...at(1.02, w * 0.72), ...at(1.1, w * 0.3), ...at(1.1, 0)); p.bezierCurveTo(...at(1.1, -w * 0.3), ...at(1.02, -w * 0.72), ...at(0.86, -w * 0.92)); p.bezierCurveTo(...at(0.72, -w * 1.06), ...at(0.4, -half - 1.2 * s), bx, by); p.quadraticCurveTo(mx - dx * 3.4 * s, my - dy * 3.4 * s, ax, ay); p.closePath();
  return p;
}

/** đường mí trên và dưới của mắt; o: độ mở */
function lids(w: number, h: number, o: number): Path2D {
  const p = new Path2D(), k = 1.33; p.moveTo(-w, 0); p.bezierCurveTo(-w, -h * k * o, w, -h * k * o, w, 0); p.bezierCurveTo(w, h * k * Math.max(0.25, o), -w, h * k * Math.max(0.25, o), -w, 0); p.closePath(); return p;
}

function eye(g: C2, c: Beast, side: number, s: number, light: Rgb, deep: Rgb): void {
  const dog = c.kind === "dog", at = side * (dog ? 0.5 : 0.53), up = dog ? 0.14 : 0.03;
  c.onHead(at, up, 0.95, A);
  // mắt phía xa hẹp dần rồi khuất hẳn sau sống mũi, không biến mất đột ngột
  const seen = ramp(0.1, 0.42, A.z);
  if (seen < 0.02) return;
  c.onHead(at, up + 0.2, 0.95, B);
const q = Math.max(-0.45, Math.min(0.45, Math.atan2(B.x - A.x, A.y - B.y) * 0.75)), thin = Math.min(1, 0.14 + A.z * 1.02) * (0.35 + 0.65 * seen), line = dog ? PUP_LINE : light, shut = c.blink < (dog ? 0.34 : 0.16) || c.happy > 0.5;
  g.save(); g.globalAlpha *= Math.min(1, seen * 2.5); g.translate(A.x, A.y); g.rotate(q); g.scale(thin, 0.8 + 0.2 * seen); g.lineCap = "round";
  if (c.dizzy > 0.5) { g.strokeStyle = css(line); g.lineWidth = 1.3 * s; g.beginPath(); for (let i = 0; i <= 22; i++) { const a = i * 0.52 + side * c.time * 7, r = (0.3 + i * 0.2) * s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); }
  else if (shut) { const u = c.happy > 0.5 ? -1 : 1; g.strokeStyle = css(line); g.lineWidth = 1.75 * s; g.beginPath(); g.moveTo(-3.7 * s, -u * 0.9 * s); g.quadraticCurveTo(0, u * 3.5 * s, 3.7 * s, -u * 0.9 * s); g.stroke(); }
  else if (dog) {
    // mắt cún: đen láy, hai đốm sáng, hơi ánh nâu ở đáy
    const p = lids(3.6 * s, 4.3 * s, c.blink); g.fillStyle = css(PUP_LINE); g.fill(p); g.save(); g.clip(p);
    const m = g.createRadialGradient(0, 3.4 * s, 0, 0, 1.5 * s, 5 * s); m.addColorStop(0, css(PUP_SHADE, 0.75)); m.addColorStop(1, css(PUP_SHADE, 0)); g.fillStyle = m; g.fillRect(-5 * s, -5 * s, 10 * s, 10 * s);
    g.fillStyle = css(SYMBI_INK); g.beginPath(); g.arc(c.look.x * 0.8 * s, c.look.y * 0.8 * s, 2.5 * s, 0, TAU); g.fill();
    g.fillStyle = css(SYMBI_TOOTH); g.beginPath(); g.arc((-1.1 + c.look.x * 0.7) * s, (-1.6 + c.look.y * 0.6) * s, 1.25 * s, 0, TAU); g.fill(); g.beginPath(); g.arc((1.2 + c.look.x * 0.5) * s, 1.3 * s, 0.6 * s, 0, TAU); g.fill();
    g.restore();
  } else {
    // mắt mèo: tròng hổ phách sáng dần xuống dưới, viền đậm, đồng tử dọc co giãn theo tâm trạng
    const p = lids(4.5 * s, 4.9 * s, c.blink);
    g.strokeStyle = css(deep, 0.22); g.lineWidth = 2.4 * s; g.stroke(p);
    const m = g.createLinearGradient(0, -4.6 * s, 0, 4.8 * s); m.addColorStop(0, css(deep)); m.addColorStop(0.55, css(deep)); m.addColorStop(1, css(light)); g.fillStyle = m; g.fill(p);
    g.save(); g.clip(p);
    g.fillStyle = css(SYMBI_INK); g.beginPath(); g.ellipse(c.look.x * 1 * s, c.look.y * 0.8 * s, (0.75 + 2.55 * c.pupil) * s, (3.7 + 0.25 * c.pupil) * s, 0, 0, TAU); g.fill();
    g.strokeStyle = css(SYMBI_INK, 0.4); g.lineWidth = 1.6 * s; g.beginPath(); g.arc(0, 1.6 * s, 5.4 * s, Math.PI * 1.15, Math.PI * 1.85); g.stroke();
    g.fillStyle = css(SYMBI_TOOTH); g.beginPath(); g.arc((-1.25 + c.look.x * 0.6) * s, (-1.75 + c.look.y * 0.4) * s, 1.2 * s, 0, TAU); g.fill(); g.beginPath(); g.arc((1.35 + c.look.x * 0.4) * s, 1.6 * s, 0.55 * s, 0, TAU); g.fill();
    g.restore();
  }
  g.restore();
}

function muzzle(g: C2, c: Beast, s: number, light: Rgb): void {
  const dog = c.kind === "dog", line = dog ? PUP_LINE : SYMBI_SHEEN, out = dog ? 1.34 : 1.06;
  c.onHead(0, dog ? -0.24 : -0.33, out, A); c.onHead(0, dog ? -0.52 : -0.6, dog ? 1.24 : 1.02, B);
  if (A.z > (dog ? -0.05 : 0.08)) {
    const m = c.mouth, w = (dog ? 4.6 : 4.4) * s * Math.min(1, Math.max(0.3, B.z + 0.4)), tongue = Math.max(0, c.pant * (0.75 + 0.25 * Math.sin(c.time * 17)));
    if (m > 0.1) {
      const h = 6.6 * s * m, p = new Path2D(); p.ellipse(B.x, B.y + h * 0.4, w, h * 0.74, 0, 0, TAU);
      g.fillStyle = css(SYMBI_MAW); g.fill(p); g.save(); g.clip(p); g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.ellipse(B.x, B.y + h * 0.98, w * 0.74, h * 0.45, 0, 0, TAU); g.fill();
      g.fillStyle = css(SYMBI_TOOTH); for (const q of [-1, 1]) { g.beginPath(); g.moveTo(B.x + q * w * 0.78, B.y - h * 0.4); g.lineTo(B.x + q * w * 0.36, B.y - h * 0.4); g.lineTo(B.x + q * w * 0.56, B.y + h * 0.12); g.fill(); } g.restore();
    } else {
      if (tongue > 0.05) { g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.ellipse(B.x, B.y + (0.6 + 2.6 * tongue) * s, 2.3 * s * Math.min(1, B.z + 0.5), (1 + 3 * tongue) * s, 0, 0, TAU); g.fill(); g.strokeStyle = css(SYMBI_MAW, 0.4); g.lineWidth = 0.7 * s; g.beginPath(); g.moveTo(B.x, B.y); g.lineTo(B.x, B.y + 3.6 * tongue * s); g.stroke(); }
      g.strokeStyle = css(line, dog ? 1 : 1); g.lineWidth = 1.05 * s; g.beginPath(); g.moveTo(B.x - w * 0.62, B.y - 0.9 * s); g.quadraticCurveTo(B.x - w * 0.3, B.y + 1.1 * s, B.x, B.y - 0.9 * s); g.quadraticCurveTo(B.x + w * 0.3, B.y + 1.1 * s, B.x + w * 0.62, B.y - 0.9 * s); g.stroke();
    }
    const nw = (dog ? 2.9 : 1.6) * s * Math.min(1, Math.max(0.45, A.z + 0.4)), nh = (dog ? 2.1 : 1.1) * s;
    g.fillStyle = css(dog ? PUP_LINE : SYMBI_TONGUE); g.beginPath(); g.ellipse(A.x, A.y, nw, nh, 0, 0, TAU); g.fill();
    if (dog) { g.fillStyle = css(SYMBI_TOOTH, 0.75); g.beginPath(); g.ellipse(A.x - nw * 0.3, A.y - nh * 0.4, nw * 0.32, nh * 0.24, 0, 0, TAU); g.fill(); }
  }
  if (dog) return;
  g.strokeStyle = css(light, 0.42); g.lineWidth = 0.6 * s; g.beginPath();
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) { c.onHead(side * 0.78, -0.3 - i * 0.09, 0.98, A); if (A.z < 0.05) continue; c.onHead(side * 1.2, -0.14 - i * 0.2 + Math.sin(c.time * 2 + i) * 0.02, 1.42, B); g.moveTo(A.x, A.y); g.quadraticCurveTo((A.x + B.x) / 2, (A.y + B.y) / 2 - 1.2 * s, B.x, B.y); }
  g.stroke();
}

function heart(g: C2, x: number, y: number, r: number): Path2D { void g; const p = new Path2D(); p.moveTo(x, y + r); p.bezierCurveTo(x - r * 1.7, y - r * 0.2, x - r * 0.8, y - r * 1.3, x, y - r * 0.4); p.bezierCurveTo(x + r * 0.8, y - r * 1.3, x + r * 1.7, y - r * 0.2, x, y + r); return p; }

/** Lông: những sợi ngắn nằm xuôi từ cổ về mông, theo thân co dãn và phập phồng. Vị trí cố định trên da nên không nhấp nháy khi chạy. */
const HAIR = Array.from({ length: 64 }, (_, i) => ({ t: ((i * 0.618034) % 1) * 1.3 - 0.15, o: ((i * 0.754877) % 1) * 1.7 - 0.85, l: 2.2 + ((i * 0.569840) % 1) * 2.4 }));
function fur(g: C2, c: Beast, s: number, dark: Rgb, lit: Rgb, a: number): void {
  const dx = c.chest.x - c.hip.x, dy = c.chest.y - c.hip.y, l = Math.hypot(dx, dy) || 1, way = Math.min(1, l / (9 * s)), ux = (dx / l) * way, uy = (dy / l) * way, p = [new Path2D(), new Path2D()] as const;
  for (const h of HAIR) {
    const r = lerp(c.hip.r, c.chest.r, h.t), k = h.o * r, x = c.hip.x + dx * h.t + (l > 9 * s ? (-dy / l) * k : k), y = c.hip.y + dy * h.t + (l > 9 * s ? (dx / l) * k * Math.sign(dx || 1) : k * 0.6), L = h.l * s, q = p[h.o < -0.25 ? 1 : 0]!;
    q.moveTo(x, y); q.quadraticCurveTo(x - ux * L * 0.6, y - uy * L * 0.6 + 0.4 * s, x - ux * L, y - uy * L + (1.3 - way * 0.5) * s);
  }
  // lông trán và gáy tỏa từ giữa trán ra
  for (let i = 0; i < 18; i++) { const e = 0.45 + ((i * 0.618034) % 1) * 0.85, w = (((i * 0.754877) % 1) - 0.5) * 2.6; c.onHead(w, e, 0.97, A); if (A.z < 0.15) continue; c.onHead(w * 1.12, e + 0.16, 1, B); p[1].moveTo(A.x, A.y); p[1].lineTo(B.x, B.y); }
  g.lineCap = "round"; g.lineWidth = 0.7 * s; g.strokeStyle = css(dark, a); g.stroke(p[0]); g.strokeStyle = css(lit, a); g.stroke(p[1]);
}

/** nét gấp mảnh: khuỷu chân, đùi, cằm, kẽ ngón */
function creases(g: C2, c: Beast, s: number, line: Rgb, a: number): void {
  g.strokeStyle = css(line, a); g.lineWidth = 0.95 * s; g.lineCap = "round"; g.beginPath();
  for (const p of c.paws) {
    if (p.z < -1.5) continue;
    const q = Math.cos(c.yaw) >= 0 ? -1 : 1;
    if (p.front) { g.moveTo(p.jx + q * 4 * s, p.jy + 1 * s); g.quadraticCurveTo(p.kx + q * 4.4 * s, p.ky, p.px + q * 3.2 * s, p.py - 4 * s); }
    else { g.moveTo(p.kx + q * -5 * s, p.ky - 5 * s); g.quadraticCurveTo(p.kx + q * -7 * s, p.ky, p.kx + q * -4 * s, p.ky + 3 * s); }
    for (const o of [-1.1, 1.2]) { g.moveTo(p.px + o * s, p.py - 1.4 * s); g.lineTo(p.px + o * s, p.py - 0.2 * s); }
  }
  g.stroke();
}

export function drawBeast(g: C2, c: Beast, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const dog = c.kind === "dog", s = c.head.r / (dog ? 14.2 : 14.6), { light, deep } = SYMBI_ENERGY[o.energy], coat = dog ? PUP_COAT : SYMBI_INK, line = dog ? PUP_LINE : SYMBI_SHEEN;
  g.save(); g.globalAlpha = Math.min(1, f.life * 1.4); g.lineCap = "round"; g.lineJoin = "round";
  const mid = (c.hip.x + c.chest.x) / 2;
  shadow(g, mid + 5 * s, c.ground + 1.5 * s, 28 * s, 1.05 + Math.abs(Math.cos(c.yaw)) * 0.35, Math.max(0.1, 0.34 - c.high * 0.006));
  for (const m of c.motes) if (m.on && m.kind === "dust") { const u = m.age / m.life; g.fillStyle = css(STICKER, 0.5 * (1 - u)); g.beginPath(); g.arc(m.x, m.y, m.size * (0.6 + u), 0, TAU); g.fill(); g.fillStyle = css(SYMBI_SHEEN, 0.28 * (1 - u)); g.fill(); }

  const body = build(c, s), away = Math.sin(c.headYaw) < -0.25;
  blob.begin(c.head.x, c.head.y - 5 * s, 1.1 * s); skull(c, 3.5 * s);
  const head = outline(blob), ears = dog ? ([flap(c, 0, s), flap(c, 1, s)] as const) : null;
  // tai ở phía xa khuất sau đầu
  const far = (i: 0 | 1) => { c.onHead((i ? 1 : -1) * 1.5, 0.4, 1, D); return D.z < -0.05; };

  // viền nhãn dán: vành tối rất mờ bên ngoài, vành ngà bên trong
  g.strokeStyle = css(SYMBI_INK, 0.16); g.lineWidth = 6.6 * s; g.stroke(body); if (ears) for (const e of ears) g.stroke(e);
  g.strokeStyle = css(STICKER); g.lineWidth = 4.6 * s; g.stroke(body); if (ears) for (const e of ears) g.stroke(e);

  if (ears) for (const i of [0, 1] as const) if (far(i)) { g.fillStyle = css(PUP_EAR); g.fill(ears[i]); }
  g.fillStyle = css(coat); g.fill(body);
  g.save(); g.clip(body);
  // từ xa tới gần: chân phía xa, thân, chân phía gần; bàn chân khuất không bao giờ lộ xuyên qua bụng
  const cream = css(dog ? PUP_CREAM : SYMBI_INK), tip = () => { if (dog) { g.fillStyle = cream; g.beginPath(); g.arc(c.tail.x[TAIL - 1]!, c.tail.y[TAIL - 1]!, 3.6 * s, 0, TAU); g.fill(); } };
  if (!c.tailNear) tip();
  for (const p of c.paws) if (p.z < -1.5) { leg(g, p, s, css(dog ? PUP_SHADE : SYMBI_INK)); paw(g, c, p, s * 0.86, cream); }
  const torso = trunk(c, s); g.fillStyle = css(coat); g.fill(torso);
  if (dog) {
    // lưng sẫm hơn, ngực và bàn chân màu kem
    g.save(); g.clip(torso);
    const m = g.createLinearGradient(0, c.hip.y - 12 * s, 0, c.ground); m.addColorStop(0, css(PUP_SHADE, 0.55)); m.addColorStop(0.45, css(PUP_SHADE, 0)); g.fillStyle = m; g.fillRect(c.hip.x - 60 * s, c.hip.y - 60 * s, 120 * s, 120 * s); g.restore();
    g.fillStyle = css(PUP_CREAM);
    if (!away) { g.beginPath(); g.ellipse(c.chest.x + Math.cos(c.yaw) * 5.5 * s, c.chest.y + 2 * s, (3 + 4 * Math.abs(Math.sin(c.yaw))) * s, 8 * s, -Math.cos(c.yaw) * 0.3, 0, TAU); g.fill(); }
  } else {
    // ánh lông rất nhẹ trên lưng
    const m = g.createRadialGradient(c.hip.x - 3 * s, c.hip.y - 7 * s, 0, c.hip.x - 2 * s, c.hip.y - 4 * s, 13 * s); m.addColorStop(0, css(SYMBI_SHEEN, 0.28)); m.addColorStop(1, css(SYMBI_SHEEN, 0)); g.fillStyle = m; g.fillRect(c.hip.x - 20 * s, c.hip.y - 24 * s, 40 * s, 40 * s);
  }
  // khối: lưng bắt sáng, bụng chìm vào bóng
  g.save(); g.clip(torso); const vol = g.createLinearGradient(0, Math.min(c.hip.y, c.chest.y) - 11 * s, 0, Math.max(c.hip.y, c.chest.y) + 11 * s);
  vol.addColorStop(0, css(dog ? PUP_CREAM : SYMBI_SHEEN, dog ? 0.26 : 0.3)); vol.addColorStop(0.35, css(dog ? PUP_CREAM : SYMBI_SHEEN, 0)); vol.addColorStop(0.68, css(SYMBI_INK, 0)); vol.addColorStop(1, css(dog ? PUP_LINE : SYMBI_INK, dog ? 0.26 : 0.5));
  g.fillStyle = vol; g.fillRect(c.hip.x - 60 * s, c.hip.y - 60 * s, 120 * s, 120 * s); if (s > 0.6) fur(g, c, s, dog ? PUP_SHADE : SYMBI_SHEEN, dog ? PUP_CREAM : SYMBI_SHEEN, dog ? 0.5 : 0.42); g.restore();
  for (const p of c.paws) if (p.z >= -1.5) { leg(g, p, s, css(coat)); paw(g, c, p, s, cream); }
  creases(g, c, s, line, dog ? 0.42 : 0.62);
  if (c.tailNear) { const { x, y } = c.tail; g.beginPath(); g.moveTo(x[2]!, y[2]!); for (let i = 3; i < TAIL - 1; i++) g.quadraticCurveTo(x[i]!, y[i]!, (x[i]! + x[i + 1]!) / 2, (y[i]! + y[i + 1]!) / 2); g.strokeStyle = css(line, (dog ? 0.4 : 0.6) * ramp(0.1, 0.5, -Math.sin(c.yaw))); g.lineWidth = 7 * s; g.stroke(); g.strokeStyle = css(coat); g.lineWidth = 5.4 * s; g.stroke(); tip(); }
  g.restore();

  if (!away) {
    if (dog) { // vòng cổ có thẻ tên
      const nx = lerp(c.chest.x, c.head.x, 0.34), ny = lerp(c.chest.y, c.head.y, 0.34), a = Math.atan2(c.head.y - c.chest.y, c.head.x - c.chest.x) + Math.PI / 2;
      g.save(); g.clip(body); g.translate(nx, ny); g.rotate(a); g.strokeStyle = css(deep); g.lineWidth = 3 * s; g.beginPath(); g.ellipse(0, -1.5 * s, 11 * s, 4 * s, 0, 0, Math.PI); g.stroke(); g.restore();
      const tx = nx + Math.cos(c.yaw) * 7 * s, ty = ny + 5.5 * s; g.fillStyle = css(SYMBI_ENERGY.gold.deep); g.beginPath(); g.arc(tx, ty, 2.3 * s, 0, TAU); g.fill(); g.fillStyle = css(SYMBI_ENERGY.gold.light); g.beginPath(); g.arc(tx - 0.6 * s, ty - 0.6 * s, 0.9 * s, 0, TAU); g.fill();
    }
    // đầu nằm trên thân, có đường tách mảnh
    g.save(); g.clip(body); g.strokeStyle = css(line, (dog ? 0.35 : 0.5) * ramp(-0.25, 0.1, Math.sin(c.headYaw))); g.lineWidth = 1.4 * s; g.stroke(head); g.restore();
    g.fillStyle = css(coat); g.fill(head);
  }
  g.save(); g.clip(head);
  const facing = ramp(-0.75, -0.3, Math.sin(c.headYaw));
  if (dog && facing > 0) {
    g.globalAlpha *= facing;
    // trán có vệt kem chạy xuống mõm
    g.fillStyle = css(PUP_CREAM); c.onHead(0, -0.36, 0.98, A); c.onHead(0, 0.75, 0.95, B); const w = Math.min(1, Math.max(0.35, Math.sin(c.headYaw)));
    g.beginPath(); g.ellipse(A.x, A.y + 1.5 * s, (4 + 4.6 * w) * s, 7 * s, 0, 0, TAU); g.fill();
    g.beginPath(); g.moveTo(A.x - 4.4 * s * w, A.y - 2 * s); g.quadraticCurveTo((A.x + B.x) / 2 - 1.6 * s, (A.y + B.y) / 2, B.x, B.y); g.quadraticCurveTo((A.x + B.x) / 2 + 1.6 * s, (A.y + B.y) / 2, A.x + 4.4 * s * w, A.y - 2 * s); g.fill();
    for (const q of [-1, 1]) { c.onHead(q * 0.62, -0.28, 1, D); if (D.z > 0.1) { g.fillStyle = css(SYMBI_TONGUE, 0.2); g.beginPath(); g.ellipse(D.x + q * 1.5 * s, D.y, 2.6 * s, 1.8 * s, 0, 0, TAU); g.fill(); } }
  } else if (!dog) {
    const m = g.createRadialGradient(c.head.x - 4 * s, c.head.y - 9 * s, 0, c.head.x - 3 * s, c.head.y - 6 * s, 13 * s); m.addColorStop(0, css(SYMBI_SHEEN, 0.3)); m.addColorStop(1, css(SYMBI_SHEEN, 0)); g.fillStyle = m; g.fillRect(c.head.x - 20 * s, c.head.y - 24 * s, 40 * s, 40 * s);
    for (const q of [-1, 1]) { // lòng tai
      c.onHead(q * 0.75, 0.6, 1, D); if (D.z < 0.5) continue;
      const e = c.ear; c.onHead(q * (0.8 + 0.15 * e), 0.72, 0.8, A); c.onHead(q * (0.98 + 0.75 * e), 0.98 - 0.36 * e, 1.86 - 0.16 * e, B);
      const x = lerp(A.x, B.x, 0.26), y = lerp(A.y, B.y, 0.26), tx = lerp(A.x, B.x, 0.86), ty = lerp(A.y, B.y, 0.86), l = Math.hypot(tx - x, ty - y) || 1, w = 3 * s * Math.min(1, D.z * 1.3), nx = (-(ty - y) / l) * w, ny = ((tx - x) / l) * w;
      g.fillStyle = css(SYMBI_TONGUE, 0.34); g.beginPath(); g.moveTo(x + nx, y + ny); g.quadraticCurveTo(lerp(x, tx, 0.5) + nx * 0.9, lerp(y, ty, 0.5) + ny * 0.9, tx, ty); g.quadraticCurveTo(lerp(x, tx, 0.5) - nx * 0.9, lerp(y, ty, 0.5) - ny * 0.9, x - nx, y - ny); g.quadraticCurveTo(x - (tx - x) * 0.12, y - (ty - y) * 0.12, x + nx, y + ny); g.fill();
    }
  }
  g.restore();
  if (f.life > 0.4 && !(away && Math.sin(c.headYaw) < -0.6)) { eye(g, c, -1, s, light, deep); eye(g, c, 1, s, light, deep); muzzle(g, c, s, light); }
  if (ears) for (const i of [0, 1] as const) if (!far(i)) { g.fillStyle = css(PUP_EAR); g.fill(ears[i]); g.strokeStyle = css(PUP_LINE, 0.35); g.lineWidth = 0.9 * s; g.stroke(ears[i]); }

  // liếm chân: bàn chân nằm trước miệng
  if (c.lick > 0.4) { const p = c.paws[1]!; g.fillStyle = css(coat); g.beginPath(); g.ellipse(p.px, p.py - 2.8 * s, 4 * s, 3.4 * s, 0, 0, TAU); g.fill(); g.strokeStyle = css(line, 0.8); g.lineWidth = 0.9 * s; g.stroke(); }
  for (const r of c.rings) if (r.on) pats(g, r.x, r.y - 2 * s, Math.atan2(r.y - c.ground, r.x - mid), r.age / (r.big ? 0.6 : 0.36), s, dog ? PUP_LINE : SYMBI_INK, STICKER);
  if (c.shaking > 0.05) shakes(g, mid, (c.head.y + c.ground) / 2, 37 * s, s, c.time, c.shaking, dog ? PUP_LINE : SYMBI_INK, STICKER);

  // chờ máy: vòng xoay tám chấm trên đầu
  if (c.wait > 0.05) for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, x = c.head.x + Math.cos(a) * 8 * s, y = c.head.y - (dog ? 26 : 35) * s + Math.sin(a) * 4.6 * s, k = ((((a - c.time * 5.2) / TAU) % 1) + 1) % 1, r = (1.1 + 1.1 * k) * s * c.wait;
    g.fillStyle = css(STICKER, c.wait); g.beginPath(); g.arc(x, y, r + 1 * s, 0, TAU); g.fill(); g.fillStyle = css(deep, (0.2 + 0.8 * k) * c.wait); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  for (const m of c.motes) {
    if (!m.on || m.kind === "dust") continue;
    const u = m.age / m.life, a = Math.min(1, (1 - u) * 2.2) * Math.min(1, u * 6);
    if (m.kind === "heart") { const p = heart(g, m.x + Math.sin(m.age * 5) * 2 * s, m.y, m.size * (0.7 + 0.3 * Math.min(1, u * 4))); g.strokeStyle = css(STICKER, a); g.lineWidth = 2.6 * s; g.stroke(p); g.fillStyle = css(SYMBI_TONGUE, a); g.fill(p); }
    else if (m.kind === "zzz") { const z = m.size * (0.5 + 0.7 * u), p = new Path2D(); p.moveTo(m.x - z, m.y - z); p.lineTo(m.x + z, m.y - z); p.lineTo(m.x - z, m.y + z); p.lineTo(m.x + z, m.y + z); g.strokeStyle = css(STICKER, a * 0.9); g.lineWidth = 3.6 * s; g.stroke(p); g.strokeStyle = css(SYMBI_INK, a); g.lineWidth = 1.5 * s; g.stroke(p); }
  }
  if (c.dizzy > 0.1) for (let i = 0; i < 4; i++) { const a = c.time * 5 + i * TAU / 4, x = c.head.x + Math.cos(a) * 19 * s, y = c.head.y - 16 * s + Math.sin(a) * 5 * s, r = 3 * s * c.dizzy, p = new Path2D(); for (let k = 0; k < 10; k++) { const q = k * TAU / 10 + a, R = k % 2 ? r * 0.45 : r; p.lineTo(x + Math.cos(q) * R, y + Math.sin(q) * R); } p.closePath(); g.strokeStyle = css(STICKER); g.lineWidth = 2.4 * s; g.stroke(p); g.fillStyle = css(SYMBI_ENERGY.gold.deep); g.fill(p); }
  if (f.act === "roar" && o.say) { const k = Math.min(1, f.at / 0.12) * Math.min(1, Math.max(0, (1.25 - f.at) / 0.12)); speech(g, c.head.x + Math.cos(c.headYaw) * 6 * s, c.head.y - (dog ? 20 : 30) * s, s, o.say, k * (1 + 0.12 * Math.sin(Math.min(1, f.at / 0.25) * Math.PI)), SYMBI_INK, STICKER); }
  if (o.bones) bones(g, c, light, deep);
  g.restore();
}

function bones(g: C2, c: Beast, light: Rgb, deep: Rgb): void {
  g.strokeStyle = css(light); g.fillStyle = css(deep); g.lineWidth = 1; g.beginPath(); g.moveTo(c.hip.x, c.hip.y); g.lineTo(c.chest.x, c.chest.y); g.lineTo(c.head.x, c.head.y);
  for (const p of c.paws) { g.moveTo(p.jx, p.jy); g.lineTo(p.kx, p.ky); g.lineTo(p.px, p.py); } g.moveTo(c.tail.x[0]!, c.tail.y[0]!); for (let i = 1; i < TAIL; i++) g.lineTo(c.tail.x[i]!, c.tail.y[i]!); g.stroke();
  for (const q of [c.hip, c.chest, c.head]) { g.beginPath(); g.arc(q.x, q.y, 2.4, 0, TAU); g.fill(); g.beginPath(); g.arc(q.x, q.y, q.r, 0, TAU); g.stroke(); }
  for (const p of c.paws) { g.beginPath(); g.arc(p.px, p.py, 2, 0, TAU); g.fill(); g.beginPath(); g.arc(p.kx, p.ky, 1.6, 0, TAU); g.fill(); }
}
