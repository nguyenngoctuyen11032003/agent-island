// Vẽ mèo đen kiểu nhãn dán: một bóng đen phẳng liền khối, viền ngà dày đều, vài nét gấp mảnh, mắt là hai vòng màu ôm theo mặt cầu của đầu.
import { SLAP, TAIL, type Beast } from "../../core/symbi/beast";
import { Blob } from "../../core/symbi/blob";
import { STICKER, SYMBI_ENERGY, SYMBI_INK, SYMBI_MAW, SYMBI_TONGUE, type Rgb } from "../../core/symbi/types";
import { castShadow, css, pats, shakes, speech, taper, TAU, type C2, type DrawOptions } from "./kit";

const BLACK: Rgb = [3, 3, 4], SHEEN: Rgb = [46, 48, 62], NOSE: Rgb = [196, 122, 128], FOLD: Rgb = [128, 130, 138];
const blob = new Blob(120);
const A = { x: 0, y: 0, z: 0 }, B = { ...A }, D = { ...A };
/** gốc, ngọn, độ quay ra trước của hai tai */
const EARS = [0, 1].map(() => ({ ax: 0, ay: 0, bx: 0, by: 0, z: 0 }));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ramp = (a: number, b: number, v: number) => { const u = clamp01((v - a) / (b - a)); return u * u * (3 - 2 * u); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** tai: thẳng đứng, bạt ra sau (chạy, kêu) hoặc xoè ngang (cau có); mỗi bên giật riêng */
function placeEars(c: Beast): void {
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1, e = EARS[i]!, t = c.twitch[i]!, back = clamp01(c.ear + t * 0.3) * (1 - ramp(-0.15, 0.35, -Math.sin(c.headYaw))), flat = clamp01(c.flat + t * 0.28), lag = c.earLag * 0.6;
    // cuộn tròn thì hai tai toè ra hai phía của bóng, không chụm lại thành cái mỏ
    c.onHead(side * lerp(1.55, 0.5, c.ball) + lag * 0.5, 0.4 - 0.1 * flat + c.ball * (0.5 + side * 0.42), 0.42, A);
    c.onHead(side * lerp(lerp(lerp(1.62, 2.55, back), 1.66, flat), 0.5, c.ball) + lag, lerp(lerp(lerp(1.2, 0.8, back), 0.56, flat), 0.95 + side * 0.56, c.ball), lerp(lerp(1.74, 1.6, Math.max(back, flat)), 1.3, c.ball), B);
    { const dx = B.x - A.x, dy = B.y - A.y, l = Math.hypot(dx, dy) || 1, m = c.head.r * 1.25 * (1 - c.ball); if (l < m) { B.x = A.x + dx / l * m; B.y = A.y + dy / l * m; } }
    e.ax = A.x; e.ay = A.y; e.bx = B.x; e.by = B.y; c.onHead(side * 0.7, 0.75, 1, D); e.z = D.z;
  }
}
/** tai: hai cạnh tiếp tuyến với gốc tròn chìm trong đầu, hơi lõm, nên chảy liền ra từ má, không gờ ở góc nào */
const EAR = 0.55;
function earTip(e: (typeof EARS)[number], r: number): Path2D {
  const p = new Path2D(), dx = e.bx - e.ax, dy = e.by - e.ay, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, R = r * EAR, si = Math.min(0.96, R / l), co = Math.sqrt(1 - si * si), tip = r * 0.07, q = Math.atan2(ux, -uy), hollow = r * 0.075 * co;
  for (const k of [1, -1]) {
    const nx = -uy * k, ny = ux * k, tx = e.ax + (nx * co + ux * si) * R, ty = e.ay + (ny * co + uy * si) * R, ex = e.bx + nx * tip, ey = e.by + ny * tip, cx = (tx + ex) / 2 - nx * hollow, cy = (ty + ey) / 2 - ny * hollow;
    if (k > 0) { p.moveTo(tx, ty); p.quadraticCurveTo(cx, cy, ex, ey); p.arc(e.bx, e.by, tip, q, q - Math.PI, true); } else { p.quadraticCurveTo(cx, cy, tx, ty); p.lineTo(e.ax, e.ay); }
  }
  p.closePath(); return p;
}

function build(c: Beast, s: number): Path2D {
  const r = c.head.r;
  blob.begin((c.hip.x + c.head.x) / 2, (c.hip.y + c.head.y) / 2 - 2 * s, 1.02 * s);
  blob.add(c.hip.x, c.hip.y, c.hip.r, c.chest.x, c.chest.y, c.chest.r, 1);
  // cổ chảy vào ngực
  blob.add(c.chest.x, c.chest.y, c.chest.r * 0.84, c.head.x, c.head.y, r * 0.5, 4 * s);
  for (const p of c.paws) {
    blob.add(p.jx, p.jy, (p.front ? 5.2 : 6.8) * s, p.kx, p.ky, 4.5 * s, 3.5 * s);
    blob.add(p.kx, p.ky, 4.5 * s, p.px, p.py - 3.7 * s, 4 * s, 2 * s);
    blob.dot(p.px + Math.cos(c.yaw) * 1.6 * s, p.py - 3.5 * s, 3.8 * s, 1.5 * s);
  }
  for (let i = 0; i < 2; i++) blob.add(c.tail.x[i]!, c.tail.y[i]!, (4.4 - i * 0.7) * s, c.tail.x[i + 1]!, c.tail.y[i + 1]!, (3.7 - i * 0.6) * s, (i ? 2 : 9) * s);
  // đầu nêm: sọ tròn rộng, má bầu, mõm ngắn nhô nhẹ, tai mọc liền từ má lên
  c.onHead(-1.57, -0.38, 0.36, A); c.onHead(1.57, -0.38, 0.36, B); blob.add(A.x, A.y, r * 0.72, B.x, B.y, r * 0.72, 3 * s);
  c.onHead(3.14, -0.1, 0.2, A); c.onHead(0, -0.1, 0.24, B); blob.add(A.x, A.y, r * 0.75, B.x, B.y, r * 0.73, 1.5 * s);
  c.onHead(0, -0.38, 0.52, A); blob.dot(A.x, A.y, r * 0.48, 4 * s);
  for (const e of EARS) blob.dot(e.ax, e.ay, r * EAR, 2.4 * s);
  return solid(s);
}

/** đường viền của blob, bỏ các lỗ nhỏ giữa hai chân: chúng chỉ loé lên một hai khung rồi tắt */
function solid(s: number): Path2D {
  const out = new Path2D(); let p = out, area = 0, sx = 0, sy = 0, x0 = 0, y0 = 0;
  blob.trace((x, y) => { p = new Path2D(); p.moveTo(x, y); area = 0; sx = x0 = x; sy = y0 = y; },
    (cx, cy, x, y) => { p.quadraticCurveTo(cx, cy, x, y); area += x0 * cy - cx * y0 + cx * y - x * cy; x0 = x; y0 = y; },
    () => { p.closePath(); area += x0 * sy - sx * y0; if (area * SOLID > 0 || Math.abs(area) > 120 * s * s) out.addPath(p); });
  return out;
}
/** chiều đi của đường bao ngoài */
const SOLID = 1;

/** đặt bút lên mặt cầu của đầu: hình phẳng vẽ sau đó tự dẹt dần khi quay đi; trả về độ hướng về người xem */
function onFace(g: C2, c: Beast, a: number, e: number): number {
  const r = c.head.r * 0.91 * 2 * 0.2955;
  // bớt xô lệch do phối cảnh (so với trục đứng của mặt): mắt vẫn dẹt khi quay đi nhưng không xếch lên thành cau có
  c.onHead(0, 0.3, 0.91, A); c.onHead(0, -0.3, 0.91, B); const tx = A.x - B.x, ty = B.y - A.y, tl = Math.hypot(tx, ty) || 1, n = tx / tl, k = ty / tl, soft = 1 - 0.7 * ramp(0.25, 0.6, tl / r);
  c.onHead(a + 0.3, e, 0.91, A); c.onHead(a - 0.3, e, 0.91, B); let x = (A.x - B.x) / r / Math.cos(e), y = (A.y - B.y) / r / Math.cos(e), p = x * k + y * n, q = (y * k - x * n) * soft; const ux = p * k - q * n, uy = p * n + q * k;
  c.onHead(a, e + 0.3, 0.91, A); c.onHead(a, e - 0.3, 0.91, B); x = (A.x - B.x) / r; y = (A.y - B.y) / r; p = (x * k + y * n) * soft; q = y * k - x * n;
  c.onHead(a, e, 0.91, D); g.transform(ux, uy, q * n - p * k, -(p * n + q * k), D.x, D.y); return D.z;
}

/** vòng mắt; up, down: mí trên và mí dưới (1 = tròn đủ, -1 = đã gặp mí kia) */
function ringEye(r: number, up: number, down: number): Path2D {
  const p = new Path2D(), k = 0.5523 * r;
  p.moveTo(-r, 0); p.bezierCurveTo(-r, -k * up, -k, -r * up, 0, -r * up); p.bezierCurveTo(k, -r * up, r, -k * up, r, 0);
  p.bezierCurveTo(r, k * down, k, r * down, 0, r * down); p.bezierCurveTo(-k, r * down, -r, k * down, -r, 0); p.closePath(); return p;
}
function eye(g: C2, c: Beast, side: number, s: number, deep: Rgb): void {
  c.onHead(side * 0.44, 0.02, 0.91, D);
  const seen = ramp(0.2, 0.34, D.z); if (seen < 0.02) return;
  g.save(); g.globalAlpha *= seen; onFace(g, c, side * 0.44, 0.02); g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = css(deep); g.lineWidth = 1.45 * s;
  if (c.dizzy > 0.5) { g.lineWidth = 1.2 * s; g.beginPath(); for (let i = 0; i <= 24; i++) { const a = i * 0.55 * side + c.time * 7 * side, r = (0.2 + i * 0.165) * s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); }
  else {
    // mở: vòng tròn; ngủ: mí trên hạ xuống thành cung võng; vui: mí dưới dâng lên thành cung vồng
    const r = (3.5 + 0.45 * c.pupil) * s, up = lerp(-0.86, 1, c.blink), down = lerp(0.9, -0.8, c.happy), p = ringEye(r, Math.max(up, -down), down);
    if (c.blink > 0.25 && c.happy < 0.6) {
      g.save(); g.clip(p); g.fillStyle = css(deep, 0.62); g.fill(p);
      // mống mắt: trên sẫm vì bóng mí, dưới sáng như thuỷ tinh
      const iris = g.createLinearGradient(0, -r, 0, r); iris.addColorStop(0, css(BLACK, 0.5)); iris.addColorStop(0.45, css(BLACK, 0)); iris.addColorStop(1, css(STICKER, 0.38)); g.fillStyle = iris; g.fill(p);
      g.fillStyle = css(BLACK); g.beginPath(); g.ellipse(c.look.x * 0.7 * s, c.look.y * 0.6 * s, r * (0.2 + 0.78 * c.pupil), r * (0.86 + 0.14 * c.pupil), 0, 0, TAU); g.fill();
      // đốm sáng: một to một nhỏ, đứng yên theo nguồn sáng chứ không chạy theo con ngươi
      g.fillStyle = css(STICKER, 0.95); g.beginPath(); g.arc(-r * 0.3, -r * 0.38, r * 0.24, 0, TAU); g.arc(r * 0.34, r * 0.36, r * 0.11, 0, TAU); g.fill(); g.restore();
    }
    g.stroke(p);
  }
  g.restore();
}

function mouth(g: C2, c: Beast, s: number): void {
  const m = c.mouth; if (m < 0.04) return;
  c.onHead(0, -0.5, 0.94, D); const seen = ramp(-0.1, 0.15, D.z); if (seen < 0.02) return;
  g.save(); g.globalAlpha *= seen; onFace(g, c, 0, -0.5); const w = (1.7 + 1.7 * m) * s, h = 4.5 * m * s, p = new Path2D(); p.ellipse(0, h * 0.35, w, h, 0, 0, TAU);
  g.fillStyle = css(SYMBI_MAW); g.fill(p); g.clip(p); g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.ellipse(0, h * 1.05, w * 0.85, h * 0.62, 0, 0, TAU); g.fill(); g.restore();
}

/** mũi: một chấm hồng nhỏ dưới hai mắt */
function nose(g: C2, c: Beast, s: number): void {
  c.onHead(0, -0.3, 1, D); const seen = ramp(0.05, 0.4, D.z) * (1 - c.ball); if (seen < 0.03) return;
  g.save(); g.globalAlpha *= seen; onFace(g, c, 0, -0.29); g.fillStyle = css(NOSE); g.beginPath(); g.moveTo(-1.3 * s, -0.55 * s); g.quadraticCurveTo(0, -0.95 * s, 1.3 * s, -0.55 * s); g.quadraticCurveTo(0.7 * s, 0.75 * s, 0, 0.85 * s); g.quadraticCurveTo(-0.7 * s, 0.75 * s, -1.3 * s, -0.55 * s); g.fill(); g.restore();
}

function heart(x: number, y: number, r: number): Path2D { const p = new Path2D(); p.moveTo(x, y + r); p.bezierCurveTo(x - r * 1.7, y - r * 0.2, x - r * 0.8, y - r * 1.3, x, y - r * 0.4); p.bezierCurveTo(x + r * 0.8, y - r * 1.3, x + r * 1.7, y - r * 0.2, x, y + r); return p; }

/** nét gấp mảnh: nếp tai, khuỷu chân trước, đùi; mờ dần khi quay thẳng mặt hoặc quay lưng */
function creases(g: C2, c: Beast, s: number): void {
  const turn = Math.cos(c.yaw), side = ramp(0.12, 0.6, Math.abs(turn)), q = turn;
  g.lineCap = "round"; g.lineWidth = 0.62 * s;
  for (const p of c.paws) {
    // chỉ khi chân đang chống gần thẳng đứng; mờ dần chứ không bật tắt
    const a = 0.5 * side * ramp(0, 3, p.z) * ramp(8.5, 11, (p.py - p.jy) / s) * (1 - ramp(8, 13, Math.abs(p.px - p.jx) / s)) * ramp(7, 11, (p.py - c.head.y) / s); if (a < 0.03) continue;
    g.strokeStyle = css(FOLD, a); g.beginPath();
    if (p.front) { g.moveTo(p.jx - q * 4.6 * s, p.jy + 1.5 * s); g.quadraticCurveTo(p.kx - q * 5 * s, p.ky, p.px - q * 3 * s, p.py - 5 * s); }
    else { g.moveTo(p.kx + q * 5.2 * s, p.ky - 4 * s); g.quadraticCurveTo(p.kx + q * 6.4 * s, p.ky, p.kx + q * 3 * s, p.ky + 3 * s); }
    g.stroke();
  }
  for (const e of EARS) {
    const a = ramp(0.25, 0.7, e.z) * 0.55 * (1 - c.ball) * (1 - 0.8 * c.wait); if (a < 0.03) continue;
    const dx = e.bx - e.ax, dy = e.by - e.ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, w = c.head.r * 0.17, x = lerp(e.ax, e.bx, 0.76), y = lerp(e.ay, e.by, 0.74), x0 = lerp(e.ax, e.bx, 0.24), y0 = lerp(e.ay, e.by, 0.24);
    g.strokeStyle = css(FOLD, a); g.beginPath(); g.moveTo(x0 + nx * w, y0 + ny * w); g.quadraticCurveTo(lerp(x0, x, 0.6) + nx * w * 0.62, lerp(y0, y, 0.6) + ny * w * 0.62, x, y); g.quadraticCurveTo(lerp(x0, x, 0.6) - nx * w * 0.62, lerp(y0, y, 0.6) - ny * w * 0.62, x0 - nx * w, y0 - ny * w); g.stroke();
  }
}

/** chân đang giơ trước mặt: che mắt, có nét viền xám để đọc được hình */
function overFace(g: C2, p: Beast["paws"][number], s: number, a: number, arm: boolean, fur: CanvasGradient): void {
  const y = p.py - 3.7 * s;
  if (arm) {
    const q = new Path2D(), rim = g.createLinearGradient(p.jx, p.jy, p.px, y); q.moveTo(p.jx, p.jy); q.quadraticCurveTo(p.kx, p.ky, p.px, y); rim.addColorStop(0.25, css(FOLD, 0)); rim.addColorStop(0.6, css(FOLD, 0.85 * a * a));
    g.save(); g.globalAlpha *= Math.min(1, a * 3); g.strokeStyle = rim; g.lineWidth = 9.9 * s; g.stroke(q); g.strokeStyle = fur; g.lineWidth = 8.1 * s; g.stroke(q);
    const ux = p.px - p.kx, uy = y - p.ky, l = Math.hypot(ux, uy) || 1, dx = ux / l, dy = uy / l; g.strokeStyle = css(FOLD, 0.8 * a * a); g.lineWidth = 0.75 * s; g.beginPath(); for (const o of [-1.35, 1.35]) { g.moveTo(p.px + (dx * 1.4 - dy * o) * s, y + (dy * 1.4 + dx * o) * s); g.lineTo(p.px + (dx * 3.3 - dy * o) * s, y + (dy * 3.3 + dx * o) * s); } g.stroke(); g.restore(); return;
  }
  const mx = (p.jx + 2 * p.kx + p.px) / 4, my = (p.jy + 2 * p.ky + y) / 4;
  g.save(); g.globalAlpha *= Math.min(1, a * 3); g.strokeStyle = css(FOLD, 0.7 * a * a); g.lineWidth = 9.4 * s; g.beginPath(); g.moveTo(mx, my); g.quadraticCurveTo((p.kx + p.px) / 2, (p.ky + y) / 2, p.px, y); g.stroke();
  g.strokeStyle = fur; g.lineWidth = 8.1 * s; g.beginPath();
  if (arm) { g.moveTo(p.jx, p.jy); g.quadraticCurveTo(p.kx, p.ky, p.px, y); g.stroke(); g.lineWidth = 9.6 * s; g.beginPath(); g.moveTo(p.jx, p.jy); g.lineTo(mx, my); } else { g.moveTo(lerp(mx, p.jx, 0.45), lerp(my, p.jy, 0.45)); g.lineTo(mx, my); g.quadraticCurveTo((p.kx + p.px) / 2, (p.ky + y) / 2, p.px, y); }
  g.stroke(); g.restore();
}

export function drawCat(g: C2, c: Beast, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = c.head.r / 15.4, { light, deep } = SYMBI_ENERGY[o.energy], accent = css(deep);
  g.save(); g.globalAlpha = Math.min(1, f.life * 1.4); g.lineCap = "round"; g.lineJoin = "round";
  const mid = (c.hip.x + c.chest.x) / 2;
  castShadow(g, mid, c.ground + 1.5 * s, Math.abs(c.hip.x - c.head.x) * 0.5 + 9 * s, s, c.high, 0.3);
  for (const m of c.motes) if (m.on && m.kind === "dust") { const u = m.age / m.life; g.fillStyle = css(FOLD, 0.45 * (1 - u)); g.beginPath(); g.arc(m.x, m.y, m.size * (0.45 + 0.6 * u), 0, TAU); g.fill(); }

  placeEars(c);
  const parts = [build(c, s), taper(c.tail.x, c.tail.y, 3.5 * s, 2 * s), earTip(EARS[0]!, c.head.r), earTip(EARS[1]!, c.head.r)];
  g.strokeStyle = css(STICKER); g.lineWidth = 5 * s; for (const p of parts) g.stroke(p);
  // lông mun: hắt chút sáng lạnh từ trên xuống, chìm dần về đen; một nền chung cho thân, tai, đuôi nên liền khối
  const fur = g.createLinearGradient(c.head.x - 8 * s, c.head.y - 24 * s, c.head.x + 2 * s, c.ground); fur.addColorStop(0, css(SHEEN)); fur.addColorStop(0.42, css([18, 19, 25])); fur.addColorStop(1, css(BLACK));
  g.fillStyle = fur; for (const p of parts) g.fill(p);
  creases(g, c, s);
  // đuôi vắt trước thân (nhìn từ sau lưng): một nét mảnh cho thấy nó nằm trên
  if (c.tailNear && c.ball < 0.5) { const a = 0.45 * ramp(0.35, 0.8, -Math.sin(c.yaw)); if (a > 0.02) { const { x, y } = c.tail, k = 2.3 * s * (c.look.x < 0 ? 1 : -1); g.beginPath(); g.moveTo(x[1]! + k, y[1]!); g.quadraticCurveTo(x[2]! + k, y[2]!, x[4]! + k, y[4]!); g.strokeStyle = css(FOLD, a); g.lineWidth = 0.62 * s; g.stroke(); } }

  for (const r of c.rings) if (r.on) pats(g, r.x, r.y - 2 * s, r.dir ?? 0, r.age / (r.big ? 0.6 : 0.36), s, SYMBI_INK, STICKER);
  if (f.life > 0.4) { const iris = o.energy === "white" ? light : deep; eye(g, c, -1, s, iris); eye(g, c, 1, s, iris); mouth(g, c, s); nose(g, c, s); }
  // chờ máy: tám chấm xoay trên trán
  if (c.wait > 0.03) { g.save(); const z = onFace(g, c, 0, 0.82); g.globalAlpha *= c.wait * ramp(0.05, 0.3, z); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, k = ((((a - c.time * 5.2) / TAU) % 1) + 1) % 1; g.fillStyle = css(k > 0.75 ? light : deep, 0.2 + 0.8 * k); g.beginPath(); g.ellipse(Math.cos(a) * 4.1 * s, Math.sin(a) * 4.1 * s, 1.55 * s, 0.95 * s, a, 0, TAU); g.fill(); } g.restore(); }

  if (Math.sin(c.headYaw) > -0.2) {
    const busy = Math.max(c.lick, c.wipe); if (busy > 0.1) overFace(g, c.paws[c.lickPaw]!, s, ramp(0.1, 0.5, busy), c.wipe > c.lick, fur);
    for (const p of c.paws) if (p.front && p.strike > 0.02 && p.strike < 0.34 && p.z > -3) overFace(g, p, s, ramp(0.02, 0.08, p.strike) * (1 - ramp(0.2, 0.34, p.strike)), true, fur);
  }
  if (c.lick > 0.5) { // lưỡi thò ra giữa miệng và bàn chân, theo nhịp liếm
    const p = c.paws[c.lickPaw]!, k = ramp(-0.5, 0.8, Math.sin(c.whimT * 13)) * ramp(0.5, 0.9, c.lick); c.onHead(0, -0.52, 0.86, A); const dx = p.px - A.x, dy = p.py - 5 * s - A.y, l = Math.hypot(dx, dy) || 1;
    g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.ellipse(A.x + (dx / l) * 1.6 * s, A.y + (dy / l) * 1.6 * s, 2.3 * s * k, 1.35 * s * k, Math.atan2(dy, dx), 0, TAU); g.fill();
  }

  if (c.shaking > 0.05) shakes(g, mid, (c.head.y + c.ground) / 2, 35 * s, s, c.time, c.shaking * 0.7, SYMBI_INK, STICKER);
  for (const m of c.motes) {
    if (!m.on || m.kind === "dust") continue;
    const u = m.age / m.life, a = Math.min(1, (1 - u) * 2.2) * Math.min(1, u * 6);
    if (m.kind === "heart") { const p = heart(m.x + Math.sin(m.age * 5) * 2 * s, m.y, m.size * a * (0.7 + 0.3 * Math.min(1, u * 4))); // nhỏ dần thay vì mờ dần: hai lớp cùng mờ thì lộ tim trong tim
      g.strokeStyle = css(STICKER); g.lineWidth = 2.6 * s; g.stroke(p); g.fillStyle = css(deep); g.fill(p); }
    else { const z = m.size * (0.5 + 0.6 * u), p = new Path2D(), k = z * 0.18; p.moveTo(m.x - z * 0.8, m.y - z + k); p.lineTo(m.x + z, m.y - z - k); p.lineTo(m.x - z, m.y + z + k); p.lineTo(m.x + z * 0.8, m.y + z - k); g.strokeStyle = css(STICKER, a * 0.95); g.lineWidth = 3.8 * s; g.stroke(p); g.strokeStyle = css(SYMBI_INK, a * 0.85); g.lineWidth = 1.5 * s; g.stroke(p); }
  }
  if (c.dizzy > 0.1) for (let i = 0; i < 5; i++) { const a = c.time * 3.6 + (i * TAU) / 5, x = c.head.x + Math.cos(a) * 17 * s, y = c.head.y - 30 * s + Math.sin(a) * 4.5 * s, r = (2.7 + 0.5 * Math.sin(a)) * s * c.dizzy, p = new Path2D(); for (let k = 0; k < 10; k++) { const q = (k * TAU) / 10 - TAU / 4 + Math.sin(a) * 0.3, R = k % 2 ? r * 0.48 : r; p.lineTo(x + Math.cos(q) * R, y + Math.sin(q) * R); } p.closePath(); g.strokeStyle = css(STICKER); g.lineWidth = 2.4 * s; g.stroke(p); g.fillStyle = accent; g.fill(p); }
  if (f.act === "roar" && o.say) { const k = Math.min(1, f.at / 0.12) * clamp01((1.25 - f.at) / 0.12); speech(g, c.head.x + Math.cos(c.headYaw) * 6 * s, c.head.y - 27 * s, s, o.say, k * (1 + 0.12 * Math.sin(Math.min(1, f.at / 0.25) * Math.PI)), SYMBI_INK, STICKER); }
  if (o.bones) bones(g, c, light, deep);
  g.restore();
}

function bones(g: C2, c: Beast, light: Rgb, deep: Rgb): void {
  g.strokeStyle = css(light); g.fillStyle = css(deep); g.lineWidth = 1; g.beginPath(); g.moveTo(c.hip.x, c.hip.y); g.lineTo(c.chest.x, c.chest.y); g.lineTo(c.head.x, c.head.y);
  for (const p of c.paws) { g.moveTo(p.jx, p.jy); g.lineTo(p.kx, p.ky); g.lineTo(p.px, p.py); } g.moveTo(c.tail.x[0]!, c.tail.y[0]!); for (let i = 1; i < TAIL; i++) g.lineTo(c.tail.x[i]!, c.tail.y[i]!); g.stroke();
  for (const q of [c.hip, c.chest, c.head]) { g.beginPath(); g.arc(q.x, q.y, 2.4, 0, TAU); g.fill(); g.beginPath(); g.arc(q.x, q.y, q.r, 0, TAU); g.stroke(); }
  for (const p of c.paws) { g.beginPath(); g.arc(p.px, p.py, 2, 0, TAU); g.fill(); g.beginPath(); g.arc(p.kx, p.ky, 1.6, 0, TAU); g.fill(); }
}
