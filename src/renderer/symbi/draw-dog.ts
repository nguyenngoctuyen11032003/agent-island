// Vẽ chó con kiểu nhãn dán: một bóng liền khối viền trắng ngà dày, mảng màu phẳng, rất ít nét gấp.
// Mọi mảng lông (ngực, bụng, trán, mõm) là chỏm cầu dán trên khối tròn rồi chiếu ra, nên quay góc nào cũng trượt êm, không bật ra hay bị cắt sai.
import { TAIL, type Beast } from "../../core/symbi/beast";
import { Blob } from "../../core/symbi/blob";
import { DOG_BODY, DOG_COAT, DOG_CREAM, DOG_DUST, DOG_EAR, DOG_FAR, DOG_LINE, DOG_NOSE, type DogMood, type V3 } from "../../core/symbi/dog-body";
import { STICKER, SYMBI_ENERGY, SYMBI_INK, SYMBI_MAW, SYMBI_TONGUE, SYMBI_TOOTH, type Rgb } from "../../core/symbi/types";
import { css, pats, ripple, shadow, shakes, speech, TAU, type C2, type DrawOptions } from "./kit";

type PawT = Beast["paws"][number];
const blob = new Blob(112);
const A = { x: 0, y: 0, z: 0 }, B = { ...A }, D = { ...A }, E = { ...A }, F = { ...A };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ramp = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const mix = (a: Rgb, b: Rgb, k: number) => css([Math.round(lerp(a[0], b[0], k)), Math.round(lerp(a[1], b[1], k)), Math.round(lerp(a[2], b[2], k))]);

/** đường viền của bóng; lỗ hẹp hơn least (hai lần diện tích) coi như đặc, khỏi thành đốm nhấp nháy giữa lông */
function outline(least: number): Path2D {
  const all = new Path2D(); let p = new Path2D(), x0 = 0, y0 = 0, area = 0;
  blob.trace((x, y) => { p = new Path2D(); p.moveTo(x, y); x0 = x; y0 = y; area = 0; }, (cx, cy, x, y) => { p.quadraticCurveTo(cx, cy, x, y); area += x0 * y - x * y0; x0 = x; y0 = y; }, () => { p.closePath(); if (area >= 0 || -area > least) all.addPath(p); });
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

/** dải lông chạy dọc thân (bụng): hai chỏm ở hai đầu, nối bằng hai mép thẳng nên không gợn sóng */
const edgeL = { x: 0, y: 0 }, edgeR = { x: 0, y: 0 };
function strip(g: C2, c: Beast, k0: number, k1: number, grow: number, d: V3, r: V3, open: number): void {
  if (open < 0.12) return;
  const X = (k: number) => lerp(c.hip.x, c.chest.x, k), Y = (k: number) => lerp(c.hip.y, c.chest.y, k), W = (k: number) => lerp(hipR, chestR, k) + grow;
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

/** bán kính hông và ngực để vẽ (gọn hơn khung xương để chân lộ ra); sit: 0 đứng, 1 ngồi hay nằm; lean: thân dựng thẳng khi ngồi */
let hipR = 0, chestR = 0, sit = 0, lean = 0;
/** quay lưng về phía người xem 0..1: thân, và đầu */
let behind = 0, nape = 0;
function measure(c: Beast, s: number): void {
  sit = ramp(9.8, 11.2, c.hip.r / s); lean = sit * ramp(1, 5, (c.hip.y - c.chest.y) / s);
  hipR = (lerp(9.5, 11, sit) + 1.6 * c.ball) * s; chestR = (10.1 + 1 * c.ball) * s;
  behind = ramp(0.35, 0.75, -c.mood!.fore.z) * (1 - c.ball) * (1 - ramp(0, 0.5, c.mood!.top.y)); nape = ramp(0.5, 0.88, -Math.sin(c.headYaw)) * (1 - c.ball);
}

/** chân sẽ vẽ: bản sao của chân thật, nắn lại ở vài góc nhìn khó; chân thật giữ nguyên */
const P: PawT[] = [];
/** mỗi chân trước lúc vỗ quay lưng: tất hiện bao nhiêu, và chỗ bàn tay ló ra cạnh thân (để vạch chạm đi cùng) */
const shown = [0, 0, 0, 0], pat = { on: 0, x: 0, dir: 0 };
/** mép thân bên q (-1 trái, 1 phải) ở độ cao y */
function flank(c: Beast, q: number, y: number): number {
  let best = -1e9; for (let i = 0; i <= 4; i++) { const k = i / 4, r = lerp(hipR, chestR, k), d = y - lerp(c.hip.y, c.chest.y, k); if (Math.abs(d) < r) best = Math.max(best, q * lerp(c.hip.x, c.chest.x, k) + Math.sqrt(r * r - d * d)); }
  return q * (best > -1e8 ? best : q * c.chest.x + chestR);
}
function stage(c: Beast, m: DogMood, s: number): void {
  pat.on = 0; const front = ramp(0.4, 0.75, m.fore.z) * (1 - sit) * (1 - c.ball);
  c.paws.forEach((o, i) => {
    const p = Object.assign((P[i] ??= { ...o }), o); shown[i] = 1;
    // thân nhìn gần chính diện: gốc chân sau nép vào sau hông, bóng thân tròn chứ không lòi góc
    if (!p.front && front > 0) { const x = 0.5 * front * (c.hip.x - p.jx), y = 0.3 * front * (c.hip.y - p.jy); p.jx += x; p.jy += y; p.kx += x * 0.7; p.ky += y * 0.7; }
    // cuộn bóng: bốn chân thu hẳn vào trong, bóng tròn đều
    if (c.ball > 0.01) { const k = 0.7 * c.ball, x = (c.hip.x + c.chest.x) / 2, y = (c.hip.y + c.chest.y) / 2; p.px = lerp(p.px, x, k); p.py = lerp(p.py, y + 3 * s, k); p.kx = lerp(p.kx, x, k); p.ky = lerp(p.ky, y, k); p.jx = lerp(p.jx, x, k * 0.6); p.jy = lerp(p.jy, y, k * 0.6); }
    if (!p.front || p.strike < 0 || behind < 0.01) return;
    // quay lưng mà vỗ: chạm rồi thì nửa bàn tay ló tròn trịa ở cạnh thân, xong thu gọn vào sau, không để lại mảnh vụn. Ló về phía điểm bấm, bấm ngay giữa thì về phía không có đuôi
    const k = behind * ramp(0.12, 0.17, p.strike) * (1 - ramp(0.5, 0.64, p.strike)), q = clamp((p.hx - c.chest.x) / s + 3 * clamp(6 * Math.cos(c.yaw), -1, 1), -1, 1), y = p.py - 3 * s, x = flank(c, q < 0 ? -1 : 1, y) + q * 1.6 * s;
    p.px = lerp(p.px, x, k); p.kx = lerp(p.kx, (p.jx + p.px) / 2, k); p.ky = lerp(p.ky, (p.jy + p.py) / 2, k);
    const side = p.px < c.chest.x ? -1 : 1, out = (side * (p.px - flank(c, side, y))) / s; shown[i] = lerp(1, ramp(-0.8, 0.6, out) * (1 - ramp(0.5, 0.58, p.strike)), behind); if (shown[i]! < 0.4) shown[i] = 0;
    if (p.strike > 0.12) { pat.on = behind; pat.x = x; pat.dir = q < 0 ? Math.PI + 0.12 : -0.12; }
  });
}

type Put = (ax: number, ay: number, ra: number, bx: number, by: number, rb: number) => void;
/** mõm: ngắn, tròn, nhô hẳn ra trước; hàm dưới hạ xuống khi há miệng */
function muzzleParts(c: Beast, put: Put, gape: number): void {
  const r = c.head.r, o = 1 - 0.34 * c.ball - 0.28 * nape;
  c.onHead(0, -0.45, 0.62, A); c.onHead(0, -0.28, 1.31 * o, B); put(A.x, A.y, r * 0.45, B.x, B.y, r * 0.33);
  c.onHead(-0.2, -0.36, 1.12 * o, A); c.onHead(0.2, -0.36, 1.12 * o, B); put(A.x, A.y, r * 0.35, B.x, B.y, r * 0.35);
  if (gape > 0.03) { c.onHead(0, -0.6, 0.7, A); c.onHead(0, -0.5 - 0.34 * gape, 1.2, B); put(A.x, A.y, r * 0.34, B.x, B.y, r * 0.24); }
}
/** sọ tròn to, má phúng */
function skullParts(c: Beast, put: Put): void {
  const r = c.head.r; c.onHead(-1.57, 0.05, 0.1, A); c.onHead(1.57, 0.05, 0.1, B); put(A.x, A.y, r * 0.94, B.x, B.y, r * 0.94);
  c.onHead(-0.85, -0.42, 0.42, A); c.onHead(0.85, -0.42, 0.42, B); put(A.x, A.y, r * 0.58, B.x, B.y, r * 0.58);
}
/** chóp mũi: ở đầu mõm, có phần riêng trong bóng nên không bao giờ bị cắt cụt */
const noseAt = (c: Beast) => { c.onHead(0, -0.1, 1.5 - 0.44 * c.ball - 0.44 * nape, A); return ramp(-0.9, -0.6, A.z); };
const gapeOf = (c: Beast) => Math.max(c.mouth, 0.34 * c.pant);

/** lưỡi: gốc ở môi, lả theo hơi thở và theo gió */
const lick = { x0: 0, y0: 0, x1: 0, y1: 0, kx: 0, ky: 0, on: 0 };
function tongue(c: Beast, s: number, m: DogMood): void {
  const k = c.pant * (1 - ramp(0.1, 0.4, c.mouth)) * (1 - c.ball); lick.on = 0;
  c.onHead(0.06, -0.56, 1.2, A); if (k < 0.04 || A.z < -0.25) return;
  const f = c.frame!, puff = 0.5 + 0.5 * Math.sin(c.time * 26), wind = clamp(f.vx * 0.005, -3.5, 3.5), l = (3.4 + 1.6 * puff + Math.min(1.5, Math.abs(f.vx) * 0.002)) * k * ramp(-0.25, 0.15, A.z);
  lick.on = k; lick.x0 = A.x; lick.y0 = A.y; lick.x1 = A.x + (0.9 * Math.cos(c.headYaw) - wind + m.tilt * 3) * s * k; lick.y1 = A.y + (l + 0.6) * s; lick.kx = A.x + 1.2 * Math.cos(c.headYaw) * s * k; lick.ky = A.y + l * 0.5 * s;
}

/** tất kem của chân phía xa */
const FAR_SOCK: Rgb = [228, 188, 144];
/** cổ chân, bàn chân (đơn vị thân) */
const SHIN = 3.4, PAW = 3.9, SEAL = 3.2;
let hem: Path2D;
function build(c: Beast, s: number): Path2D {
  blob.begin((c.hip.x + c.head.x) / 2, (c.hip.y + c.chest.y) / 2 - 6 * s, 1.25 * s);
  blob.add(c.hip.x, c.hip.y, hipR, c.chest.x, c.chest.y, chestR, 1);
  blob.add(c.chest.x, c.chest.y, chestR * 0.86, c.head.x, c.head.y, c.head.r * 0.6, 5 * s);
  for (const p of P) {
    blob.add(p.jx, p.jy, (p.front ? 4.4 : 5.6) * s, p.kx, p.ky, (p.front ? 3.6 : 3.9) * s, 3 * s);
    blob.add(p.kx, p.ky, (p.front ? 3.6 : 3.9) * s, p.px, p.py - 3.4 * s, SHIN * s, 1.6 * s);
    const t = Math.cos(c.yaw) * 1.7 * s, w = p.front ? PAW : PAW * (1 - 0.18 * sit); blob.add(p.px - t * 0.3, p.py + (1.2 - w) * s, w * s, p.px + t, p.py + (1.4 - w) * s, w * s, 0.8 * s);
  }
  if (c.ball > 0.2) blob.dot((c.hip.x + c.chest.x) / 2, (c.hip.y + c.chest.y) / 2, 15.2 * c.ball * s, 3 * s);
  const put: Put = (ax, ay, ra, bx, by, rb) => blob.add(ax, ay, ra, bx, by, rb, 2.4 * s);
  skullParts(c, put); muzzleParts(c, put, gapeOf(c));
  const tip = noseAt(c); if (tip > 0.1) blob.dot(A.x, A.y, 2.2 * s * tip, 1.4 * s);
  if (lick.on > 0.2) blob.add(lick.x0, lick.y0, 1.9 * s, lick.x1, lick.y1, 2 * s, 0.8 * s);
  const body = outline(110 * s * s);
  // vành ngà chỉ đi quanh ngoài, theo hình đã lấp khe hẹp giữa các chân, để không tự khép thành vòng, thành móc giữa bụng; trong khe tô màu chân khuất (ngà thì thành mảng trắng bật tắt giữa bụng)
  blob.seal(SEAL * s, (c.hip.y + c.chest.y) / 2);
  hem = outline(Infinity);
  return body;
}

/** đuôi: lưỡi kiếm thuôn, gốc và chót đều tròn; edge là đường mép bỏ phần gốc, để vẽ nét tách khi đuôi nằm trước thân */
const sx = new Float32Array(TAIL * 2), sy = new Float32Array(TAIL * 2);
function blade(px: Float32Array, py: Float32Array, ra: number, rb: number): { fill: Path2D; edge: Path2D } {
  const z = TAIL - 1, n = TAIL * 2, fill = new Path2D(), edge = new Path2D();
  // hai mép nối nhau thành một dãy: mép trái từ gốc ra chót rồi mép phải quay về
  for (let i = 0; i < TAIL; i++) { const a = i ? i - 1 : 0, b = i < z ? i + 1 : z, dx = px[b]! - px[a]!, dy = py[b]! - py[a]!, l = Math.hypot(dx, dy) || 1, h = lerp(ra, rb, (i / z) ** 0.8), ox = (-dy / l) * h, oy = (dx / l) * h; sx[i] = px[i]! + ox; sy[i] = py[i]! + oy; sx[n - 1 - i] = px[i]! - ox; sy[n - 1 - i] = py[i]! - oy; }
  const side = (p: Path2D, from: number, to: number) => { for (let i = from; i < to; i++) p.quadraticCurveTo(sx[i]!, sy[i]!, (sx[i]! + sx[i + 1]!) / 2, (sy[i]! + sy[i + 1]!) / 2); p.lineTo(sx[to]!, sy[to]!); }, tip = Math.atan2(sy[z]! - py[z]!, sx[z]! - px[z]!), root = Math.atan2(sy[n - 1]! - py[0]!, sx[n - 1]! - px[0]!);
  fill.moveTo(sx[0]!, sy[0]!); side(fill, 1, z); fill.arc(px[z]!, py[z]!, rb, tip, tip - Math.PI, true); side(fill, TAIL + 1, n - 1); fill.arc(px[0]!, py[0]!, ra, root, root - Math.PI, true); fill.closePath();
  edge.moveTo(sx[1]!, sy[1]!); side(edge, 2, z); edge.arc(px[z]!, py[z]!, rb, tip, tip - Math.PI, true); side(edge, TAIL + 1, n - 2);
  return { fill, edge };
}

/** đuôi sẽ vẽ. Quay lưng thì phối cảnh dồn đuôi thành một cục giữa lưng: nắn thành một nét cong mềm đưa ra cạnh hông rồi vểnh lên, vẫn vẫy theo nhịp; cuộn ngủ thì áp sát thân, không hở khe */
/** đuôi đang vắt ngang giữa lưng 0..1 */
let mid = 0;
const tx = new Float32Array(TAIL), ty = new Float32Array(TAIL);
function layTail(c: Beast, m: DogMood, s: number): void {
  const { x, y } = c.tail, z = TAIL - 1; tx.set(x); ty.set(y);
  if (m.coil > 0.01) { const X = lerp(c.hip.x, c.chest.x, 0.4), Y = lerp(c.hip.y, c.chest.y, 0.4); for (let i = 1; i < TAIL; i++) { const k = 0.2 * m.coil * Math.min(1, i / 4); tx[i] = lerp(tx[i]!, X, k); ty[i] = lerp(ty[i]!, Y, k); } }
  // cuộn bóng: đuôi giấu hẳn vào trong bóng
  if (c.ball > 0.01) { const X = (c.hip.x + c.chest.x) / 2, Y = (c.hip.y + c.chest.y) / 2; for (let i = 0; i < TAIL; i++) { tx[i] = lerp(tx[i]!, X + (i - 4) * 0.4 * s, c.ball); ty[i] = lerp(ty[i]!, Y, c.ball); } }
  // nhìn chính diện mà đầu đã ngoảnh sang bên: đuôi ngả ra phía gáy, không mọc từ đỉnh sọ
  const front = ramp(0.45, 0.8, m.fore.z) * (1 - sit) * (1 - m.coil) * (1 - c.ball) * (1 - ramp(0, 0.5, m.top.y)), away = clamp(-1.6 * Math.cos(c.headYaw), -1, 1) * front;
  if (front > 0.01) for (let i = 0; i < TAIL; i++) { tx[i]! += away * (1 + (16 * i) / z) * s; ty[i]! += Math.abs(away) * 2.5 * s; }
  const k = behind * (1 - sit) * (1 - m.coil); mid = 0; if (k < 0.01) return;
  // đổi bên thật nhanh; đúng lúc ở giữa lưng thì ngắn lại cho chót đuôi nằm dưới vòng cổ
  const side = -clamp(Math.cos(c.yaw) * 6, -1, 1); mid = k * (1 - Math.abs(side)); const step = (lerp(22, 11.5, 1 - Math.abs(side)) / z) * s; let X = x[0]!, Y = y[0]!;
  for (let i = 1; i < TAIL; i++) { const u = (i - 0.5) / z, a = side * lerp(1.55, 0.05, u) + m.wag * (0.3 + 0.55 * u); X += Math.sin(a) * step; Y -= Math.cos(a) * step; tx[i] = lerp(tx[i]!, X, k); ty[i] = lerp(ty[i]!, Y, k); }
}

/** chân gần (1) hay xa (0): so hai bên thân; nhìn thẳng mặt thì hai chân trước đều gần, nhìn từ sau thì hai chân sau. Ngồi quay lưng thì chân sau thò ra trước bụng, phải khuất */
function nearOf(p: PawT, m: DogMood, seen: number): number {
  if (!p.front && sit > 0.5 && m.fore.z < -0.2) return 0;
  // chân đang vỗ luôn mang tất kem, để lúc thu về khớp với bàn chân vẽ đè phía trước
  const slap = p.strike < 0 ? 0 : ramp(0, 0.06, p.strike) * (1 - ramp(0.8, 1, p.strike)) * seen;
  return Math.max(slap, ramp(-0.7, 0.7, p.side * m.right.z * 7 + (p.front ? m.fore.z > 0 ? lerp(5, 9, sit) : 5 : -5) * m.fore.z));
}
/** chân: một ống mềm, tất kem ngắn; phía xa chỉ là cùng màu lông tối hơn. Tô rộng hơn bóng một chút vì đã có bóng cắt mép */
function limb(g: C2, c: Beast, p: PawT, s: number, near: number): void {
  const ex = p.px, ey = p.py - 3.4 * s, w = (2 * SHIN + 1.6) * s, x = Math.cos(c.yaw) * 0.6 * s;
  const leg = new Path2D(); leg.moveTo(p.jx, p.jy); leg.quadraticCurveTo(p.kx, p.ky, ex, ey);
  // chân gần khi đứng, đi: viền nhạt đậm dần về bàn, để đọc rõ từng chiếc trên thân cùng màu
  const edge = ramp(0.6, 1, near) * (1 - sit) * (1 - c.ball); if (edge > 0.02) { const fade = g.createLinearGradient(p.jx, p.jy, ex, ey); fade.addColorStop(0.3, css(DOG_LINE, 0)); fade.addColorStop(0.85, css(DOG_LINE, 0.3 * edge)); g.strokeStyle = fade; g.lineWidth = w + 1.7 * s; g.stroke(leg); }
  g.strokeStyle = g.fillStyle = mix(DOG_FAR, DOG_COAT, Math.max(near, behind, Math.min(1, 1.6 * c.ball))); g.lineWidth = w; g.stroke(leg);
  g.beginPath(); g.ellipse(ex + x, p.py - 2.5 * s, 4.8 * s, 4.2 * s, 0, 0, TAU); if (!p.front && near >= 0.5) { const hx = lerp(p.jx, p.kx, 0.3), hy = lerp(p.jy, p.ky, 0.3); g.moveTo(hx + 6 * s, hy); g.arc(hx, hy, 6 * s, 0, TAU); } g.fill();
  // nhìn gần chính diện: đùi cùng màu thân, chỉ cẳng chân là tối
  const f = p.front ? 0 : ramp(0.45, 0.75, c.mood!.fore.z) * (1 - sit); if (f > 0.01) { const hx = lerp(p.jx, p.kx, 0.3), hy = lerp(p.jy, p.ky, 0.3); g.fillStyle = css(DOG_COAT); g.beginPath(); g.arc(hx, hy, 7 * f * s, 0, TAU); g.fill(); }
}
/** tất: luôn đúng màu kem; lúc đổi giữa gần và xa thì dâng lên hay tụt xuống từ mũi chân chứ không pha màu. Viền một nét rất nhạt để hai bàn chân kề nhau không dính làm một */
function sock(g: C2, c: Beast, p: PawT, q: number, near: number): void {
  const on = 1 - ramp(0, 0.4, c.ball), k = near * on, s = q * (p.front ? 1 : 1 - 0.18 * sit), x = Math.cos(c.yaw) * 0.6 * q, far = on * (1 - behind);
  // chân xa: tất nhỏ hơn, ngả nâu
  if (far > 0.12 && k < 0.95) { const h = 3.1 * s * far; g.fillStyle = css(FAR_SOCK); g.beginPath(); g.ellipse(p.px + x, p.py + 1.9 * s - h, 4.3 * s, h, 0, 0, TAU); g.fill(); }
  if (k < 0.12) return;
  // ngồi: bàn chân sau kem đậm hơn một bậc, nét tách đậm hơn, để cỡ nhỏ vẫn đếm được chân
  const h = 4.3 * s * k; g.beginPath(); g.ellipse(p.px + x, p.py + 1.9 * s - h, 4.4 * s, h, 0, 0, TAU); g.strokeStyle = css(DOG_LINE, 0.26 + 0.16 * sit); g.lineWidth = Math.max(1.6 * s, 1.1 * sit); g.stroke(); g.fillStyle = p.front || sit < 0.01 ? css(DOG_CREAM) : mix(DOG_CREAM, FAR_SOCK, 0.4 * sit); g.fill();
}
/** chân đang làm việc (vỗ, gãi tai) vắt trước mặt: cả cẳng hay chỉ cổ chân, có nét mảnh tách khỏi nền */
function reach(g: C2, c: Beast, body: Path2D, p: PawT, s: number, a: number, arm: Path2D): void {
  const q = new Path2D(); q.ellipse(p.px, p.py - 2.6 * s, 4.7 * s, 4.1 * s, 0, 0, TAU);
  g.save(); g.clip(body); if (a < 1) emerge(g, c, s, a, 1.75); g.strokeStyle = css(DOG_LINE, 0.32); g.lineWidth = (2 * SHIN + 1.8) * s; g.lineCap = "butt"; g.stroke(arm); g.lineWidth = 1.8 * s; g.stroke(q);
  g.lineCap = "round"; g.strokeStyle = css(DOG_COAT); g.lineWidth = 2 * SHIN * s; g.stroke(arm); g.fillStyle = css(DOG_CREAM); g.fill(q); g.restore();
}

/** tai rủ: chiếc lá dày mọc từ mép đỉnh đầu, bầu ở phần dưới, cong theo hướng đang văng */
function flap(c: Beast, i: 0 | 1, s: number): Path2D {
  const side = i ? 1 : -1, q = c.flaps[i], p = new Path2D(), m = c.mood!, up = 0.2 * m.perk - 0.12 * m.back, far = ramp(0.15, -0.16, side * Math.cos(c.headYaw)) * (1 - nape), k = 1 - 0.14 * far, face = ramp(0.6, 0.98, Math.sin(c.headYaw));
  // phía xa: gốc hạ xuống cho đỉnh đầu tròn sạch; nhìn thẳng mặt: gốc ra ngoài và tai không đổ vào che mắt; cuộn bóng: tai ngắn lại, áp vào thân
  let qx = q.x * (q.x * side > 0 ? 1 - 0.9 * face : 1) - side * 2.6 * s * face, qy = q.y;
  if (c.ball > 0.01) { const hx = (c.hip.x + c.chest.x) / 2 - q.rx, hy = (c.hip.y + c.chest.y) / 2 - q.ry, l = Math.hypot(hx, hy) || 1; qx = lerp(qx, (hx / l) * 15 * s, c.ball); qy = lerp(qy, (hy / l) * 15 * s, c.ball); }
  c.onHead(side * (1.36 + 0.3 * far + 0.2 * face), 0.7 + up - 0.24 * far, k, A); c.onHead(side * 1.85, 0.5 + up - 0.12 * far, k, B);
  const l = Math.hypot(qx, qy) || 1, dx = qx / l, dy = qy / l; let nx = -dy, ny = dx; if ((A.x - B.x) * nx + (A.y - B.y) * ny < 0) { nx = -nx; ny = -ny; }
  const half = Math.max(3.6 * s, Math.abs((A.x - B.x) * nx + (A.y - B.y) * ny) * 0.5), mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, ax = mx + nx * half, ay = my + ny * half, bx = mx - nx * half, by = my - ny * half, tx = q.rx + qx, ty = q.ry + qy, w = (4.15 + 1.2 * Math.abs(Math.cos(c.headYaw))) * s;
  const at = (k: number, o: number): [number, number] => [lerp(mx, tx, k) + nx * o, lerp(my, ty, k) + ny * o];
  p.moveTo(ax, ay); p.bezierCurveTo(...at(0.3, half + 1.1 * s), ...at(0.6, w * 1.12), ...at(0.82, w * 0.92)); p.bezierCurveTo(...at(0.98, w * 0.7), ...at(1.07, w * 0.4), ...at(1.07, 0)); p.bezierCurveTo(...at(1.07, -w * 0.4), ...at(0.98, -w * 0.7), ...at(0.82, -w * 0.92)); p.bezierCurveTo(...at(0.6, -w * 1.12), ...at(0.3, -half - 1.1 * s), bx, by); p.bezierCurveTo(bx - dx * half * 1.15, by - dy * half * 1.15, ax - dx * half * 1.15, ay - dy * half * 1.15, ax, ay); p.closePath();
  return p;
}

/** cuộn bóng mà mặt chúc xuống đất thì giấu mắt và miệng, chỉ còn mũi */
const low = { x: 0, y: 0, z: 0 };
const hush = (c: Beast) => { if (c.ball < 0.05) return 1; c.onHead(0, 0, 1, low); return 1 - c.ball * ramp(0, 0.45, (low.y - c.head.y) / c.head.r); };
/** mắt cún: hạt đen tròn hiền, một đốm sáng nhỏ; khép thì thành cung mềm */
function eye(g: C2, c: Beast, side: number, s: number): void {
  // mắt phía xa nhích về phía mõm khi đầu quay nghiêng, không áp vào mép tai
  const up = 0.1; c.onHead(side * 0.52, up, 0.95, A); const at = side * (0.52 - 0.13 * ramp(0.75, 0.5, A.z));
  c.onHead(at, up, 0.95, A);
  const seen = ramp(0.08, 0.4, A.z) * hush(c) * (side * Math.cos(c.headYaw) < 0 ? 1 - ramp(0.2, 0.7, c.ball) : 1);
  if (seen < 0.02) return;
  c.onHead(at, up + 0.2, 0.95, B);
  const q = clamp(Math.atan2(B.x - A.x, A.y - B.y) * 0.75, -0.6, 0.6), thin = Math.min(1, 0.3 + A.z * 0.9) * (0.4 + 0.6 * seen);
  g.save(); g.globalAlpha *= Math.min(1, seen * 2.5); g.translate(A.x, A.y); g.rotate(q); g.scale(thin, 0.8 + 0.2 * seen); g.strokeStyle = g.fillStyle = css(DOG_NOSE);
  if (c.dizzy > 0.5) { g.lineWidth = 1.3 * s; g.beginPath(); for (let i = 0; i <= 18; i++) { const a = i * 0.6 + side * c.time * 7, r = (0.3 + i * 0.22) * s; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); }
  else if (c.blink < 0.4 || c.happy > 0.5) { const u = c.happy > 0.5 ? -1 : 1; g.lineWidth = 1.8 * s; g.beginPath(); g.moveTo(-3.2 * s, -u * 0.9 * s); g.quadraticCurveTo(0, u * 2.9 * s, 3.2 * s, -u * 0.9 * s); g.stroke(); }
  else {
    const o = 0.35 + 0.65 * ramp(0.25, 0.85, c.blink), w = (2.85 + 0.3 * c.pupil) * s, h = (3.3 + 0.3 * c.pupil) * s * o;
    g.translate(c.look.x * 0.5 * s, c.look.y * 0.4 * s + (1 - o) * s); g.beginPath(); g.ellipse(0, 0, w, h, 0, 0, TAU); g.fill();
    g.fillStyle = css(SYMBI_TOOTH); g.beginPath(); g.arc(-0.95 * s, -1.25 * s * o, 1 * s * o, 0, TAU); g.fill();
  }
  g.restore();
}

/** mũi, miệng, lưỡi trên mõm; quay lưng thì vẽ trước sọ để sọ tự che */
function snout(g: C2, c: Beast, s: number): void {
  const back = noseAt(c), NX = A.x, NY = A.y;
  const gape = gapeOf(c), m = c.mood!;
  // khóe miệng hai bên, môi trên, hàm dưới; khóe khuất thì co về giữa
  c.onHead(0, -0.37, 1.42, B); const sad = 0.34 + 0.3 * m.glum; c.onHead(-0.4, -sad, 1.22, D); c.onHead(0.4, -sad, 1.22, E);
  const kl = ramp(-0.1, 0.3, D.z), kr = ramp(-0.1, 0.3, E.z), lx = lerp(B.x, D.x, kl), ly = lerp(B.y, D.y, kl), rx = lerp(B.x, E.x, kr), ry = lerp(B.y, E.y, kr);
  g.save(); g.globalAlpha *= ramp(-0.45, -0.1, B.z) * hush(c) * (1 - ramp(0.3, 0.7, c.ball)); // khuất sau má thì tắt dần
  if (gape > 0.05) {
    c.onHead(0, -0.56 - 0.34 * gape, 1.36, F);
    const p = new Path2D(); p.moveTo(lx, ly); p.quadraticCurveTo((lx + B.x) / 2, (ly + B.y) / 2 + 1.4 * s, B.x, B.y); p.quadraticCurveTo((rx + B.x) / 2, (ry + B.y) / 2 + 1.4 * s, rx, ry); p.quadraticCurveTo(lerp(rx, F.x, 0.25), F.y + 0.4 * s, F.x, F.y); p.quadraticCurveTo(lerp(lx, F.x, 0.25), F.y + 0.4 * s, lx, ly); p.closePath();
    g.fillStyle = g.strokeStyle = css(SYMBI_MAW); g.lineWidth = 0.9 * s; g.fill(p); g.stroke(p);
    if (c.mouth > 0.1) {
      g.save(); g.clip(p); g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.ellipse(F.x, F.y + 0.8 * s, 4.4 * s, 5 * s * c.mouth, 0, 0, TAU); g.fill(); g.restore();
      // ngáp: đầu lưỡi cuộn lên
      if (m.curlTongue > 0.1) { g.strokeStyle = css(SYMBI_TONGUE); g.lineWidth = 2.6 * s; g.beginPath(); g.moveTo(F.x, F.y - 1 * s); g.quadraticCurveTo(F.x + (F.x - c.head.x) * 0.2 * m.curlTongue, F.y + 0.5 * s, F.x + (F.x - c.head.x) * 0.16 * m.curlTongue, F.y - 3 * m.curlTongue * s); g.stroke(); }
    }
  } else { g.strokeStyle = css(DOG_LINE, 0.8); g.lineWidth = 1.1 * s; g.beginPath(); g.moveTo(lx, ly); g.quadraticCurveTo((lx + B.x) / 2, (ly + B.y) / 2 + 1.7 * s, B.x, B.y); g.quadraticCurveTo((rx + B.x) / 2, (ry + B.y) / 2 + 1.7 * s, rx, ry); g.stroke(); }
  if (lick.on > 0.05) { g.strokeStyle = css(SYMBI_TONGUE); g.lineWidth = 3.8 * s * Math.min(1, lick.on * 2); g.beginPath(); g.moveTo(lick.x0, lick.y0); g.quadraticCurveTo(lick.kx, lick.ky, lick.x1, lick.y1); g.stroke(); }
  g.restore();
  // mũi: hạt đậu gọn
  A.x = NX; A.y = NY; const wide = 0.7 + 0.3 * Math.max(0, Math.sin(c.headYaw)), nw = 3.1 * s * wide * back, nh = 2.3 * s * back, n = new Path2D();
  n.moveTo(A.x - nw, A.y - nh * 0.3); n.bezierCurveTo(A.x - nw, A.y - nh * 1.2, A.x + nw, A.y - nh * 1.2, A.x + nw, A.y - nh * 0.3); n.bezierCurveTo(A.x + nw, A.y + nh * 0.55, A.x + nw * 0.4, A.y + nh, A.x, A.y + nh); n.bezierCurveTo(A.x - nw * 0.4, A.y + nh, A.x - nw, A.y + nh * 0.55, A.x - nw, A.y - nh * 0.3); n.closePath();
  g.fillStyle = css(DOG_NOSE); g.fill(n);
}

/** vòng cổ: một dải trơn theo màu đã chọn, chiếu quanh cổ, chỉ vẽ nửa phía trước */
function collar(g: C2, c: Beast, m: DogMood, s: number, torso: Path2D, deep: Rgb, wide = 1): void {
  const k = 0.22, x = lerp(c.chest.x, c.head.x, k), y = lerp(c.chest.y, c.head.y, k), R = 8.8 * s, l = Math.hypot(m.neck.x, m.neck.y, m.neck.z) || 1, nx = m.neck.x / l, ny = m.neck.y / l, nz = m.neck.z / l, h = Math.max(0.12, Math.hypot(nx, ny)), ex = -ny / h, ey = nx / h;
  g.save(); g.clip(torso); g.lineCap = "butt"; g.beginPath(); for (let i = 0; i <= 12; i++) { const f = -0.25 + (i / 12) * (Math.PI + 0.5); g.lineTo(x + (Math.cos(f) * ex - (Math.sin(f) * nx * nz) / h) * R, y + (Math.cos(f) * ey - (Math.sin(f) * ny * nz) / h) * R); }
  g.strokeStyle = css(deep); g.lineWidth = 4 * s * wide * (1 - ramp(-0.05, 0.35, ny)); if (ny < 0.34) g.stroke(); g.restore();
}

/** chỉ cho hiện phần ngoài một hình tròn giữa đầu: thứ đang quay ra trước lộ dần từ mép đầu vào, không mờ đục */
function emerge(g: C2, c: Beast, s: number, a: number, wide = 1.06): void { const w = new Path2D(); w.rect(c.head.x - 60 * s, c.head.y - 60 * s, 120 * s, 120 * s); w.arc(c.head.x, c.head.y, c.head.r * wide * (1 - a), 0, TAU); g.clip(w, "evenodd"); }

function heart(x: number, y: number, r: number): Path2D { const p = new Path2D(); p.moveTo(x, y + r); p.bezierCurveTo(x - r * 1.7, y - r * 0.2, x - r * 0.8, y - r * 1.3, x, y - r * 0.4); p.bezierCurveTo(x + r * 0.8, y - r * 1.3, x + r * 1.7, y - r * 0.2, x, y + r); return p; }

export function drawDog(g: C2, c: Beast, o: DrawOptions): void {
  const f = c.frame, m = c.mood;
  if (!f || !m || f.life <= 0.01) return;
  const s = c.head.r / DOG_BODY.head, { light, deep } = SYMBI_ENERGY[o.energy], coat = css(DOG_COAT), cream = css(DOG_CREAM);
  g.save(); g.lineCap = "round"; g.lineJoin = "round";
  const cx = (c.hip.x + c.chest.x) / 2; measure(c, s); stage(c, m, s);
  shadow(g, cx + 2 * s, c.ground + 1 * s, 24 * s, 1.05 + Math.abs(Math.cos(c.yaw)) * 0.35, Math.max(0.08, 0.26 - c.high * 0.005));
  for (const r of c.rings) if (r.on) { const hid = pat.on > 0.5 && r.age < 0.34, x = hid ? pat.x : r.x; ripple(g, x, r.y + 1 * s, r.age / 0.36, s, DOG_LINE, STICKER); pats(g, x, r.y - 2 * s, hid ? pat.dir : r.dir ?? 0, r.age / 0.36, s, DOG_LINE, STICKER); }
  for (const q of c.motes) if (q.on && q.kind === "dust") { const u = q.age / q.life; g.fillStyle = css(DOG_DUST, 0.55 * (1 - u) ** 1.4); g.beginPath(); g.arc(q.x, q.y, q.size * (0.6 + u), 0, TAU); g.arc(q.x + q.size * 0.9, q.y + q.size * 0.35, q.size * (0.35 + 0.7 * u), 0, TAU); g.fill(); }

  layTail(c, m, s); tongue(c, s, m);
  const body = build(c, s), ears = [flap(c, 0, s), flap(c, 1, s)] as const, near = [0, 0], tailOver = c.tailNear && c.ball < 0.5, tail = blade(tx, ty, 3.6 * s, 2.1 * s), legs = P.map((p, i) => nearOf(p, m, shown[i]!));
  // tai: phía xa nằm sau đầu, phía gần nằm trước; ở giữa thì lộ dần từ mép đầu vào, không bật ra
  for (const i of [0, 1] as const) near[i] = ramp(-0.1, -0.04, (i ? 1 : -1) * Math.cos(c.headYaw) + 0.75 * nape); // quay lưng thì cả hai tai buông trước gáy

  // viền nhãn dán: vành ngà đều, mép ngoài chỉ thoáng tối để còn thấy trên nền trắng
  const rim = (color: string, w: number) => { g.strokeStyle = color; g.lineWidth = w * s; g.stroke(hem); g.stroke(tail.fill); for (const e of ears) g.stroke(e); };
  rim(css(DOG_LINE, 0.035), 5.5); rim(css(DOG_LINE, 0.035), 4.8); rim(css(STICKER), 3.8);

  // đuôi: lưỡi kiếm thuôn, chót trắng
  const drawTail = (edge: boolean) => {
    if (edge) { g.save(); g.clip(body); g.strokeStyle = css(DOG_LINE, 0.26 * (1 - behind) + 0.3 * mid); g.lineWidth = 1.8 * s; g.stroke(tail.edge); g.restore(); }
    g.fillStyle = coat; g.fill(tail.fill); g.save(); g.clip(tail.fill); g.lineCap = "round"; g.strokeStyle = cream; g.lineWidth = 6.4 * s; g.beginPath(); g.moveTo(tx[TAIL - 3]!, ty[TAIL - 3]!); for (let i = TAIL - 2; i < TAIL; i++) g.lineTo(tx[i]!, ty[i]!); g.lineTo(2 * tx[TAIL - 1]! - tx[TAIL - 2]!, 2 * ty[TAIL - 1]! - ty[TAIL - 2]!); g.stroke(); g.restore();
  };
  if (!tailOver) drawTail(false); // cuộn bóng thì đuôi thu ra sau thân
  g.fillStyle = css(DOG_FAR); g.fill(hem);
  g.fillStyle = coat; g.fill(body);
  g.save(); g.clip(body);
  // quay lưng thì hai chân trước, kể cả tay đang giơ, ở sau thân
  const past = (p: PawT, i: number) => legs[i]! < 0.5 || (p.front && m.fore.z < -0.3);
  // tay đang vỗ vẽ sau cùng trong nhóm này: chân đứng không che mất nó
  for (const on of [false, true]) P.forEach((p, i) => { if (past(p, i) && (p.strike >= 0) === on) { limb(g, c, p, s, legs[i]!); sock(g, c, p, s, legs[i]!); } });
  const torso = new Path2D(); cone(torso, c.hip.x, c.hip.y, hipR + 0.2 * s, c.chest.x, c.chest.y, chestR + 0.2 * s); cone(torso, c.chest.x, c.chest.y, chestR * 0.86, c.head.x, c.head.y, c.head.r * 0.6);
  g.fillStyle = coat; g.fill(torso);
  P.forEach((p, i) => { if (!past(p, i)) limb(g, c, p, s, legs[i]!); });
  // tất vẽ sau mọi cẳng chân, chân đứng gần người xem hơn vẽ sau: bàn chân nào cũng tròn vẹn
  for (const i of [0, 1, 2, 3].sort((a, b) => P[a]!.py - P[b]!.py)) if (!past(P[i]!, i)) sock(g, c, P[i]!, s, legs[i]!);
  // yếm kem dưới cổ và dải bụng; ngồi thẳng thì đổi thành một giọt mềm chạy từ ngực xuống bụng
  g.fillStyle = cream; g.save(); g.clip(torso);
  if (lean < 0.95) {
    A.x = m.fore.x * 0.9 - m.top.x * 0.3; A.y = m.fore.y * 0.9 - m.top.y * 0.3; A.z = m.fore.z * 0.9 - m.top.z * 0.3; const p = new Path2D(); cap(p, c.chest.x, c.chest.y, chestR + 0.2 * s, A, lerp(0.42, 0.68, ramp(0.2, 0.7, Math.sin(c.yaw))) * (1 - lean) * (1 - c.ball)); g.fill(p);
    A.x = -m.top.x; A.y = -m.top.y; A.z = -m.top.z; strip(g, c, 0.3, 0.85, 0.4 * s, A, m.right, 0.75 * (1 - lean) * ramp(-0.35, 0.2, A.z) * (1 - c.ball) * (1 - ramp(4, 9, (c.hip.y - c.chest.y) / s)));
  }
  if (lean > 0.05 && m.fore.z > 0) { const p = new Path2D(), q = (k: number, d: number): [number, number] => [lerp(c.hip.x, c.chest.x, k) + m.fore.x * d, lerp(c.hip.y, c.chest.y, k) + m.fore.y * d]; cone(p, ...q(1, 0.62 * chestR), 5.6 * lean * s, ...q(0.42, 0.72 * chestR), 3.4 * lean * s); g.fill(p); }
  g.restore();
  // ngồi thẳng: một nét nhạt tách hai chân trước
  if (lean > 0.3 && m.fore.z > 0.2) { const a = P[0]!, b = P[1]!; g.strokeStyle = css(DOG_LINE, 0.26 * lean); g.lineWidth = 1.1 * s; g.beginPath(); g.moveTo((a.px + b.px) / 2, (a.py + b.py) / 2 - 5 * s); g.lineTo((a.kx + b.kx) / 2, (a.ky + b.ky) / 2); g.stroke(); }
  // một nét gấp: vòng đùi
  g.lineWidth = 1 * s;
  if (c.ball < 0.3) P.forEach((p, i) => { const long = Math.hypot(p.px - p.jx, p.py - p.jy) / s; if (p.front || legs[i]! < 0.5 || long < 6) return; g.strokeStyle = css(DOG_LINE, 0.28 * ramp(6, 10, long) * (1 - behind) * (1 - c.ball / 0.3)); const w = Math.cos(c.yaw) >= 0 ? -0.35 : Math.PI + 0.35, x = lerp(p.jx, p.kx, 0.3), y = lerp(p.jy, p.ky, 0.3); g.beginPath(); g.arc(x, y, 5.8 * s, w - 0.7, w + 0.7); g.stroke(); });
  g.restore();
  // đuôi ở phía người xem, hoặc quấn quanh người khi cuộn ngủ
  const over = tailOver ? 1 : ramp(0.35, 0.8, m.coil);
  if (over > 0.02) { g.save(); g.globalAlpha *= over; drawTail(true); g.restore(); }
  if (nape * behind < 0.98) { g.save(); g.clip(body); collar(g, c, m, s, torso, deep); g.restore(); }

  const ear = (i: 0 | 1, a: number) => { g.save(); if (a < 1) emerge(g, c, s, a); g.fillStyle = css(DOG_EAR); g.fill(ears[i]); g.restore(); };
  for (const i of [0, 1] as const) if (near[i]! < 1) ear(i, 1);

  // đầu: sọ, mõm, vệt kem giữa trán
  const skull = new Path2D(), snoutP = new Path2D(), face = ramp(-0.5, -0.05, Math.sin(c.headYaw));
  skullParts(c, (ax, ay, ra, bx, by, rb) => cone(skull, ax, ay, ra + 0.15 * s, bx, by, rb + 0.15 * s)); muzzleParts(c, (ax, ay, ra, bx, by, rb) => cone(snoutP, ax, ay, ra + 0.15 * s, bx, by, rb + 0.15 * s), gapeOf(c));
  c.onHead(0, -0.3, 1.3, D); const front = ramp(-0.12, 0.2, D.z);
  g.save(); g.clip(body); const nl = Math.hypot(m.neck.x, m.neck.y, m.neck.z) || 1; g.strokeStyle = css(DOG_LINE, lerp(0.1, 0.3, ramp(0.3, 0.75, -m.neck.y / nl)) * face * (1 - ramp(0.1, 0.6, c.ball))); g.lineWidth = 1.8 * s; g.stroke(skull); g.strokeStyle = css(DOG_LINE, 0.42 * face); g.stroke(snoutP);
  g.fillStyle = cream; g.fill(snoutP); if (front < 1) snout(g, c, s); g.fillStyle = coat; g.fill(skull);
  if (front > 0) {
    g.fillStyle = cream; if (front === 1) g.fill(snoutP);
    g.save(); g.clip(skull); if (front < 1) emerge(g, c, s, front);
    // vệt trán: giọt mềm từ mõm lên giữa hai mắt
    const p = new Path2D(), w = c.head.r * (0.35 + 0.65 * Math.max(0, D.z)); c.onHead(0, -0.05, 0.9, A); c.onHead(0, 0.74, 0.92, B); cone(p, A.x, A.y, w * 0.28, B.x, B.y, w * 0.13); g.fill(p); if (front < 1) g.fill(snoutP); g.restore();
  }
  g.restore();
  // quay lưng: gáy gần người xem hơn sọ nên vòng cổ trùm lên đầu; đuôi gần nhất, trùm lên cả hai; bàn chân sau trùm lên gốc đuôi
  if (front <= 0 && nape * behind > 0.02) { g.save(); g.clip(body); collar(g, c, m, s, torso, deep, nape * behind); g.restore(); }
  if (tailOver && front <= 0) { drawTail(true); if (behind > 0.5 && sit < 0.5) { g.save(); g.clip(body); P.forEach((p, i) => { if (!p.front && !past(p, i)) sock(g, c, p, s, legs[i]!); }); g.restore(); } }
  eye(g, c, -1, s); eye(g, c, 1, s); if (front > 0) { g.save(); if (front < 1) { g.clip(skull); emerge(g, c, s, front); } snout(g, c, s); g.restore(); }
  for (const i of [0, 1] as const) if (near[i]! > 0) ear(i, near[i]!);

  for (const p of P) if (p.front && p.strike > 0.03 && p.strike < 0.82 && Math.sin(c.headYaw) > -0.2) {
    const a = ramp(0.04, 0.14, p.strike) * (1 - ramp(0.6, 0.82, p.strike)), y = p.py - 3.4 * s, wx = p.kx - p.px, wy = p.ky - y, k = Math.min(1, (4.5 * s) / (Math.hypot(wx, wy) || 1)), arm = new Path2D(); if (a < 0.02) continue;
    // chỉ bàn chân và cổ chân nằm trước mặt; cẳng chân ở sau mõm, không thành một khúc vắt ngang miệng
    arm.moveTo(p.px + wx * k, y + wy * k); arm.lineTo(p.px, y); reach(g, c, body, p, s, a, arm);
  }
  // gãi tai: cẳng chân sau nằm trước tai
  if (m.scratch > 0.12) for (const p of P) if (!p.front && p.side === m.near) { const arm = new Path2D(); arm.moveTo(p.jx, p.jy); arm.quadraticCurveTo(p.kx, p.ky, p.px, p.py - 3.4 * s); reach(g, c, body, p, s, ramp(0.12, 0.2, m.scratch), arm); }
  if (c.shaking > 0.05) shakes(g, cx, (c.head.y + c.ground) / 2, 38 * s, s, c.time, c.shaking, DOG_LINE, STICKER);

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
