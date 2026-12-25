// Vẽ mèo đen: một bóng đen liền khối, viền sáng mảnh, mắt phát sáng có đồng tử co giãn, vòng cổ có mặt sáng.
import { TAIL, type Cat, type Paw, type Spot } from "../../core/symbi/cat";
import { SYMBI_ENERGY, SYMBI_INK, SYMBI_MAW, SYMBI_SHEEN, SYMBI_TONGUE, SYMBI_TOOTH, type Rgb } from "../../core/symbi/types";
import { css, shadow, type DrawOptions } from "./draw-ink";

type C2 = CanvasRenderingContext2D;
const TAU = Math.PI * 2;
const A = { x: 0, y: 0, z: 0 }, B = { x: 0, y: 0, z: 0 }, D = { x: 0, y: 0, z: 0 };

/** bao ngoài của hai hình tròn: khúc thân thuôn */
function link(a: Spot, b: Spot): Path2D {
  const p = new Path2D(), dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  if (d <= Math.abs(a.r - b.r) + 0.01) { const c = a.r > b.r ? a : b; p.arc(c.x, c.y, c.r, 0, TAU); return p; }
  const t = Math.atan2(dy, dx), k = Math.acos((a.r - b.r) / d);
  p.arc(a.x, a.y, a.r, t + k, t - k + TAU); p.arc(b.x, b.y, b.r, t - k, t + k); p.closePath();
  return p;
}
function limb(p: Paw, s: number): Path2D[] {
  const j = { x: p.jx, y: p.jy, r: (p.front ? 5 : 6.6) * s }, k = { x: p.kx, y: p.ky, r: (p.front ? 3.5 : 4) * s }, e = { x: p.px, y: p.py - 2.4 * s, r: 3.2 * s }, toe = new Path2D();
  toe.ellipse(p.px + 0.6 * s, p.py - 2.1 * s, 4.3 * s, 3.1 * s, 0, 0, TAU);
  return [link(j, k), link(k, e), toe];
}
function tail(c: Cat, s: number): Path2D[] {
  const p = new Path2D(), { x, y } = c.tail, L: number[] = [], R: number[] = [];
  for (let i = 0; i < TAIL; i++) {
    const a = Math.max(0, i - 1), b = Math.min(TAIL - 1, i + 1), dx = x[b]! - x[a]!, dy = y[b]! - y[a]!, l = Math.hypot(dx, dy) || 1, r = (3.5 - 1.1 * (i / TAIL)) * s;
    L.push(x[i]! - (dy / l) * r, y[i]! + (dx / l) * r); R.unshift(x[i]! + (dy / l) * r, y[i]! - (dx / l) * r);
  }
  const run = (q: number[]) => { p.lineTo(q[0]!, q[1]!); for (let i = 2; i < q.length - 2; i += 2) p.quadraticCurveTo(q[i]!, q[i + 1]!, (q[i]! + q[i + 2]!) / 2, (q[i + 1]! + q[i + 3]!) / 2); p.lineTo(q[q.length - 2]!, q[q.length - 1]!); };
  run(L); run(R); p.closePath();
  const tip = new Path2D(); tip.arc(x[TAIL - 1]!, y[TAIL - 1]!, 2.5 * s, 0, TAU);
  return [p, tip];
}
/** tai: tam giác trên mặt cầu đầu, cụp thì ngả ra sau; trả thêm phần lòng tai nếu nhìn thấy */
function ear(c: Cat, side: number): { out: Path2D; inner: Path2D | null } {
  const out = new Path2D(), back = c.ear;
  c.onHead(side * 0.22, 1.12, 0.93, A); c.onHead(side * (1.28 + 0.2 * back), 0.62, 0.93, B); c.onHead(side * (0.98 + 0.7 * back), 1.13 - 0.42 * back, 1.84 - 0.2 * back, D);
  D.y -= c.head.r * 0.2 * (1 - back) * Math.cos(c.headRoll);
  const mx = (A.x + D.x) / 2, my = (A.y + D.y) / 2, nx = (B.x + D.x) / 2, ny = (B.y + D.y) / 2, hx = c.head.x, hy = c.head.y;
  out.moveTo(hx + (A.x - hx) * 0.7, hy + (A.y - hy) * 0.7); out.lineTo(A.x, A.y); out.quadraticCurveTo(mx + (mx - hx) * 0.1, my + (my - hy) * 0.1, D.x, D.y); out.quadraticCurveTo(nx + (nx - hx) * 0.12, ny + (ny - hy) * 0.12, B.x, B.y); out.lineTo(hx + (B.x - hx) * 0.7, hy + (B.y - hy) * 0.7); out.closePath();
  const probe = { x: 0, y: 0, z: 0 }; c.onHead(side * 0.6, 0.35, 1, probe);
  if (probe.z < 0.25) return { out, inner: null };
  const inner = new Path2D(), cx = (A.x + B.x + D.x) / 3, cy = (A.y + B.y + D.y) / 3, k = 0.56, at = (v: number, m: number) => m + (v - m) * k;
  inner.moveTo(at(A.x, cx), at(A.y, cy)); inner.quadraticCurveTo(at(mx, cx), at(my, cy), at(D.x, cx), at(D.y, cy)); inner.quadraticCurveTo(at(nx, cx), at(ny, cy), at(B.x, cx), at(B.y, cy)); inner.closePath();
  return { out, inner };
}

function face(g: C2, c: Cat, s: number, light: Rgb, deep: Rgb): void {
  g.lineCap = "round"; g.lineJoin = "round";
  for (const side of [-1, 1]) {
    c.onHead(side * 0.52 + c.look.x * 0.05, 0.02 - c.look.y * 0.05, 0.95, A);
    if (A.z < 0.12) continue;
    // hướng ngang của mặt tại mắt, để mắt nghiêng và hẹp lại theo góc nhìn
    c.onHead(side * 0.52 + 0.12, 0.02, 0.95, B);
    const tilt = Math.atan2(B.y - A.y, B.x - A.x), flip = Math.cos(tilt) < 0, thin = Math.min(1, 0.35 + A.z * 0.8), w = 4.15 * s * thin, h = 4.7 * s;
    g.save(); g.translate(A.x, A.y); g.rotate(flip ? tilt + Math.PI : tilt);
    if (c.dizzy > 0.5) { g.strokeStyle = css(light); g.lineWidth = 1.3 * s; g.beginPath(); for (let i = 0; i <= 22; i++) { const a = i * 0.52 + side * c.time * 7, q = (0.3 + i * 0.2) * s; g.lineTo(Math.cos(a) * q * thin, Math.sin(a) * q); } g.stroke(); }
    else if (c.happy > 0.5 || c.blink < 0.15) { const u = c.happy > 0.5 ? -1 : 1; g.strokeStyle = css(light, 0.95); g.lineWidth = 1.6 * s; g.beginPath(); g.moveTo(-w, -u * 0.8 * s); g.quadraticCurveTo(0, u * 3.6 * s, w, -u * 0.8 * s); g.stroke(); }
    else {
      const o = Math.max(0.12, c.blink), p = new Path2D(); p.ellipse(0, 0, w, h * o, side * 0.12, 0, TAU);
      g.strokeStyle = css(deep, 0.28); g.lineWidth = 2.6 * s; g.stroke(p);
      const q = g.createRadialGradient(0, h * 0.35, 0, 0, 0, h * 1.1); q.addColorStop(0, css(light)); q.addColorStop(1, css(deep)); g.fillStyle = q; g.fill(p);
      g.save(); g.clip(p);
      g.fillStyle = css(SYMBI_INK); g.beginPath(); g.ellipse(c.look.x * 1.1 * s, c.look.y * 0.9 * s, (0.7 + 2.3 * c.pupil) * s * thin, (3.5 + 0.2 * c.pupil) * s, 0, 0, TAU); g.fill();
      g.fillStyle = css(SYMBI_TOOTH); g.beginPath(); g.arc(-1.2 * s * thin, -1.7 * s, 1.05 * s, 0, TAU); g.fill();
      g.beginPath(); g.arc(1.1 * s * thin, 1.4 * s, 0.5 * s, 0, TAU); g.fill();
      g.restore();
    }
    g.restore();
  }
  // mũi, miệng, ria
  c.onHead(0, -0.36, 1.04, A);
  if (A.z > 0.1) {
    g.fillStyle = css(SYMBI_TONGUE, 0.9); g.beginPath(); g.ellipse(A.x, A.y, 1.6 * s * Math.min(1, A.z + 0.35), 1.1 * s, 0, 0, TAU); g.fill();
    c.onHead(0, -0.62, 1, B);
    if (c.mouth > 0.12) {
      const m = c.mouth, w = 4.6 * s * Math.min(1, B.z + 0.4), h = 6.4 * s * m, p = new Path2D(); p.ellipse(B.x, B.y + h * 0.35, w, h * 0.72, 0, 0, TAU);
      g.fillStyle = css(SYMBI_MAW); g.fill(p); g.save(); g.clip(p);
      g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.ellipse(B.x, B.y + h * 0.92, w * 0.72, h * 0.42, 0, 0, TAU); g.fill();
      g.fillStyle = css(SYMBI_TOOTH); for (const q of [-1, 1]) { g.beginPath(); g.moveTo(B.x + q * w * 0.72, B.y - h * 0.4); g.lineTo(B.x + q * w * 0.3, B.y - h * 0.42); g.lineTo(B.x + q * w * 0.5, B.y + h * 0.16); g.fill(); }
      g.restore();
    } else { g.strokeStyle = css(SYMBI_SHEEN); g.lineWidth = 0.9 * s; g.beginPath(); g.moveTo(B.x - 2.6 * s, B.y - 0.8 * s); g.quadraticCurveTo(B.x - 1.2 * s, B.y + 0.9 * s, B.x, B.y - 0.7 * s); g.quadraticCurveTo(B.x + 1.2 * s, B.y + 0.9 * s, B.x + 2.6 * s, B.y - 0.8 * s); g.stroke(); }
  }
  g.strokeStyle = css(light, 0.5); g.lineWidth = 0.6 * s; g.beginPath();
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) { c.onHead(side * 0.75, -0.36 - i * 0.07, 1, A); if (A.z < 0) continue; c.onHead(side * 1.25, -0.16 - i * 0.2 + Math.sin(c.time * 2 + i) * 0.02, 1.62, B); g.moveTo(A.x, A.y); g.lineTo(B.x, B.y); }
  g.stroke();
}

function heart(g: C2, x: number, y: number, r: number): void { g.beginPath(); g.moveTo(x, y + r); g.bezierCurveTo(x - r * 1.7, y - r * 0.2, x - r * 0.8, y - r * 1.3, x, y - r * 0.4); g.bezierCurveTo(x + r * 0.8, y - r * 1.3, x + r * 1.7, y - r * 0.2, x, y + r); g.fill(); }

export function drawCat(g: C2, c: Cat, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = c.head.r / 13.2, { light, deep } = SYMBI_ENERGY[o.energy];
  g.save(); g.globalAlpha = Math.min(1, f.life * 1.4); g.lineCap = "round"; g.lineJoin = "round";
  const sx = (c.hip.x + c.chest.x) / 2;
  shadow(g, sx + 3 * s, c.ground + 1 * s, 27 * s, 1.05 + Math.abs(Math.cos(c.yaw)) * 0.3, Math.max(0.1, 0.36 - c.high * 0.006));
  for (const r of c.rings) if (r.on) { const u = r.age / (r.big ? 0.6 : 0.36), R = (3 + (r.big ? 36 : 14) * u) * s, a = (1 - u) ** 1.5; g.strokeStyle = css(SYMBI_INK, a * 0.6); g.lineWidth = (1 - u) * 4 * s + 0.6; g.beginPath(); g.arc(r.x, r.y, R, 0, TAU); g.stroke(); g.strokeStyle = css(deep, a); g.lineWidth = (1 - u) * 2 * s + 0.4; g.beginPath(); g.arc(r.x, r.y, R, 0, TAU); g.stroke(); }
  for (const m of c.motes) if (m.on && m.kind === "dust") { const u = m.age / m.life; g.fillStyle = css(SYMBI_SHEEN, 0.3 * (1 - u)); g.beginPath(); g.arc(m.x, m.y, m.size * (0.6 + u), 0, TAU); g.fill(); }

  const skull = new Path2D(); skull.ellipse(c.head.x, c.head.y, c.head.r * 1.05, c.head.r * 0.94, 0, 0, TAU);
  const L = ear(c, -1), R = ear(c, 1), neck = link({ ...c.chest, r: c.chest.r * 0.86 }, { ...c.head, r: c.head.r * 0.6 }), trunk = link(c.hip, c.chest);
  // con vật quay lưng thì đầu nằm sau thân; quay mặt lại thì đầu nằm trước
  const away = Math.sin(c.headYaw) < -0.25, bodyParts = [...tail(c, s), trunk, neck, ...c.paws.flatMap((p) => limb(p, s))], headParts = [L.out, R.out, skull];
  const paint = (parts: Path2D[]) => { g.strokeStyle = css(light, 0.75); g.lineWidth = 2.1 * Math.sqrt(s); for (const p of parts) g.stroke(p); g.fillStyle = css(SYMBI_INK); for (const p of parts) g.fill(p); };
  const all = [...bodyParts, ...headParts];
  g.strokeStyle = css(deep, 0.12); g.lineWidth = 5 * s; for (const p of all) g.stroke(p);
  paint(all);
  // ánh lông trên lưng và khớp chân
  const glow = (q: Spot, a: number) => { const h = g.createRadialGradient(q.x - q.r * 0.4, q.y - q.r * 0.65, 0, q.x - q.r * 0.3, q.y - q.r * 0.4, q.r * 1.1); h.addColorStop(0, css(SYMBI_SHEEN, a)); h.addColorStop(1, css(SYMBI_SHEEN, 0)); return h; };
  g.fillStyle = glow(c.hip, 0.75); g.fill(trunk); g.fillStyle = glow(c.chest, 0.6); g.fill(trunk);
  g.strokeStyle = css(SYMBI_SHEEN, 0.85); g.lineWidth = 0.9 * s; g.beginPath();
  for (const p of c.paws) { g.moveTo(p.px - 1.2 * s, p.py - 0.9 * s); g.lineTo(p.px - 1.2 * s, p.py + 0.3 * s); g.moveTo(p.px + 1.4 * s, p.py - 0.9 * s); g.lineTo(p.px + 1.4 * s, p.py + 0.3 * s); if (!p.front) { g.moveTo(p.kx + 4.6 * s, p.ky - 4 * s); g.arc(p.kx, p.ky - 1 * s, 5.6 * s, -0.6, 0.7); } }
  g.stroke();

  // vòng cổ: ôm theo cổ, mặt sáng đung đưa phía trước
  if (!away) {
    const nx = c.chest.x + (c.head.x - c.chest.x) * 0.36, ny = c.chest.y + (c.head.y - c.chest.y) * 0.36, a = Math.atan2(c.head.y - c.chest.y, c.head.x - c.chest.x) + Math.PI / 2;
    g.save(); g.translate(nx, ny); g.rotate(a); g.strokeStyle = css(deep); g.lineWidth = 2.3 * s; g.beginPath(); g.ellipse(0, 0, 7.2 * s, 2.6 * s, 0, 0, TAU); g.stroke(); g.restore();
    const px = nx + Math.cos(c.yaw) * 6.4 * s, py = ny + 4.4 * s + Math.abs(Math.sin(c.yaw)) * 1.6 * s;
    g.fillStyle = css(deep, 0.3); g.beginPath(); g.arc(px, py, 4.2 * s, 0, TAU); g.fill(); g.fillStyle = css(light); g.beginPath(); g.arc(px, py, 2.3 * s, 0, TAU); g.fill();
  }
  // đầu vẽ lại lên trên, có đường tách mờ khỏi thân
  if (!away) { g.strokeStyle = css(SYMBI_SHEEN, 0.9); g.lineWidth = 1.3 * s; for (const p of headParts) g.stroke(p); g.fillStyle = css(SYMBI_INK); for (const p of headParts) g.fill(p); }
  for (const e of [L, R]) if (e.inner) { g.fillStyle = css(deep, 0.5); g.fill(e.inner); }
  g.fillStyle = glow(c.head, 0.95); g.fill(skull);
  if (f.life > 0.4) face(g, c, s, light, deep);

  // đốm sáng khi chờ máy
  if (c.spark.on > 0.05) for (let i = 7; i >= 0; i--) { const a = c.spark.a - i * 0.17, x = c.head.x + Math.cos(a) * 25 * s, y = c.head.y - 13 * s + Math.sin(a) * 11 * s, k = (1 - i / 8) * c.spark.on; g.fillStyle = css(i ? deep : light, k * (i ? 0.55 : 1)); g.beginPath(); g.arc(x, y, (i ? 2.4 * k : 3) * s, 0, TAU); g.fill(); }
  for (const m of c.motes) {
    if (!m.on || m.kind === "dust") continue;
    const u = m.age / m.life, a = Math.min(1, (1 - u) * 2.2) * Math.min(1, u * 6);
    if (m.kind === "heart") { g.fillStyle = css(SYMBI_TONGUE, a); heart(g, m.x + Math.sin(m.age * 5) * 2 * s, m.y, m.size * (0.7 + 0.3 * Math.min(1, u * 4))); }
    else if (m.kind === "zzz") { const z = m.size * (0.5 + 0.7 * u); for (let q = 0; q < 2; q++) { g.strokeStyle = q ? css(light, a) : css(SYMBI_INK, a * 0.75); g.lineWidth = (q ? 1.3 : 3) * s; g.beginPath(); g.moveTo(m.x - z, m.y - z); g.lineTo(m.x + z, m.y - z); g.lineTo(m.x - z, m.y + z); g.lineTo(m.x + z, m.y + z); g.stroke(); } }
    else if (m.kind === "wave") { const t = m.age - m.vx; if (t <= 0 || t > 0.6) continue; const w = t / 0.6; c.onHead(0, -0.4, 1.3, A); const d = Math.atan2(A.y - c.head.y, A.x - c.head.x); g.strokeStyle = css(deep, 1 - w); g.lineWidth = 2.2 * s * (1 - w) + 0.5; g.beginPath(); g.arc(c.head.x, c.head.y, c.head.r * (1.35 + w * 1.3), d - 0.5, d + 0.5); g.stroke(); }
  }
  if (c.dizzy > 0.1) for (let i = 0; i < 4; i++) { const a = c.time * 5 + i * TAU / 4, x = c.head.x + Math.cos(a) * 17 * s, y = c.head.y - 14 * s + Math.sin(a) * 5 * s, r = 2.7 * s * c.dizzy; g.fillStyle = css(light, 0.95); g.beginPath(); for (let k = 0; k < 10; k++) { const q = k * TAU / 10 + a, R2 = k % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(q) * R2, y + Math.sin(q) * R2); } g.fill(); }
  if (o.bones) {
    g.strokeStyle = css(light); g.fillStyle = css(deep); g.lineWidth = 1; g.beginPath(); g.moveTo(c.hip.x, c.hip.y); g.lineTo(c.chest.x, c.chest.y); g.lineTo(c.head.x, c.head.y);
    for (const p of c.paws) { g.moveTo(p.jx, p.jy); g.lineTo(p.kx, p.ky); g.lineTo(p.px, p.py); } g.moveTo(c.tail.x[0]!, c.tail.y[0]!); for (let i = 1; i < TAIL; i++) g.lineTo(c.tail.x[i]!, c.tail.y[i]!); g.stroke();
    for (const q of [c.hip, c.chest, c.head]) { g.beginPath(); g.arc(q.x, q.y, 2.4, 0, TAU); g.fill(); g.beginPath(); g.arc(q.x, q.y, q.r, 0, TAU); g.stroke(); }
    for (const p of c.paws) { g.beginPath(); g.arc(p.px, p.py, 2, 0, TAU); g.fill(); g.beginPath(); g.arc(p.kx, p.ky, 1.6, 0, TAU); g.fill(); }
  }
  g.restore();
}
