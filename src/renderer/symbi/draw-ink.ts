// Vẽ Mực, sinh vật gốc của Agent Island: thân chuông màu chàm, chỏm xoắn trên đầu, hai mắt đèn lồng tròn, đốm sáng và xúc tu có ngọn phát sáng.
import { NODES, type Creature, type Tendril } from "../../core/symbi/creature";
import { MUC_BELLY, MUC_BODY, MUC_DEEP, MUC_GLOSS, SYMBI_ENERGY, SYMBI_INK, type Rgb, type SymbiEnergy } from "../../core/symbi/types";

type C2 = CanvasRenderingContext2D;
export const css = (c: Rgb, a = 1) => `rgb(${c[0]} ${c[1]} ${c[2]} / ${a})`;
const LOBES = 16, TAU = Math.PI * 2;
const bx = new Float32Array(LOBES), by = new Float32Array(LOBES);
const lx = new Float32Array(NODES), ly = new Float32Array(NODES), qx = new Float32Array(NODES), qy = new Float32Array(NODES);

export interface DrawOptions { energy: SymbiEnergy; scale: number; bones?: boolean }

/** bóng đổ mềm trên mặt đất */
export function shadow(g: C2, x: number, y: number, r: number, wide: number, a: number): void {
  g.save(); g.translate(x, y); g.scale(wide, 0.42);
  const sh = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  sh.addColorStop(0, css(SYMBI_INK, a)); sh.addColorStop(0.6, css(SYMBI_INK, a * 0.42)); sh.addColorStop(1, css(SYMBI_INK, 0));
  g.fillStyle = sh; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.restore();
}

/** đường cong mượt qua các điểm */
function curve(p: Path2D, x: Float32Array, y: Float32Array, n: number, back: boolean): void {
  const at = (i: number) => (back ? n - 1 - i : i);
  p.lineTo(x[at(0)]!, y[at(0)]!);
  for (let i = 1; i < n - 1; i++) { const a = at(i), b = at(i + 1); p.quadraticCurveTo(x[a]!, y[a]!, (x[a]! + x[b]!) / 2, (y[a]! + y[b]!) / 2); }
  p.lineTo(x[at(n - 1)]!, y[at(n - 1)]!);
}

/** xúc tu mềm, ngọn tròn */
function tendril(t: Tendril, s: number): Path2D {
  const p = new Path2D(), n = NODES;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = t.px[b]! - t.px[a]!, dy = t.py[b]! - t.py[a]!, l = Math.hypot(dx, dy) || 1, u = i / (n - 1);
    const r = s * t.thick * (1.5 + 3.7 * (1 - u) ** 1.2);
    lx[i] = t.px[i]! - (dy / l) * r; ly[i] = t.py[i]! + (dx / l) * r; qx[i] = t.px[i]! + (dy / l) * r; qy[i] = t.py[i]! - (dx / l) * r;
  }
  p.moveTo(lx[0]!, ly[0]!);
  curve(p, lx, ly, n, false); curve(p, qx, qy, n, true); p.closePath();
  return p;
}

/** thân chuông: vòm tròn ở trên, vành loe gợn sóng ở dưới */
function bell(c: Creature): Path2D {
  const p = new Path2D(), kx = 1 + c.squash * 0.75, ky = 1 - c.squash, cl = Math.cos(c.lean), sl = Math.sin(c.lean), long = 1 + c.stretch * 0.7, thin = 1 - c.stretch * 0.3;
  for (let i = 0; i < LOBES; i++) {
    const a = (i / LOBES) * TAU, ca = Math.cos(a), sa = Math.sin(a), low = Math.max(0, sa);
    const r = c.r * (1 + (i % 2 ? 0.09 : -0.05) * low + 0.025 * Math.sin(a * 3 + c.time * 1.9)) + (i % 2 ? 0.45 : -0.08) * c.spike * c.r;
    const x = ca * r * kx * (1.04 + 0.2 * low * (1 - low) * 4 * 0.5), y = sa * r * ky * (sa > 0 ? 0.82 : 1.12);
    const u = (x * cl + y * sl) * long, v = (-x * sl + y * cl) * thin;
    bx[i] = c.x + u * cl - v * sl; by[i] = c.y + u * sl + v * cl;
  }
  p.moveTo((bx[LOBES - 1]! + bx[0]!) / 2, (by[LOBES - 1]! + by[0]!) / 2);
  for (let i = 0; i < LOBES; i++) { const j = (i + 1) % LOBES; p.quadraticCurveTo(bx[i]!, by[i]!, (bx[i]! + bx[j]!) / 2, (by[i]! + by[j]!) / 2); }
  p.closePath();
  return p;
}

/** chỏm xoắn: ngả ngược chiều chạy, cụp xuống khi ngủ */
function curl(c: Creature, s: number): { path: Path2D; x: number; y: number } {
  const f = c.frame!, k = c.r / 21, bend = Math.max(-1, Math.min(1, -f.vx * 0.0014)) * 12 * k + Math.sin(c.time * 1.8) * 1.6 * k, drop = c.face.sleepy * 9 * k;
  const x = c.x, y = c.y - c.r * 0.98 * (1 - c.squash), tx = x + 7 * k + bend, ty = y - 15 * k + drop, p = new Path2D();
  p.moveTo(x - 8 * k, y + 5 * k);
  p.bezierCurveTo(x - 4 * k, y - 3 * k, x - 5 * k + bend * 0.5, ty + 2 * k, tx, ty);
  p.bezierCurveTo(tx + 6 * k, ty + 1 * k, tx + 5 * k, ty + 8 * k, tx, ty + 6 * k);
  p.bezierCurveTo(x + 3 * k + bend * 0.4, ty + 8 * k, x + 5 * k, y - 2 * k, x + 9 * k, y + 5 * k);
  p.closePath();
  return { path: p, x: tx + 1.6 * s, y: ty + 3.4 * k };
}

/** mắt đèn lồng: tròng tròn phát sáng, con ngươi liếc theo chuột */
function eye(g: C2, side: number, c: Creature, s: number, light: Rgb, deep: Rgb): void {
  const f = c.face, R = 5.7 * s * (1 + 0.14 * f.mouth);
  g.save(); g.translate(side * 8.2 * s, -1.5 * s); g.lineCap = "round";
  g.strokeStyle = css(light);
  if (f.dizzy > 0.5) {
    g.lineWidth = 1.4 * s; g.beginPath();
    for (let i = 0; i <= 22; i++) { const a = i * 0.55 + c.time * 7 * side, r = (0.3 + i * 0.24) * s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    g.stroke();
  } else if (f.happy > 0.5 || f.open < 0.14) {
    const up = f.happy > 0.5 ? -1 : 1;
    g.lineWidth = 1.9 * s; g.beginPath(); g.moveTo(-4.4 * s, 0); g.quadraticCurveTo(0, up * 4.8 * s, 4.4 * s, 0); g.stroke();
  } else {
    g.scale(1, f.open);
    g.fillStyle = css(deep, 0.2 + 0.25 * c.glow); g.beginPath(); g.arc(0, 0, R * 1.3, 0, TAU); g.fill();
    const q = g.createRadialGradient(-R * 0.2, -R * 0.3, 0, 0, 0, R);
    q.addColorStop(0, css(light)); q.addColorStop(0.6, css(light)); q.addColorStop(1, css(deep));
    g.fillStyle = q; g.beginPath(); g.arc(0, 0, R, 0, TAU); g.fill();
    const x = f.look.x * 2 * s, y = f.look.y * 1.8 * s;
    g.fillStyle = css(MUC_DEEP); g.beginPath(); g.arc(x, y, (2.7 - 0.7 * f.angry) * s, 0, TAU); g.fill();
    g.fillStyle = css(MUC_GLOSS); g.beginPath(); g.arc(x - 1.1 * s, y - 1.2 * s, 0.9 * s, 0, TAU); g.fill();
    // mí trên nghiêng khi tập trung
    if (f.angry > 0.05) { g.fillStyle = css(MUC_BODY); g.save(); g.beginPath(); g.arc(0, 0, R * 1.32, 0, TAU); g.clip(); g.rotate(-side * 0.32 * f.angry); g.fillRect(-R * 2, -R * 2.2, R * 4, R * (0.8 + 0.8 * f.angry)); g.restore(); }
  }
  g.restore();
}

/** miệng nhỏ: nét cười, mở tròn khi gọi */
function mouth(g: C2, c: Creature, s: number): void {
  const m = c.face.mouth, y = 6.4 * s;
  if (m > 0.15) { g.fillStyle = css(MUC_DEEP); g.beginPath(); g.ellipse(0, y + 1.6 * s * m, (1.6 + 2.2 * m) * s, (1 + 3.6 * m) * s, 0, 0, TAU); g.fill(); return; }
  g.strokeStyle = css(MUC_DEEP); g.lineWidth = 1.4 * s; g.beginPath(); g.moveTo(-2.3 * s, y); g.quadraticCurveTo(0, y + (1.8 + 1.6 * c.face.happy) * s, 2.3 * s, y); g.stroke();
}

/** Vẽ ở hệ toạ độ màn hình; người gọi đã dịch gốc và xóa khung cũ. */
export function drawInk(g: C2, c: Creature, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = o.scale * (1 - 0.42 * f.small), { light, deep } = SYMBI_ENERGY[o.energy], T = c.tendrils, grown = Math.min(1, f.life);
  g.lineCap = "round"; g.lineJoin = "round";
  shadow(g, c.x + 4 * s, c.ground + 5 * s, 35 * s * f.life * (1 - 0.18 * f.curl), 1 + c.stretch * 0.4, 0.3);

  for (const r of c.rings) {
    if (!r.on) continue;
    const u = r.age / (r.big ? 0.6 : 0.38), R = (r.big ? 8 + 40 * u : 3 + 15 * u) * s, a = (1 - u) ** 1.5;
    g.strokeStyle = css(MUC_BODY, a * 0.7); g.lineWidth = (1 - u) * 5 * s + 0.6; g.beginPath(); g.arc(r.x, r.y, R, 0, TAU); g.stroke();
    g.strokeStyle = css(light, a * 0.9); g.lineWidth = (1 - u) * 1.8 * s + 0.4; g.beginPath(); g.arc(r.x, r.y, R, 0, TAU); g.stroke();
  }

  const body = bell(c), top = curl(c, s), limbs = T.map((t) => tendril(t, s * Math.min(1, f.life * 1.1))), drops = new Path2D();
  for (const d of c.drops) if (d.on) { drops.moveTo(d.x + d.r, d.y); drops.arc(d.x, d.y, d.r, 0, TAU); }
  const all = [...limbs, drops, top.path, body];
  // viền sáng nằm dưới: chỉ mép ngoài cùng còn thấy, rõ trên cả nền tối lẫn nền sáng
  g.strokeStyle = css(MUC_GLOSS, 0.7); g.lineWidth = 1.7 * Math.sqrt(s); for (const p of all) g.stroke(p);
  const reach = 62 * s, limb = g.createRadialGradient(c.x, c.y, c.r * 0.6, c.x, c.y, reach);
  limb.addColorStop(0, css(MUC_DEEP)); limb.addColorStop(1, css(MUC_BELLY));
  g.fillStyle = limb; for (const p of limbs) g.fill(p); g.fill(drops);

  // ngọn xúc tu phát sáng, hai khoang nhạt trên thân xúc tu
  if (f.curl < 0.85) for (const t of T) {
    const n = NODES - 1, a = grown * (1 - f.curl);
    g.fillStyle = css(deep, 0.32 * a * (0.6 + c.glow)); g.beginPath(); g.arc(t.px[n]!, t.py[n]!, 4.6 * s, 0, TAU); g.fill();
    g.fillStyle = css(light, a); g.beginPath(); g.arc(t.px[n]!, t.py[n]!, 2.1 * s, 0, TAU); g.fill();
    g.fillStyle = css(light, 0.5 * a); g.beginPath();
    for (const i of [4, 6]) { g.moveTo(t.px[i]! + 0.9 * s, t.py[i]!); g.arc(t.px[i]!, t.py[i]!, 0.9 * s, 0, TAU); }
    g.fill();
  }

  const skin = g.createLinearGradient(0, c.y - c.r * 1.5, 0, c.y + c.r);
  skin.addColorStop(0, css(MUC_DEEP)); skin.addColorStop(0.45, css(MUC_BODY)); skin.addColorStop(1, css(MUC_BELLY));
  g.fillStyle = skin; g.fill(top.path); g.fill(body);
  g.fillStyle = css(light, 0.55 + 0.45 * c.glow); g.beginPath(); g.arc(top.x, top.y, 1.9 * s * grown, 0, TAU); g.fill();

  const face = f.act === "purr" ? Math.cos(c.turn) : 1;
  g.save(); g.clip(body);
  const hl = g.createRadialGradient(c.x - c.r * 0.4, c.y - c.r * 0.7, 0, c.x - c.r * 0.4, c.y - c.r * 0.7, c.r);
  hl.addColorStop(0, css(MUC_GLOSS, 0.6)); hl.addColorStop(1, css(MUC_GLOSS, 0));
  g.fillStyle = hl; g.fillRect(c.x - c.r * 2, c.y - c.r * 2, c.r * 4, c.r * 4);
  // đốm sáng trên trán, nhấp nháy lệch nhau
  for (let i = 0; i < 5; i++) {
    const a = -2.35 + i * 0.4;
    g.fillStyle = css(light, 0.3 + 0.45 * c.glow * (0.5 + 0.5 * Math.sin(c.time * 2.2 + i * 1.7)));
    g.beginPath(); g.arc(c.x + Math.cos(a) * c.r * 0.74, c.y + Math.sin(a) * c.r * 0.84, (i % 2 ? 0.9 : 1.4) * s, 0, TAU); g.fill();
  }
  if (face > 0.05 && f.life > 0.45) {
    g.translate(c.x + c.face.look.x * 2.6 * s + (f.act === "purr" ? Math.sin(c.turn) * c.r * 0.8 : 0), c.y + (1 + c.face.look.y * 2 + c.face.sleepy * 2) * s);
    g.rotate(f.act === "dizzy" ? c.turn : c.face.look.x * 0.06);
    g.scale(face * grown * (1 + c.squash * 0.5), grown * (1 - c.squash * 0.8));
    eye(g, -1, c, s, light, deep); eye(g, 1, c, s, light, deep); mouth(g, c, s);
  }
  g.restore();
  if (o.bones) bones(g, c, light, deep);
}

/** khung xương, chỗ chân bám và vận tốc: cho khung thử trong Cài đặt */
function bones(g: C2, c: Creature, light: Rgb, deep: Rgb): void {
  const f = c.frame!;
  g.lineWidth = 1; g.strokeStyle = css(light, 0.9); g.fillStyle = css(deep);
  for (const t of c.tendrils) {
    g.beginPath(); for (let i = 0; i < NODES; i++) g.lineTo(t.px[i]!, t.py[i]!); g.stroke();
    for (let i = 0; i < NODES; i++) { g.beginPath(); g.arc(t.px[i]!, t.py[i]!, 1.8, 0, TAU); g.fill(); }
    if (!t.free) { g.beginPath(); g.arc(t.fx, t.fy, 4.5, 0, TAU); g.stroke(); }
  }
  g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(c.x + f.vx * 0.12, c.y + f.vy * 0.12); g.strokeStyle = css(deep); g.lineWidth = 2; g.stroke();
}
