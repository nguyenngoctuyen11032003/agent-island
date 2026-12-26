// Phần vẽ chung của mèo và chó: nặn thân, chân, đuôi, đầu bằng clay.ts theo bộ xương, rồi vẽ nét các chi tiết mảnh (mắt, mũi, ria, lưỡi) lên trên. Da lông và mặt mũi từng con: draw-cat.ts, draw-dog.ts.
import { TAIL, type Beast, type Pt } from "../../core/symbi/beast";
import { createClay, type Clay, type Look, type Tint } from "../../core/symbi/clay";
import { SYMBI_ENERGY, SYMBI_INK, SYMBI_TONGUE, type Rgb } from "../../core/symbi/types";
import { createClayCanvas } from "./clay-canvas";
import { castShadow, css, pats, shakes, speech, TAU, type C2, type DrawOptions } from "./kit";

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const ramp = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const A: Pt = { x: 0, y: 0, z: 0 }, B: Pt = { ...A }, D: Pt = { ...A };

export interface Skin {
  look: Look; /** lông thân; đuôi; chân; bàn chân */ coat(c: Beast): Tint; tail(c: Beast): Tint; leg: Tint; paw: Tint;
  /** bán kính (đơn vị thân): đùi trên, gối, cổ chân sau, bàn; vai, khuỷu, cổ chân trước, bàn; đuôi gốc, ngọn; cổ */
  r: { hind: readonly [number, number, number, number]; fore: readonly [number, number, number, number]; tail: readonly [number, number]; neck: number };
  /** nặn thêm vào thân (ngực, bụng), và cả cái đầu */
  body?(k: Clay, c: Beast, s: number): void; head(k: Clay, c: Beast, s: number, detail: number): void;
  /** nét vẽ trên mặt */
  face(g: C2, c: Beast, s: number, see: (p: Pt, slack?: number) => number, o: DrawOptions): void;
  /** có thì nét mặt bị cắt đúng theo hình cái đầu (không thò ra nền, chân che tới đâu khuất tới đó), còn phần vươn khỏi đầu (ria, lưỡi liếm) vẽ ở đây */
  over?(g: C2, c: Beast, s: number, see: (p: Pt, slack?: number) => number, o: DrawOptions): void;
  ink: Rgb; paper: Rgb; dust: Rgb;
}

/** đặt bút lên mặt đầu ở góc (a sang phải, e lên), bán kính k: hình phẳng vẽ sau đó tự dẹt dần khi quay đi; trả về độ hướng về người xem */
export function onFace(g: C2, c: Beast, a: number, e: number, k = 0.97): number {
  const r = c.head.r * k * 0.5985;
  c.onHead(a + 0.3, e, k, A); c.onHead(a - 0.3, e, k, B); const ux = (A.x - B.x) / r / Math.cos(e), uy = (A.y - B.y) / r / Math.cos(e);
  c.onHead(a, e + 0.3, k, A); c.onHead(a, e - 0.3, k, B); const vx = (B.x - A.x) / r, vy = (B.y - A.y) / r;
  c.onHead(a, e, k, D); g.transform(ux, uy, vx, vy, D.x, D.y); return D.z;
}

const clay = createClay(), canvas = createClayCanvas();
/** viền sáng co theo cỡ thú, không thì thú nhỏ chìm hết trong viền */
const looks = new WeakMap<Look, Look>();
function lookAt(l: Look, s: number): Look { if (!l.edge) return l; let q = looks.get(l); if (!q) looks.set(l, (q = { ...l })); q.edge = Math.max(0.6, l.edge * Math.min(1, s)); return q; }

/** nét mặt vẽ lên lớp riêng rồi cắt theo những điểm mà cái đầu (nhóm nặn thứ hai) nằm trước nhất. Hai canvas dùng lại mãi, chỉ bao vùng đầu */
let sheet: HTMLCanvasElement | null = null, hole: HTMLCanvasElement | null = null, holeImg: ImageData | null = null;
function clipped(g: C2, c: Beast, draw: (g: C2) => void): void {
  if (typeof document === "undefined" || clay.w < 2) return draw(g);
  const m = g.getTransform(), R = c.head.r * 1.7, k = m.a, x0 = Math.floor((c.head.x - R) * k + m.e), y0 = Math.floor((c.head.y - R) * k + m.f), n = Math.ceil(2 * R * k) + 2;
  // ô điểm nặn phủ cùng vùng
  const cx = Math.max(0, Math.floor((c.head.x - R - clay.x0) * clay.res)), cy = Math.max(0, Math.floor((c.head.y - R - clay.y0) * clay.res)), w = Math.min(clay.w - cx, Math.ceil(2 * R * clay.res) + 2), h = Math.min(clay.h - cy, Math.ceil(2 * R * clay.res) + 2); if (w < 1 || h < 1) return;
  sheet ??= document.createElement("canvas"); hole ??= document.createElement("canvas"); if (sheet.width < n || sheet.height < n) sheet.width = sheet.height = Math.ceil(n * 1.2); if (hole.width < w + 4 || hole.height < h + 4) { hole.width = Math.ceil(w * 1.2) + 4; hole.height = Math.ceil(h * 1.2) + 4; }
  const q = sheet.getContext("2d") as C2 | null, p = hole.getContext("2d"); if (!q || !p) return draw(g);
  if (!holeImg || holeImg.width !== w || holeImg.height !== h) holeImg = new ImageData(w, h);
  const D = holeImg.data, { px, own } = clay; for (let y = 0; y < h; y++) for (let i = (y + cy) * clay.w + cx, j = y * w * 4 + 3, e = j + w * 4; j < e; i++, j += 4) D[j] = own[i] === 2 ? px[i * 4 + 3]! : 0;
  p.clearRect(0, 0, w + 4, h + 4); p.putImageData(holeImg, 0, 0);
  q.setTransform(1, 0, 0, 1, 0, 0); q.globalAlpha = 1; q.globalCompositeOperation = "source-over"; q.clearRect(0, 0, sheet.width, sheet.height); q.setTransform(m.a, m.b, m.c, m.d, m.e - x0, m.f - y0); q.lineCap = "round"; q.lineJoin = "round"; draw(q);
  q.globalCompositeOperation = "destination-in"; q.drawImage(hole, 0, 0, w, h, clay.x0 + (cx - 0.5) / clay.res, clay.y0 + (cy - 0.5) / clay.res, w / clay.res, h / clay.res);
  g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(sheet, 0, 0, n, n, x0, y0, n, n); g.restore();
}

function build(c: Beast, k: Skin, o: DrawOptions): void {
  const s = c.s, q = o.detail ?? 2, { hip, waist, chest, head } = c, dpr = o.dpr ?? 1, small = s < 0.75 ? 1.5 : s < 1.3 ? 1.25 : 1;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const see = (x: number, y: number, r: number): void => { x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); };
  for (const p of [hip, waist, chest]) see(p.x, p.y, p.r + 4 * s); see(head.x, head.y, head.r * 2.1); for (const p of c.paws) { see(p.px, p.py, 6 * s); see(p.kx, p.ky, 7 * s); } for (let i = 0; i < TAIL; i++) see(c.tail.x[i]!, c.tail.y[i]!, 5 * s); for (const e of c.flaps) if (c.kind === "dog") see(e.rx + e.x, e.ry + e.y, 7 * s);
  clay.begin(x0, y0, x1, y1, dpr * (o.res ?? 1) * small);
  const look = lookAt(k.look, s); clay.group(look);
  const coat = k.coat(c), R = k.r;
  // thân: hông, bụng, lồng ngực, cổ
  clay.cap(hip.x, hip.y, hip.z, hip.r, waist.x, waist.y, waist.z, waist.r, coat, 3 * s); clay.cap(waist.x, waist.y, waist.z, waist.r, chest.x, chest.y, chest.z, chest.r, coat, 3 * s);
  clay.cap(chest.x + c.top.x * 2 * s, chest.y + c.top.y * 2 * s, chest.z + c.top.z * 2 * s, chest.r * 0.86, head.x, head.y, head.z, R.neck * s, coat, 4 * s);
  k.body?.(clay, c, s);
  // đuôi
  { const t = k.tail(c), { x, y, z } = c.tail, r = (i: number) => lerp(R.tail[0], R.tail[1], Math.pow(i / (TAIL - 1), 0.8)) * s; for (let i = 0; i < TAIL - 1; i++) { const u = i / (TAIL - 1), tt: Tint = t.b ? { a: t.a, b: t.b, o: (t.o ?? 0) + (t.u ?? 0) * u, u: (t.u ?? 0) / (TAIL - 1), x: t.x ?? 0, y: t.y ?? 0, z: t.z ?? 0 } : t; clay.cap(x[i]!, y[i]!, z[i]!, r(i), x[i + 1]!, y[i + 1]!, z[i + 1]!, r(i + 1), tt, i ? 0.15 * s : 3 * s); } }
  // chân: đùi và vai chìm vào thân, cẳng và bàn chân tách hẳn
  const fx = Math.cos(c.yaw), fz = Math.sin(c.yaw);
  for (const p of c.paws) {
    const w = p.front ? R.fore : R.hind, up = 2.1 * s; if (p.front) clay.ball(p.blade.x, p.blade.y, p.blade.z, 3.1 * s, coat, 3 * s);
    clay.cap(p.jx, p.jy, p.jz, w[0] * s, p.kx, p.ky, p.kz, w[1] * s, coat.b ? coat : k.leg, 1.7 * s); clay.cap(p.kx, p.ky, p.kz, w[1] * s, p.ax, p.ay, p.az, w[2] * s, k.leg, 1.5 * s);
    const ty = p.py - up * 0.888, tz = p.pz + up * 0.46; clay.cap(p.ax, p.ay, p.az, w[2] * s, p.px, ty, tz, w[2] * 0.98 * s, k.paw, 1.2 * s); clay.cap(p.px, ty, tz, w[3] * s, p.px + fx * 2 * s, ty + (fz * 0.46 * 2 + 0.3) * s, tz + fz * 0.888 * 2 * s, w[3] * 0.94 * s, k.paw, 1 * s);
  }
  clay.group(look); k.head(clay, c, s, q); clay.end(q);
}

function heart(x: number, y: number, r: number): Path2D { const p = new Path2D(); p.moveTo(x, y + r); p.bezierCurveTo(x - r * 1.7, y - r * 0.2, x - r * 0.8, y - r * 1.3, x, y - r * 0.4); p.bezierCurveTo(x + r * 0.8, y - r * 1.3, x + r * 1.7, y - r * 0.2, x, y + r); return p; }

export function drawBeast(g: C2, c: Beast, k: Skin, o: DrawOptions): void {
  const f = c.frame; if (!f || f.life <= 0.01) return;
  const s = c.s, q = o.detail ?? 2, { light, deep } = SYMBI_ENERGY[o.energy], mid = (c.hip.x + c.chest.x) / 2;
  g.save(); g.globalAlpha = Math.min(1, f.life * 1.4); g.lineCap = "round"; g.lineJoin = "round";
  castShadow(g, mid, c.ground + 1 * s, Math.abs(c.hip.x - c.chest.x) * 0.5 + (9 + 3 * Math.abs(Math.sin(c.yaw))) * s, s, c.high, 0.34);
  let n = 0; for (const m of c.motes) if (m.on && m.kind === "dust" && (q === 2 || (q === 1 && n++ % 2 === 0))) { const u = m.age / m.life; g.fillStyle = css(k.dust, 0.42 * (1 - u)); g.beginPath(); g.arc(m.x, m.y, m.size * (0.45 + 0.6 * u), 0, TAU); g.fill(); }
  build(c, k, o); canvas.paint(g, clay);
  // một điểm trên mặt có bị phần khác (chân, đuôi) che không: 0..1
  const see = (p: Pt, slack = 2.2): number => { const z = clay.w > 1 ? clay.depth(p.x, p.y) : p.z; return 1 - ramp(slack * s, (slack + 1.6) * s, z - p.z); };
  if (f.life > 0.4) { if (k.over) { clipped(g, c, (q) => k.face(q, c, s, see, o)); k.over(g, c, s, see, o); } else k.face(g, c, s, see, o); }

  for (const r of c.rings) if (r.on) pats(g, r.x, r.y - 2 * s, r.dir ?? 0, r.age / (r.big ? 0.6 : 0.36), s, k.ink, k.paper);
  // chờ máy: tám chấm xoay trên trán
  if (c.wait > 0.03) { const x = c.head.x, y = c.head.y - c.head.r * 2.05; for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, z = ((((a - c.time * 5.2) / TAU) % 1) + 1) % 1; g.fillStyle = css(z > 0.75 ? light : deep, (0.2 + 0.8 * z) * c.wait); g.beginPath(); g.ellipse(x + Math.cos(a) * 4.6 * s, y + Math.sin(a) * 2.6 * s, 1.35 * s, 1 * s, 0, 0, TAU); g.fill(); } }
  if (c.shaking > 0.05) shakes(g, mid, (c.head.y + c.ground) / 2, Math.max(34 * s, Math.abs(c.head.x - mid) + c.head.r * 1.55 + 4 * s), s, c.time, c.shaking * 0.7, k.ink, k.paper);
  for (const m of c.motes) {
    if (!m.on || m.kind === "dust") continue; const u = m.age / m.life, a = Math.min(1, (1 - u) * 2.2) * Math.min(1, u * 6);
    if (m.kind === "heart") { const p = heart(m.x + Math.sin(m.age * 5) * 2 * s, m.y, m.size * a * (0.7 + 0.3 * Math.min(1, u * 4))); g.strokeStyle = css(k.paper); g.lineWidth = 2.2 * s; g.stroke(p); g.fillStyle = css(deep); g.fill(p); }
    else { const z = m.size * (0.5 + 0.6 * u), p = new Path2D(), e = z * 0.18; p.moveTo(m.x - z * 0.8, m.y - z + e); p.lineTo(m.x + z, m.y - z - e); p.lineTo(m.x - z, m.y + z + e); p.lineTo(m.x + z * 0.8, m.y + z - e); g.strokeStyle = css(k.paper, a * 0.95); g.lineWidth = 3.6 * s; g.stroke(p); g.strokeStyle = css(SYMBI_INK, a * 0.85); g.lineWidth = 1.5 * s; g.stroke(p); }
  }
  if (c.dizzy > 0.1) for (let i = 0; i < 5; i++) { const a = c.time * 3.6 + (i * TAU) / 5, x = c.head.x + Math.cos(a) * 16 * s, y = c.head.y - 19 * s + Math.sin(a) * 4.5 * s, r = (2.5 + 0.5 * Math.sin(a)) * s * c.dizzy, p = new Path2D(); for (let j = 0; j < 10; j++) { const t = (j * TAU) / 10 - TAU / 4 + Math.sin(a) * 0.3, R = j % 2 ? r * 0.48 : r; p.lineTo(x + Math.cos(t) * R, y + Math.sin(t) * R); } p.closePath(); g.strokeStyle = css(k.paper); g.lineWidth = 2 * s; g.stroke(p); g.fillStyle = css(deep); g.fill(p); }
  if (f.act === "roar" && o.say) { const z = Math.min(1, f.at / 0.12) * clamp((1.25 - f.at) / 0.12, 0, 1); speech(g, c.head.x + Math.cos(c.headYaw) * 6 * s, c.head.y - (c.kind === "cat" ? 30 : 25) * s, s, o.say, z * (1 + 0.12 * Math.sin(Math.min(1, f.at / 0.25) * Math.PI)), SYMBI_INK, k.paper); }
  if (o.bones) bones(g, c, light, deep);
  g.restore();
}

function bones(g: C2, c: Beast, light: Rgb, deep: Rgb): void {
  g.strokeStyle = css(light); g.fillStyle = css(deep); g.lineWidth = 1; g.beginPath(); g.moveTo(c.hip.x, c.hip.y); g.lineTo(c.waist.x, c.waist.y); g.lineTo(c.chest.x, c.chest.y); g.lineTo(c.head.x, c.head.y);
  for (const p of c.paws) { g.moveTo(p.jx, p.jy); g.lineTo(p.kx, p.ky); g.lineTo(p.ax, p.ay); g.lineTo(p.px, p.py); } g.moveTo(c.tail.x[0]!, c.tail.y[0]!); for (let i = 1; i < TAIL; i++) g.lineTo(c.tail.x[i]!, c.tail.y[i]!); g.stroke();
  for (const p of c.paws) { g.beginPath(); g.arc(p.px, p.py, p.down ? 2.4 : 1.2, 0, TAU); g.fill(); }
}

/** Lưỡi mềm: gốc nằm trong khoang miệng, tràn qua điểm (mx, my) trên môi dưới rồi rủ tới ngọn; bản rộng nhất gần ngọn, có rãnh giữa và vệt ướt. Người gọi vẽ môi trên sau đó để che gốc */
export function tongue(g: C2, x0: number, y0: number, mx: number, my: number, x1: number, y1: number, w: number, s: number, groove = true): void {
  const N = 9, X: number[] = [], Y: number[] = [], W: number[] = [], L: number[][] = [], R: number[][] = [];
  for (let i = 0; i <= N; i++) { const t = i / N, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t; X.push(x0 * a + (mx * 2 - (x0 + x1) / 2) * b + x1 * c); Y.push(y0 * a + (my * 2 - (y0 + y1) / 2) * b + y1 * c); W.push(w * (0.72 + 0.28 * Math.sin(Math.PI * Math.min(1, t * 0.86)))); }
  for (let i = 0; i <= N; i++) { const a = Math.max(0, i - 1), b = Math.min(N, i + 1), dx = X[b]! - X[a]!, dy = Y[b]! - Y[a]!, l = Math.hypot(dx, dy) || 1; L.push([X[i]! - (dy / l) * W[i]!, Y[i]! + (dx / l) * W[i]!]); R.push([X[i]! + (dy / l) * W[i]!, Y[i]! - (dx / l) * W[i]!]); }
  const ex = X[N]! - X[N - 1]!, ey = Y[N]! - Y[N - 1]!, el = Math.hypot(ex, ey) || 1, p = new Path2D(); p.moveTo(L[0]![0]!, L[0]![1]!); for (const q of L) p.lineTo(q[0]!, q[1]!);
  { const k = W[N]! * 1.25, a = L[N]!, b = R[N]!; p.bezierCurveTo(a[0]! + (ex / el) * k, a[1]! + (ey / el) * k, b[0]! + (ex / el) * k, b[1]! + (ey / el) * k, b[0]!, b[1]!); } for (let i = N; i >= 0; i--) p.lineTo(R[i]![0]!, R[i]![1]!); p.closePath();
  const f = g.createLinearGradient(x0, y0, x1, y1 + 0.01); f.addColorStop(0, css([134, 22, 40])); f.addColorStop(0.36, css(SYMBI_TONGUE)); f.addColorStop(1, css([244, 104, 116])); g.fillStyle = f; g.fill(p);
  g.strokeStyle = css([120, 18, 36], 0.7); g.lineWidth = 0.38 * s; g.stroke(p); g.lineCap = "round"; g.strokeStyle = css([160, 28, 48], 0.6); g.lineWidth = 0.45 * s; if (!groove) return; g.beginPath(); for (let i = 1; i < N; i++) g.lineTo(X[i]!, Y[i]!); g.stroke();
  g.strokeStyle = css([255, 226, 226], 0.75); g.lineWidth = 0.42 * s; g.beginPath(); for (let i = 5; i < N; i++) g.lineTo(X[i]! + (L[i]![0]! - X[i]!) * 0.5, Y[i]! + (L[i]![1]! - Y[i]!) * 0.5); g.stroke();
}
