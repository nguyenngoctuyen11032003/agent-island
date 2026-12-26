// Vẽ Venom: đen tuyền, bóng loáng, cùng kiểu với tua ở đảo thu nhỏ (thân đen, vệt sáng lệch trên-trái, tơ nhớt mắc giữa các tua), mắt trắng xếch.
import { Blob } from "../../core/symbi/blob";
import { SYMBI_ENERGY, SYMBI_MAW, SYMBI_TONGUE, SYMBI_TOOTH, VENOM_BLACK, VENOM_GLOSS, VENOM_RIM, type Rgb } from "../../core/symbi/types";
import { NODES, type Arm, type V3, type VenomPet } from "../../core/symbi/venom-pet";
import { css, outline, ribbon, shadow, shakes, TAU, ticks, type C2, type DrawOptions } from "./kit";

const blob = new Blob(72);
const A: V3 = { x: 0, y: 0, z: 0 }, B: V3 = { ...A }, C: V3 = { ...A }, D: V3 = { ...A };
/** khối đầu: từ (trước, lên, bán kính) tới (trước, lên, bán kính) */
const SKULL: readonly (readonly [number, number, number, number, number, number])[] = [[-0.45, 0.22, 0.62, 0.1, 0.12, 0.92], [0.1, 0.1, 0.9, 0.8, -0.2, 0.52], [0.8, -0.2, 0.5, 1.42, -0.42, 0.1]];

/** thuôn dần, ngọn nhọn như kim */
const taper = (w: number) => (u: number) => w * (0.05 + 0.95 * (1 - u ** 1.25) ** 1.05);

/** Bề mặt nhớt ướt: dải sáng mềm, một vệt sáng gắt, và đốm sáng trôi chầm chậm từ gốc ra ngọn như chất lỏng đang chảy trong tua. */
function gloss(g: C2, a: Arm, w: number, k: number, t0: number): void {
  const t = taper(w), bell = (u: number, m: number, r: number) => Math.max(0, 1 - ((u - m) / r) ** 2), flow = 0.12 + 0.62 * ((t0 * 0.16 + a.phase) % 1), fade = Math.sin(((t0 * 0.16 + a.phase) % 1) * Math.PI);
  g.fillStyle = css(VENOM_GLOSS, 0.15 * k); g.fill(ribbon(a.px, a.py, 0, 13, (u) => t(u) * 0.34 * Math.sin(Math.min(1, u / 0.86) * Math.PI) ** 0.8, (u) => t(u) * 0.34));
  g.fillStyle = css(VENOM_GLOSS, 0.85 * k); g.fill(ribbon(a.px, a.py, 2, 11, (u) => t(u) * (0.11 * Math.sin(Math.min(1, Math.max(0, (u - 0.1) / 0.62)) * Math.PI) + 0.14 * fade * bell(u, flow, 0.16)), (u) => t(u) * 0.42));
  // ánh lạnh hắt từ dưới lên: cho thấy tua tròn chứ không dẹt
  g.fillStyle = css(VENOM_RIM, 0.22 * k); g.fill(ribbon(a.px, a.py, 1, 12, (u) => t(u) * 0.09 * Math.sin(Math.min(1, u / 0.8) * Math.PI), (u) => -t(u) * 0.62));
}

/** tơ nhớt mắc giữa hai tua gần nhau: dãn thì mảnh dần rồi đứt */
function webs(c: VenomPet, s: number, p: Path2D): void {
  const n = c.arms.length;
  for (let i = 0; i < n; i++) {
    const a = c.arms[i]!, b = c.arms[(i + 3) % n]!;
    for (const [k, m] of [[3, 4]] as const) {
      const x0 = a.px[k]!, y0 = a.py[k]!, x1 = b.px[m]!, y1 = b.py[m]!, d = Math.hypot(x1 - x0, y1 - y0);
      if (d < 5 * s || d > 30 * s) continue;
      const w = Math.sin(((d / s - 5) / 25) * Math.PI) * 0.75 * s, sag = 6 * s * (1 - d / (46 * s)), mx = (x0 + x1) / 2, my = (y0 + y1) / 2 + sag, nx = (-(y1 - y0) / d) * w * 2.2, ny = ((x1 - x0) / d) * w * 2.2;
      p.moveTo(x0 + nx, y0 + ny); p.quadraticCurveTo(mx, my + w * 0.3, x1 + nx, y1 + ny); p.lineTo(x1 - nx, y1 - ny); p.quadraticCurveTo(mx, my - w * 0.3, x0 - nx, y0 - ny); p.closePath();
    }
  }
}

function eyes(g: C2, c: VenomPet, light: Rgb, deep: Rgb): void {
  const s = c.r / 15.5, o = c.open * (1 - 0.35 * c.happy), happy = c.happy > 0.5;
  for (const q of [-1, 1]) {
    c.onHead(0.62, q * 0.7, 0.02, D);
    const seen = Math.min(1, Math.max(0, (D.z + 0.16) * 4));
    if (seen <= 0) continue;
    c.onHead(1.06, q * 0.26, -0.26, A); c.onHead(-0.02, q * 0.86, 0.42 + 0.1 * c.angry, B);
    g.globalAlpha *= seen;
    if (c.dizzy > 0.5) {
      g.strokeStyle = css(light); g.lineWidth = 1.5 * s; g.lineCap = "round"; g.beginPath();
      for (let i = 0; i <= 22; i++) { const a = i * 0.55 + c.time * 7 * q, r = (0.3 + i * 0.2) * s; g.lineTo(D.x + Math.cos(a) * r, D.y + Math.sin(a) * r); } g.stroke();
    } else if (happy || o < 0.12) {
      // cười: mắt cong vồng lên; ngủ: một nét khép
      c.onHead(0.6, q * 0.72, happy ? 0.62 : -0.12, C);
      g.strokeStyle = css(light, happy ? 1 : 0.75); g.lineWidth = (happy ? 2 : 1.2) * s; g.lineCap = "round"; g.beginPath(); g.moveTo(A.x, A.y); g.quadraticCurveTo(C.x, C.y, B.x, B.y); g.stroke();
    } else {
      const p = new Path2D(); p.moveTo(A.x, A.y);
      // mí trên gần thẳng (xếch), mí dưới cong đầy
      c.onHead(0.62, q * 0.6, 0.1 + 0.26 * o - 0.12 * c.angry, C); p.quadraticCurveTo(C.x, C.y, B.x, B.y);
      c.onHead(0.44, q * 0.98, 0.1 - 0.62 * o, C); p.quadraticCurveTo(C.x, C.y, A.x, A.y); p.closePath();
      if (c.glow > 0.05) { g.strokeStyle = css(deep, 0.22 * c.glow); g.lineWidth = 4.5 * s; g.lineJoin = "round"; g.stroke(p); }
      const m = g.createLinearGradient(A.x, A.y, B.x, B.y); m.addColorStop(0, css(light)); m.addColorStop(0.55, css(light)); m.addColorStop(1, css(deep)); g.fillStyle = m; g.fill(p);
    }
    g.globalAlpha /= seen;
  }
}

/** miệng há: họng đỏ thẫm, hai hàm răng nhọn, lưỡi dài cong */
function maw(g: C2, c: VenomPet): void {
  const m = c.jaw, s = c.r / 15.5;
  if (m < 0.06) return;
  c.onHead(0.18, 0.78, -0.3 - 0.1 * m, A); c.onHead(1.36, 0.06, -0.42 + 0.1 * m, B); c.onHead(0.18, -0.78, -0.3 - 0.1 * m, C); c.onHead(1.02, 0, -0.55 - 1.02 * m, D);
  const p = new Path2D(); p.moveTo(A.x, A.y); p.lineTo(B.x, B.y); p.lineTo(C.x, C.y); p.lineTo(D.x, D.y); p.closePath();
  g.fillStyle = css(SYMBI_MAW); g.fill(p);
  g.save(); g.clip(p);
  const lick = Math.sin(c.time * 16) * 1.6 * s, tx = (A.x + C.x) / 2, ty = (A.y + C.y) / 2 + 3 * s;
  g.strokeStyle = css(SYMBI_TONGUE); g.lineWidth = 5 * s * m; g.lineCap = "round"; g.beginPath(); g.moveTo(tx, ty); g.quadraticCurveTo((tx + D.x) / 2, (ty + D.y) / 2 + lick, (D.x + B.x) / 2 + (D.x - tx) * 0.1, (D.y * 0.7 + B.y * 0.3) + lick); g.stroke();
  g.fillStyle = css(SYMBI_TOOTH);
  const row = (a: V3, b: V3, sign: number, n: number) => { const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1, h = 5.2 * s * Math.min(1, m * 1.4); if (l < 3 * s) return; const nx = (-dy / l) * sign, ny = (dx / l) * sign; g.beginPath(); for (let i = 0; i < n; i++) { const u0 = i / n, u1 = (i + 0.9) / n, um = (i + 0.4) / n, k = h * (0.6 + 0.5 * Math.sin(i * 2.1 + 1)); g.moveTo(a.x + dx * u0, a.y + dy * u0); g.lineTo(a.x + dx * um + nx * k, a.y + dy * um + ny * k); g.lineTo(a.x + dx * u1, a.y + dy * u1); } g.fill(); };
  // răng quay vào trong miệng, dù đầu quay bên nào
  const cx = (A.x + B.x + C.x + D.x) / 4, cy = (A.y + B.y + C.y + D.y) / 4, inward = (a: V3, b: V3) => ((b.x - a.x) * (cy - a.y) - (b.y - a.y) * (cx - a.x) > 0 ? 1 : -1);
  row(A, B, inward(A, B), 6); row(C, B, inward(C, B), 6); row(A, D, inward(A, D), 5); row(C, D, inward(C, D), 5);
  g.restore();
}

/** thớ cơ chạy từ mõm ra sau gáy, bắt sáng */
function sinew(g: C2, c: VenomPet, k: number): void {
  const s = c.r / 15.5, px = new Float32Array(10), py = new Float32Array(10);
  for (let i = 0; i < 6; i++) {
    const phi = -1.25 + i * 0.5; let see = 0;
    for (let j = 0; j < 10; j++) {
      const t = 0.1 + (j / 9) * 0.86, f = 1.3 - 2.35 * t, rho = Math.sin(Math.PI * (0.06 + 0.74 * t)) ** 0.85;
      c.onHead(f, Math.sin(phi) * rho * 0.9, Math.cos(phi) * rho * 0.92 - 0.34 + 0.55 * t, A); px[j] = A.x; py[j] = A.y; see += A.z;
    }
    if (see < 0.2) continue;
    const bright = i % 2 ? 0.75 : 0.34, w = (i % 2 ? 0.62 : 1.35) * s;
    g.fillStyle = css(VENOM_GLOSS, bright * k); g.fill(ribbon(px, py, 0, 9, (u) => w * Math.sin(Math.min(1, u * 1.15) * Math.PI) + 0.05));
  }
}

/** Vẽ ở hệ toạ độ màn hình; người gọi đã dịch gốc và xóa khung cũ. */
export function drawVenomPet(g: C2, c: VenomPet, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = c.r / 15.5, { light, deep } = SYMBI_ENERGY[o.energy], solid = Math.min(1, f.life * 1.5);
  g.save(); g.globalAlpha = solid; g.lineCap = "round"; g.lineJoin = "round";
  shadow(g, c.x + 2 * s, c.ground + 6 * s, 40 * s, 1 + c.stretch * 0.35 + 0.1 * c.coiled, 0.34);
  for (const r of c.rings) if (r.on) ticks(g, r.x, r.y, r.age / (r.big ? 0.6 : 0.34), s, r.big, VENOM_BLACK, VENOM_GLOSS);

  // thân + đầu + gốc tua: một khối liền
  blob.begin(c.x, c.y, 1.5 * s);
  blob.add(c.x - c.side * 9 * s, c.y + 3 * s, 10 * s, c.x + c.side * 2 * s, c.y + 2 * s, 11.5 * s, 0.1);
  for (const [f0, u0, r0, f1, u1, r1] of SKULL) { c.onHead(f0, 0, u0, A); c.onHead(f1, 0, u1 + (f1 > 1 ? 0.12 * c.jaw : 0), B); blob.add(A.x, A.y, r0 * c.r, B.x, B.y, r1 * c.r, 4 * s); }
  if (c.jaw > 0.05) { c.onHead(0.1, 0, -0.4, A); c.onHead(1.06, 0, -0.62 - 1.06 * c.jaw, B); blob.add(A.x, A.y, 0.52 * c.r, B.x, B.y, 0.14 * c.r, 3 * s); }
  if (c.coiled > 0.2) blob.add(c.x - 17 * s, c.y + 17 * s, 8 * s * c.coiled, c.x + 17 * s, c.y + 17 * s, 8 * s * c.coiled, 6 * s);
  for (const a of c.arms) for (let k = 0; k < 3; k++) { const t = taper(a.thick * s); blob.add(a.px[k]!, a.py[k]!, t(k / (NODES - 1)), a.px[k + 1]!, a.py[k + 1]!, t((k + 1) / (NODES - 1)), 5 * s); }
  const body = outline(blob), limbs = c.arms.map((a) => ribbon(a.px, a.py, 0, NODES - 1, taper(a.thick * s))), silk = new Path2D();
  for (const d of c.drops) if (d.on) { silk.moveTo(d.x + d.r, d.y); silk.arc(d.x, d.y, d.r, 0, TAU); }
  if (f.life > 0.6) webs(c, s, silk);

  // viền sáng mảnh nằm dưới cùng: tách khỏi nền tối, không thấy trên nền sáng
  g.strokeStyle = css(VENOM_RIM, 0.5); g.lineWidth = 1.5 * Math.sqrt(s); for (const p of limbs) g.stroke(p); g.stroke(body); g.lineWidth = 0.7; g.stroke(silk);
  g.fillStyle = css(VENOM_BLACK); g.fill(silk);
  const arm = (i: number) => { g.fillStyle = css(VENOM_BLACK); g.fill(limbs[i]!); gloss(g, c.arms[i]!, c.arms[i]!.thick * s, solid * (c.arms[i]!.front ? 1 : 0.6), f.calm ? 0 : c.time); };
  c.arms.forEach((a, i) => { if (!a.front) arm(i); });
  g.fillStyle = css(VENOM_BLACK); g.fill(body);
  c.arms.forEach((a, i) => { if (a.front) arm(i); });

  // đầu nằm trên các tua
  blob.begin(c.hx, c.hy, 1.2 * s);
  for (const [f0, u0, r0, f1, u1, r1] of SKULL) { c.onHead(f0, 0, u0, A); c.onHead(f1, 0, u1 + (f1 > 1 ? 0.12 * c.jaw : 0), B); blob.add(A.x, A.y, r0 * c.r, B.x, B.y, r1 * c.r, 3.5 * s); }
  const head = outline(blob);
  g.fillStyle = css(VENOM_BLACK); g.fill(head);
  if (f.life > 0.45) {
    maw(g, c);
    g.save(); g.clip(head); sinew(g, c, 0.9); eyes(g, c, light, deep); g.restore();
  }
  if (c.happy > 0.05) shakes(g, c.x, c.y, 58 * s, s, c.time, c.happy, VENOM_BLACK, VENOM_GLOSS);
  if (c.jaw > 0.1 && f.act === "roar") { // sóng âm phía trước miệng
    c.onHead(1.2, 0, -0.5, A); const d = Math.atan2(A.y - c.hy, A.x - c.hx), p = new Path2D();
    for (let i = 0; i < 3; i++) { const R = (30 + i * 8 + ((f.at * 26) % 8)) * s, h = 0.36 - i * 0.03; p.moveTo(c.hx + Math.cos(d - h) * R, c.hy + Math.sin(d - h) * R); p.arc(c.hx, c.hy, R, d - h, d + h); }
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
