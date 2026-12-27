// Vẽ mèo đen kiểu nhãn dán: một bóng đen phẳng liền khối, viền ngà đều, vài nét gấp thật mảnh, mắt là hai vòng màu ôm theo mặt cầu của đầu.
import { SLAP, TAIL, type Beast } from "../../core/symbi/beast";
import { Blob } from "../../core/symbi/blob";
import { CAT_BODY } from "../../core/symbi/cat-body";
import { STICKER, SYMBI_ENERGY, SYMBI_INK, SYMBI_TONGUE, type Rgb } from "../../core/symbi/types";
import { bolt, castShadow, css, pats, ripple, shakes, speech, taper, TAU, zap, type C2, type DrawOptions } from "./kit";

const BLACK: Rgb = [3, 3, 4], FOLD: Rgb = [128, 130, 138];
const blob = new Blob(120);
const A = { x: 0, y: 0, z: 0 }, B = { ...A }, D = { ...A };
/** gốc và ngọn của hai tai */
const EARS = [0, 1].map(() => ({ ax: 0, ay: 0, bx: 0, by: 0 }));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ramp = (a: number, b: number, v: number) => { const u = clamp01((v - a) / (b - a)); return u * u * (3 - 2 * u); };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** cuộn tròn thì cả mặt lẫn tai xoay về phía người xem, lăn như bánh xe: lúc nào cũng thấy ít nhất một mắt */
const rollFace = (c: Beast) => c.ball * 0.9 * (Math.cos(c.headYaw) < 0 ? -1 : 1);
/** tai: thẳng đứng, bạt ra sau (chạy, kêu) hoặc xoè ngang (cau có); mỗi bên giật riêng */
function placeEars(c: Beast): void {
  const r = c.head.r, spin = rollFace(c);
  // cúi hay ngẩng thì tai chỉ ngả theo một nửa: luôn mọc giữa đỉnh đầu, không trôi ra gáy hay ra trán
  const lean = Math.cos(c.headYaw) * Math.sin(c.headPitch) * Math.max(0, Math.cos(c.headPitch)) * r * 0.55 * (1 - c.ball);
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1, e = EARS[i]!, t = c.twitch[i]!, back = clamp01(c.ear + t * 0.3) * (1 - ramp(-0.15, 0.35, -Math.sin(c.headYaw))), flat = clamp01(c.flat + t * 0.28), lag = c.earLag * 0.6;
    c.onHead(side * 1.54 + lag * 0.5 + spin, 0.62 - 0.12 * flat, 0.4, A);
    c.onHead(side * lerp(lerp(1.66, 2.1, back), 1.7, flat) + lag + spin, lerp(lerp(1.19, 0.98, back), 0.6, flat), lerp(1.7, 1.58, Math.max(back, flat)), B);
    { const dx = B.x - A.x, dy = B.y - A.y, l = Math.hypot(dx, dy) || 1, m = r * 1.28 * (1 - c.ball); if (l < m) { B.x = A.x + dx / l * m; B.y = A.y + dy / l * m; } }
    if (c.ball > 0.1 && B.y > c.ground) { const k = Math.max(0.35, (c.ground - A.y) / (B.y - A.y)); B.x = lerp(A.x, B.x, k); B.y = lerp(A.y, B.y, k); } // lăn tới lúc tai chúc xuống: tai gập trên sàn, không xuyên qua sàn
    // nhìn ngang thì tai gần tụt hẳn xuống so với tai xa: nâng lại một nửa cho đôi tai cân nhau
    const even = side * r * 0.42 * Math.cos(c.headYaw) * 0.5 * (1 - c.ball);
    e.ax = A.x + lean * 0.23; e.ay = A.y - even * 0.35; e.bx = B.x + lean * 1.5; e.by = B.y - even * 0.63;
  }
  // nhìn đúng góc nghiêng: tai xa lùi vào sau sọ, tai gần cao và nhọn hẳn lên, còn một tai dứt khoát chứ không chập thành mấu cụt
  const one = (1 - ramp(0.2, 0.55, Math.abs(EARS[0]!.bx - EARS[1]!.bx) / r)) * (1 - c.ball); if (one < 0.01) return;
  const n = Math.cos(c.headYaw) > 0 ? 1 : 0, near = EARS[n]!, far = EARS[1 - n]!, up = 1 + 0.18 * one;
  far.bx = lerp(far.bx, far.ax, one * 0.8); far.by = lerp(far.by, far.ay, one * 0.8); const dx = (c.head.x - near.ax) * 0.3 * one; near.ax += dx; near.bx = near.ax + (near.bx + dx * 0.6 - near.ax) * up; near.by = near.ay + (near.by - near.ay) * up;
}
/** gốc tai (so với cỡ đầu) */
const EAR = 0.5;
/** ngọn của hai tai: bóng chung vẽ cả tai nhưng lưới không đủ mịn cho đầu nhọn, nên nửa trên vẽ đè bằng hai cạnh tiếp tuyến */
function earTips(r: number): Path2D {
  const p = new Path2D(), tip = r * 0.075;
  for (const e of EARS) {
    const dx = e.bx - e.ax, dy = e.by - e.ay, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, si = Math.min(0.96, (r * EAR - tip) / l), co = Math.sqrt(1 - si * si), q = Math.atan2(uy, ux), w = Math.acos(si);
    const mx = lerp(e.ax, e.bx, 0.45), my = lerp(e.ay, e.by, 0.45), half = r * lerp(EAR, 0.075, 0.45), nx = -uy * co, ny = ux * co, fx = ux * si, fy = uy * si;
    p.moveTo(mx + (nx + fx) * half, my + (ny + fy) * half); p.arc(e.bx, e.by, tip, q + w, q - w, true); p.lineTo(mx + (fx - nx) * half, my + (fy - ny) * half); p.closePath();
  }
  return p;
}

/** bản để vẽ của hông, bốn chân và đuôi (bộ xương giữ nguyên) */
const HIP = { x: 0, y: 0, r: 0 }, P: Beast["paws"] = [], TX = new Float32Array(TAIL), TY = new Float32Array(TAIL);
const turned = new WeakMap<Beast, { v: number; t: number }>();
/** nhìn gần trước mặt hay sau lưng khi đứng, đi, chạy: thân thành một cột thẳng trên hai chân hai làn, cặp chân phía xa nép khuất sau thân */
function stage(c: Beast, s: number): number {
  // thân dựng khi ngồi: hông thấp hơn ngực trên màn hình, đã trừ phần do nhìn theo chiều sâu (thân dài chừng 22, ép 0,42)
  const sy = Math.sin(c.yaw), up = ramp(11, 15, (c.ground - c.chest.y + c.high) / s) * (1 - ramp(2, 8, (c.hip.y - c.chest.y) / s + sy * 9)) * (1 - c.ball);
  // đổi dần trong chừng 1/6 giây (dấu: mặt hay lưng): quay nhanh thì yaw nhảy cả chục độ một khung, chân xa theo đó mà giật
  const aim = ramp(0.6, 0.86, Math.abs(sy)) * up * Math.sign(sy), was = turned.get(c), dt = was ? c.time - was.t : -1;
  const v = was && dt >= 0 && dt < 0.25 ? was.v + Math.max(-6 * dt, Math.min(6 * dt, aim - was.v)) : aim;
  turned.set(c, { v, t: c.time });
  const face = Math.abs(v), dx = (c.chest.x - c.hip.x) * 0.75 * face, front = v > 0;
  Object.assign(HIP, c.hip); HIP.x += dx;
  for (let i = 0; i < TAIL; i++) { TX[i] = c.tail.x[i]! + dx; TY[i] = c.tail.y[i]!; }
  c.paws.forEach((o, i) => { const p = Object.assign((P[i] ??= { ...o }), o); if (!p.front) { p.jx += dx; p.kx += dx; p.px += dx; } });
  if (face < 0.01) return 0;
  // cặp gần người xem: chân trước khi quay mặt ra, chân sau khi quay lưng
  const a = P[front ? 0 : 3]!, b = P[front ? 1 : 2]!, level = (a.py + b.py) / 2, mx = (a.px + b.px) / 2;
  // chân đang vỗ, đang bám, đang liếm thì trả dần về đúng chỗ của nó (trả ngay trong một khung là giật), kịp lúc chạm
  const own = (p: Beast["paws"][number], i: number) => 1 - Math.max(p.strike < 0 ? 0 : ramp(0, SLAP.hit, p.strike) * (1 - ramp(0.85, 1, p.strike)), p.grip, i === c.lickPaw ? Math.min(1, c.lick + c.wipe) : 0);
  const both = own(a, front ? 0 : 3) * own(b, front ? 1 : 2);
  P.forEach((p, i) => {
    if (p === a || p === b) { // bàn chân chỉ lên xuống ít, nằm ngay dưới vai: chân không thòng thành cột, không chìa sang bên
      const dy = (level - p.py) * 0.5 * face * both, dx = (p.jx - p.px) * 0.35 * face * own(p, i); p.py += dy; p.ky += dy * 0.5; p.px += dx; p.kx += dx * 0.5;
    } else { // cặp xa: thu vào giữa, lên trên, khuất hẳn trong bóng thân
      const k = face * own(p, i), x = mx + (p.px - mx) * 0.25, y = Math.min(p.py, c.chest.y + 9 * s);
      p.px = lerp(p.px, x, k); p.py = lerp(p.py, y, k); p.kx = lerp(p.kx, x, k); p.ky = lerp(p.ky, (c.chest.y + y) / 2, k); p.jx = lerp(p.jx, mx + (p.jx - mx) * 0.3, k); p.jy = lerp(p.jy, c.chest.y, k * 0.6);
    }
  });
  return face;
}

function build(c: Beast, s: number, fine: boolean, face: number): Path2D {
  const r = c.head.r, fx = Math.cos(c.yaw), fy = Math.sin(c.yaw) * 0.42;
  blob.begin((c.hip.x + c.head.x) / 2, (c.hip.y + c.head.y) / 2 - 2 * s, (fine ? 0.94 : 1.02) * s); // thú to thì lưới mịn hơn, đường viền không lộ đoạn gãy
  blob.add(HIP.x, HIP.y, HIP.r, c.chest.x, c.chest.y, c.chest.r, 1);
  // bụng đầy: đáy thân trũng nhẹ giữa hai cặp chân, chân lộ ngắn
  blob.add(HIP.x, HIP.y + 2 * s, HIP.r * 0.82, c.chest.x, c.chest.y + 2 * s, c.chest.r * 0.82, 2 * s);
  // sống lưng thẳng một mạch từ gáy tới gốc đuôi, mông không gồ lên
  blob.add(TX[0]!, TY[0]!, 3.7 * s, c.chest.x, c.chest.y, c.chest.r * 0.98, 2 * s);
  // cổ liền, đầy, chảy vào ngực
  blob.add(c.chest.x, c.chest.y, c.chest.r * 0.92, c.head.x, c.head.y, r * 0.64, 6 * s);
  // ngồi: lưng chảy một mạch từ gáy xuống hông, thành hình quả lê mà vẫn còn cổ
  const tall = ramp(3, 9, (c.hip.y - c.chest.y) / s) * (1 - c.ball); if (tall > 0.01) blob.add(HIP.x, HIP.y, HIP.r * 0.9 * tall, lerp(c.chest.x, c.head.x, 0.35) - Math.cos(c.yaw) * 2 * s, lerp(c.chest.y, c.head.y, 0.35), r * 0.6 * tall, 5 * s);
  const fat = 1 + 0.14 * face; // nhìn trước, sau: hai chân mập hơn, sát mép thân
  for (const p of P) { // đùi thuôn xuống cổ chân, bàn chân tròn gọn nhô ra trước
    blob.add(p.jx, p.jy, (p.front ? 5.2 : 6.6) * s, p.kx, p.ky, 3.4 * fat * s, 2 * s);
    blob.add(p.kx, p.ky, 3.4 * fat * s, p.px, p.py - 3.5 * s, 3.2 * fat * s, 0.8 * s);
    blob.add(p.px, p.py - 3.5 * s, 3.5 * fat * s, p.px + fx * 1.8 * s, p.py + (fy * 1.8 - 3.4) * s, 3.6 * fat * s, 0.7 * s);
  }
  for (let i = 0; i < 2; i++) blob.add(TX[i]!, TY[i]!, (3.7 - i * 0.4) * s, TX[i + 1]!, TY[i + 1]!, (3.3 - i * 0.4) * s, (i ? 2 : 5) * s);
  // đầu: sọ tròn cao, má đầy nhẹ, mõm ngắn hơi nhô
  c.onHead(0, 1.57, 0.29, A); c.onHead(0, -1.57, 0.08, B); blob.add(A.x, A.y, r * 0.8, B.x, B.y, r * 0.86, 4 * s);
  c.onHead(-1.57, -0.42, 0.4, A); c.onHead(1.57, -0.42, 0.4, B); blob.add(A.x, A.y, r * 0.68, B.x, B.y, r * 0.68, 2 * s);
  c.onHead(rollFace(c), -0.42, 0.46, A); blob.dot(A.x, A.y, r * 0.5, 3 * s);
  for (const e of EARS) blob.add(e.ax, e.ay, r * EAR, e.bx, e.by, r * 0.06, 4 * s); // cả tai nằm trong bóng chung nên chỗ nối chảy mềm vào sọ; ngọn sắc do earTips vẽ
  // khe hẹp giữa hai chân lấp tròn: không còn khe chữ nhật, lỗ khoét dưới bụng; khe rộng giữa hai làn chân giữ nguyên. Phải chạy trước close (close để lại khoảng cách giả ở ngoài hình)
  blob.seal(2.3 * s, (HIP.y + c.chest.y) / 2);
  // nhìn ngang: rãnh mỏng dưới bụng lấp đầy, không thành móc câu; khe đứng giữa các chân giữ nguyên
  blob.close(1, (HIP.y + c.chest.y) / 2, ramp(0.35, 0.8, Math.abs(fx)));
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

/** mặt cầu mà nét mặt nằm trên (so với cỡ đầu); độ cao của hai mắt */
const FACE = 0.86, EYE = 0.12, EYE_A = 0.45;
/** phép đặt hình lên mặt: hai trục và gốc */
const M = { a: 1, b: 0, c: 0, d: 1, x: 0, y: 0 };
/** đặt bút lên mặt cầu của đầu: quay ngang thì hình vẽ sau đó dẹt dần, cúi ngẩng thì vẫn giữ chiều cao nên mắt luôn tròn; trả về độ hướng về người xem */
function onFace(g: C2, c: Beast, a: number, e: number): number { const z = placeOnFace(c, a, e); g.transform(M.a, M.b, M.c, M.d, M.x, M.y); return z; }
function placeOnFace(c: Beast, a: number, e: number): number {
  a += rollFace(c);
  const r = c.head.r * FACE * 2 * 0.2955;
  // trục đứng của mặt trên màn hình, để bớt xô lệch do phối cảnh: mắt không xếch lên thành cau có
  c.onHead(0, 0.3, FACE, A); c.onHead(0, -0.3, FACE, B); const tx = A.x - B.x, ty = B.y - A.y, tl = Math.hypot(tx, ty) || 1, n = tx / tl, k = ty / tl, soft = 1 - 0.75 * ramp(0.25, 0.6, tl / r);
  c.onHead(a + 0.3, e, FACE, A); c.onHead(a - 0.3, e, FACE, B); let x = (A.x - B.x) / r / Math.cos(e), y = (A.y - B.y) / r / Math.cos(e), p = x * k + y * n, q = (y * k - x * n) * soft; const ux = p * k - q * n, uy = p * n + q * k;
  c.onHead(a, e + 0.3, FACE, A); c.onHead(a, e - 0.3, FACE, B); x = (A.x - B.x) / r; y = (A.y - B.y) / r; p = (x * k + y * n) * soft; q = y * k - x * n;
  c.onHead(a, e, FACE, D); if (q < 0) q = -Math.max(-q, ramp(0.1, 0.45, D.z)); M.a = ux; M.b = uy; M.c = q * n - p * k; M.d = -(p * n + q * k); M.x = D.x; M.y = D.y; return D.z;
}

/** vòng mắt; up, down: mí trên và mí dưới (1 = tròn đủ, -1 = đã gặp mí kia) */
function ringEye(g: C2, r: number, up: number, down: number): void {
  const k = 0.5523 * r;
  g.moveTo(-r, 0); g.bezierCurveTo(-r, -k * up, -k, -r * up, 0, -r * up); g.bezierCurveTo(k, -r * up, r, -k * up, r, 0);
  g.bezierCurveTo(r, k * down, k, r * down, 0, r * down); g.bezierCurveTo(-k, r * down, -r, k * down, -r, 0); g.closePath();
}
function eye(g: C2, c: Beast, side: number, s: number, color: Rgb): void {
  c.onHead(side * EYE_A + rollFace(c), EYE, FACE, D);
  const r = (3.9 + 0.5 * c.pupil) * s, dizzy = c.dizzy > 0.5;
  const z = D.z; placeOnFace(c, side * EYE_A, EYE);
  // vòng xa dẹt dần theo mặt cầu nhưng nằm trọn trong mép mặt; sắp thành vệt mảnh thì tắt nhanh, còn hiện là còn ra một vòng
  const least = Math.max(0.21, 0.7 / r), thin = Math.hypot(M.a, M.c), seen = ramp(0.15, 0.22, z - 0.2 * c.ball) * ramp(least, least + 0.04, thin); if (seen < 0.35) return;
  const wide = Math.max(thin, 0.32), flat = Math.min(1, wide), room = c.head.r * 0.9 - (r + 0.8 * s) * wide, dx = M.x - c.head.x; if (Math.abs(dx) > room) M.x = c.head.x + Math.sign(dx) * room;
  g.save(); g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = css(color); g.beginPath();
  g.save(); g.transform(M.a * wide / thin, M.b, M.c * wide / thin, M.d, M.x, M.y);
  // cỡ nhỏ: xoáy ít vòng hơn, khe giữa hai vòng còn thấy được
  const turns = s < 0.8 ? 15 : 24;
  if (dizzy) for (let i = 0; i <= turns; i++) { const a = i * 0.55 * side + c.time * 7 * side, q = (0.2 + (i * 3.96) / turns) * s; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
  else {
    // khép: cả vòng ép dẹt thành bầu dục, còn một phần tư chiều cao thì đổi thẳng sang cung: nhắm thì cung võng, vui thì cung vồng. Không lúc nào cụt ngang thành nửa vầng trăng mà trông cau có
    const h = c.happy, open = Math.min(clamp01((c.blink - 0.2) / 0.8), clamp01(1 - h / 0.55)), q = lerp(0.26, 1, open), joy = h > 0.55, a = joy ? ramp(0.4, 0.95, h) : 1 - ramp(0.02, 0.4, c.blink);
    if (open > 0) ringEye(g, r, q, lerp(0.34, 1, open)); else if (joy) ringEye(g, r, lerp(0.4, 0.8, a), lerp(-0.3, -0.7, a)); else ringEye(g, r, lerp(-0.25, -0.68, a), lerp(0.4, 0.8, a));
  }
  // nét vẽ ngoài phép chiếu: vòng dẹt đi khi quay đầu mà bề dày vẫn đều; cỡ nhỏ vẫn đủ một điểm ảnh, không mờ đi
  g.restore(); g.lineWidth = Math.max(dizzy ? 1.2 * s : 1.65 * s, 1.15) * (0.72 + 0.28 * flat) * seen; g.stroke(); g.restore();
}

function mouth(g: C2, c: Beast, s: number): void {
  const m = c.mouth; if (m < 0.12) return;
  c.onHead(0, -0.45, FACE, D); const seen = ramp(-0.1, 0.15, D.z); if (seen < 0.02) return;
  g.save(); g.globalAlpha *= seen; onFace(g, c, 0, -0.45); const w = (1.5 + 1.7 * m) * s, h = 5.2 * m * s;
  g.fillStyle = css(SYMBI_TONGUE); g.beginPath(); g.moveTo(-w, 0); g.quadraticCurveTo(0, -w * 0.35, w, 0); g.bezierCurveTo(w * 1.1, h * 0.7, w * 0.5, h, 0, h); g.bezierCurveTo(-w * 0.5, h, -w * 1.1, h * 0.7, -w, 0); g.fill(); g.restore();
}

function heart(x: number, y: number, r: number): Path2D { const p = new Path2D(); p.moveTo(x, y + r); p.bezierCurveTo(x - r * 1.7, y - r * 0.2, x - r * 0.8, y - r * 1.3, x, y - r * 0.4); p.bezierCurveTo(x + r * 0.8, y - r * 1.3, x + r * 1.7, y - r * 0.2, x, y + r); return p; }

/** nét gấp mảnh: khuỷu chân trước, đùi; mờ dần khi quay thẳng mặt hoặc quay lưng */
function creases(g: C2, c: Beast, s: number): void {
  const q = Math.cos(c.yaw), side = ramp(0.12, 0.6, Math.abs(q));
  g.lineCap = "round"; g.lineWidth = 0.55 * s;
  for (const p of P) {
    // chỉ khi chân đang chống gần thẳng đứng; mờ dần chứ không bật tắt
    const a = 0.45 * side * ramp(0, 3, p.z) * ramp(8.5, 11, (p.py - p.jy) / s) * (1 - ramp(4, 9, Math.abs(p.px - p.jx) / s)) * ramp(7, 11, (p.py - c.head.y) / s); if (a < 0.03) continue;
    g.strokeStyle = css(FOLD, a); g.beginPath();
    if (p.front) { g.moveTo(p.jx - q * 4.2 * s, p.jy + 2 * s); g.quadraticCurveTo(p.kx - q * 4.4 * s, p.ky, p.px - q * 2.6 * s, p.py - 5 * s); }
    else { g.moveTo(p.kx + q * 4.8 * s, p.ky - 4 * s); g.quadraticCurveTo(p.kx + q * 5.8 * s, p.ky, p.kx + q * 2.8 * s, p.ky + 3 * s); }
    g.stroke();
  }
  // nhìn chếch từ sau: một nét hông cong, mờ, cho khối mông nổi lên
  const haunch = ramp(0.45, 0.8, -Math.sin(c.yaw)) * ramp(0.12, 0.35, Math.abs(q)) * (1 - c.ball);
  if (haunch > 0.03) { const w = q >= 0 ? 1 : -1; g.strokeStyle = css(FOLD, 0.36 * haunch); g.beginPath(); g.arc(HIP.x - w * 1.5 * s, HIP.y + 1.5 * s, HIP.r * 0.7, Math.PI / 2 + w * 0.5, Math.PI / 2 + w * 2, w < 0); g.stroke(); }
  // nhìn thẳng từ sau lưng: một nét sống lưng mờ, khỏi thành cột đen trơn
  const spine = ramp(0.85, 0.97, -Math.sin(c.yaw)) * (1 - c.ball);
  if (spine > 0.03) { g.strokeStyle = css(FOLD, 0.34 * spine); g.beginPath(); g.moveTo(c.chest.x, c.chest.y - 7 * s); g.quadraticCurveTo((c.chest.x + HIP.x) / 2 + 1.2 * s, (c.chest.y + HIP.y) / 2, HIP.x, HIP.y + 3 * s); g.stroke(); }
  // nằm: nét chân trước gập dưới ngực
  const f = c.frame!, loaf = f.act === "rest" ? ramp(0.8, 1.4, f.at) : 0;
  if (loaf > 0.03) { const x = c.chest.x + q * 3 * s, y = c.ground - 3.2 * s; g.strokeStyle = css(FOLD, 0.5 * loaf); g.beginPath(); g.moveTo(x - q * 9 * s, y - 4 * s); g.quadraticCurveTo(x - q * 9 * s, y, x, y); g.stroke(); }
}

/** chân đang giơ trước mặt: che mắt, có nét viền xám (chỉ ở phần nằm trong bóng người) để đọc được hình */
function overFace(g: C2, c: Beast, p: Beast["paws"][number], s: number, a: number, arm: boolean, body: Path2D): void {
  const y = p.py - 3.5 * s, q = new Path2D();
  g.save(); g.clip(body); g.globalAlpha *= Math.min(1, a * 3);
  const mx = (p.jx + 2 * p.kx + p.px) / 4, my = (p.jy + 2 * p.ky + y) / 4, low = ramp(-2, 8, (y - c.head.y) / s);
  // chân vỗ thấp thì chỉ vẽ nửa dưới, không cấn vào mắt
  if (arm) { q.moveTo(lerp(p.jx, mx, low), lerp(p.jy, my, low)); q.quadraticCurveTo(p.kx, p.ky, p.px, y); } else { q.moveTo(mx, my); q.quadraticCurveTo((p.kx + p.px) / 2, (p.ky + y) / 2, p.px, y); }
  if (arm) { const rim = g.createLinearGradient(p.jx, p.jy, p.px, y); rim.addColorStop(0.25, css(FOLD, 0)); rim.addColorStop(0.6, css(FOLD, 0.75 * a * a)); g.strokeStyle = rim; } else g.strokeStyle = css(FOLD, 0.65 * a * a);
  g.lineWidth = 9 * s; g.stroke(q); g.strokeStyle = css(BLACK); g.lineWidth = 7.9 * s; g.stroke(q);
  if (arm) { // hai khe ngón
    const ux = p.px - p.kx, uy = y - p.ky, l = Math.hypot(ux, uy) || 1, dx = ux / l, dy = uy / l; g.strokeStyle = css(FOLD, 0.6 * a * a); g.lineWidth = 0.6 * s; g.beginPath();
    for (const o of [-1.25, 1.25]) { g.moveTo(p.px + (dx * 1.4 - dy * o) * s, y + (dy * 1.4 + dx * o) * s); g.lineTo(p.px + (dx * 3 - dy * o) * s, y + (dy * 3 + dx * o) * s); } g.stroke();
  } else { g.beginPath(); g.moveTo(mx, my); g.lineTo(lerp(mx, p.jx, 0.45), lerp(my, p.jy, 0.45)); g.stroke(); }
  g.restore();
}

/** tia chớp ở sườn, gần mông: hiện ở sườn đang quay về người xem, xoay nhẹ theo thân. Nhìn thẳng mặt, lưng, cuộn tròn hay đầu sắp che tới thì tắt; bật tắt có đà, không nhấp nháy, không lưng chừng thành vệt đục */
const lit = new WeakMap<Beast, { v: number; w: number; on: boolean; t: number }>();
function mark(g: C2, c: Beast, s: number, body: Path2D, color: Rgb, glow: Rgb): void {
  const q = Math.cos(c.yaw), was = lit.get(c), dt = was ? c.time - was.t : -1, live = was && dt >= 0 && dt < 0.25 ? was : null;
  // đổi sườn chỉ khi dấu đã tắt hẳn, khỏi nhảy chỗ
  const side = q >= 0 ? 1 : -1, w = live && live.v > 0.02 ? live.w : side, dx = c.chest.x - HIP.x, dy = c.chest.y - HIP.y;
  const x = HIP.x + dx * 0.12 - w * (1.5 + 2.2 * ramp(3, 9, -dy / s)) * s, y = HIP.y + dy * 0.12 + s; // ngồi thì lùi thêm, khỏi đè nét đùi
  const open = (w === side ? 1 : 0) * ramp(0.6, 0.72, Math.abs(q)) * (1 - c.ball) * ramp(2, 5, (Math.hypot(x - c.head.x, y - c.head.y) - c.head.r) / s), on = open > (live?.on ? 0.35 : 0.65);
  const seen = live ? live.v + Math.max(-8 * dt, Math.min(8 * dt, Number(on) - live.v)) : Number(on);
  lit.set(c, { v: seen, w, on, t: c.time }); if (seen < 0.02) return;
  g.save(); g.clip(body);
  bolt(g, x, y, Math.max(s, 0.7) * 1.2, Math.max(-0.2, Math.min(0.2, Math.atan2(dy, Math.abs(dx)) * 0.35)) * w, seen, zap(c.paws), css(color), css(glow));
  g.restore();
}

/** đuôi: thêm điểm giữa các đốt (Catmull-Rom) cho đường cong mượt */
const tx = new Float32Array(TAIL * 2 - 1), ty = new Float32Array(TAIL * 2 - 1);
function tailPath(ra: number, rb: number): Path2D {
  const x = TX, y = TY, z = TAIL - 1;
  for (let i = 0; i < TAIL; i++) {
    tx[i * 2] = x[i]!; ty[i * 2] = y[i]!; if (i === z) break;
    const a = i ? i - 1 : 0, b = Math.min(z, i + 2);
    tx[i * 2 + 1] = (9 * (x[i]! + x[i + 1]!) - x[a]! - x[b]!) / 16; ty[i * 2 + 1] = (9 * (y[i]! + y[i + 1]!) - y[a]! - y[b]!) / 16;
  }
  return taper(tx, ty, ra, rb);
}

export function drawCat(g: C2, c: Beast, o: DrawOptions): void {
  const f = c.frame;
  if (!f || f.life <= 0.01) return;
  const s = c.head.r / CAT_BODY.head, { light, deep } = SYMBI_ENERGY[o.energy], accent = css(deep);
  g.save(); g.lineCap = "round"; g.lineJoin = "round";
  const face = stage(c, s), mid = (HIP.x + c.chest.x) / 2;
  castShadow(g, mid, c.ground + 1.5 * s, Math.abs(c.hip.x - c.head.x) * 0.5 + 9 * s, s, c.high, 0.3);
  for (const r of c.rings) if (r.on) { ripple(g, r.x, r.y + 1 * s, r.age / 0.36, s, SYMBI_INK, STICKER); pats(g, r.x, r.y - 2 * s, r.dir ?? 0, r.age / 0.36, s, SYMBI_INK, STICKER); }
  for (const m of c.motes) if (m.on && m.kind === "dust") { const u = m.age / m.life; g.fillStyle = css(FOLD, 0.45 * (1 - u)); g.beginPath(); g.arc(m.x, m.y, m.size * (0.45 + 0.6 * u), 0, TAU); g.fill(); }

  placeEars(c);
  const fine = s * (o.dpr ?? 1) > 2, parts = [build(c, s, fine, face), fine ? tailPath(3.1 * s, 1.5 * s) : taper(TX, TY, 3.1 * s, 1.5 * s), earTips(c.head.r)];
  // viền ngà đều, rộng chừng 3,5% chiều cao; ngoài cùng một quầng tối rất nhạt để còn thấy trên nền trắng
  g.strokeStyle = css(SYMBI_INK, 0.032); for (const w of [6.4, 5.7]) { g.lineWidth = w * s; for (const p of parts) g.stroke(p); }
  g.strokeStyle = css(STICKER); g.lineWidth = 4.5 * s; for (const p of parts) g.stroke(p);
  g.fillStyle = css(BLACK); for (const p of parts) g.fill(p);
  creases(g, c, s);
  mark(g, c, s, parts[0]!, o.energy === "white" ? light : deep, light);
  // đuôi vắt trước thân (nhìn từ sau lưng): một nét mảnh cho thấy nó nằm trên
  if (c.tailNear && c.ball < 0.5) { const a = 0.45 * ramp(0.35, 0.8, -Math.sin(c.yaw)) * (1 - ramp(5, 11, Math.abs(c.tail.x[4]! - c.tail.x[0]!) / s)); if (a > 0.02) { const x = TX, y = TY, k = 2.3 * s * (c.look.x < 0 ? 1 : -1); g.beginPath(); g.moveTo(x[1]! + k, y[1]!); g.quadraticCurveTo(x[2]! + k, y[2]!, x[4]! + k, y[4]!); g.strokeStyle = css(FOLD, a); g.lineWidth = 0.62 * s; g.stroke(); } }

  const faced = Math.sin(c.headYaw) > -0.2;
  // chân vỗ đi ngang mặt: vẽ trước mắt, vòng mắt luôn trọn vẹn chứ không bị cắt cụt
  if (faced) for (const p of c.paws) if (p.front && p.strike > 0.02 && p.strike < 0.54 && p.z > -3) { const end = lerp(0.32, 0.42, ramp(-10, -2, (c.head.y - p.py) / s)); overFace(g, c, p, s, ramp(0.02, 0.08, p.strike) * (1 - ramp(end - 0.14, end, p.strike)), true, parts[0]!); } // với lên cao thì chân còn hiện lâu hơn
  { const iris = o.energy === "white" ? light : deep; eye(g, c, -1, s, iris); eye(g, c, 1, s, iris); mouth(g, c, s); }
  // chờ máy: tám chấm xoay trên trán
  if (c.wait > 0.03) { g.save(); const z = onFace(g, c, 0, 0.92); g.globalAlpha *= c.wait * ramp(0.05, 0.3, z); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, k = ((((a - c.time * 5.2) / TAU) % 1) + 1) % 1; g.fillStyle = css(light, 0.16 + 0.84 * k); g.beginPath(); g.ellipse(Math.cos(a) * 3.7 * s, Math.sin(a) * 3.7 * s, 1.4 * s, 0.8 * s, a, 0, TAU); g.fill(); } g.restore(); }

  if (faced) {
    const busy = Math.max(c.lick, c.wipe); if (busy > 0.1) overFace(g, c, c.paws[c.lickPaw]!, s, ramp(0.1, 0.5, busy), c.wipe > c.lick, parts[0]!);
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
      g.strokeStyle = css(STICKER); g.lineWidth = 2.6 * s * Math.min(1, a * 1.5); g.stroke(p); g.fillStyle = css(deep); g.fill(p); }
    else { const z = m.size * (0.5 + 0.6 * u), p = new Path2D(), k = z * 0.18; p.moveTo(m.x - z * 0.8, m.y - z + k); p.lineTo(m.x + z, m.y - z - k); p.lineTo(m.x - z, m.y + z + k); p.lineTo(m.x + z * 0.8, m.y + z - k); g.strokeStyle = css(STICKER, a * 0.95); g.lineWidth = 3.8 * s; g.stroke(p); g.strokeStyle = css(SYMBI_INK, a * 0.85); g.lineWidth = 1.5 * s; g.stroke(p); }
  }
  if (c.dizzy > 0.1) for (let i = 0; i < 5; i++) { const a = c.time * 3.6 + (i * TAU) / 5, x = c.head.x + Math.cos(a) * 17 * s, y = c.head.y - 34 * s + Math.sin(a) * 4 * s, r = (i % 2 ? 2.2 : 3.2 + 0.4 * Math.sin(a)) * s * c.dizzy, p = new Path2D(); for (let k = 0; k < 10; k++) { const q = (k * TAU) / 10 - TAU / 4 + Math.sin(a) * 0.3, R = k % 2 ? r * 0.48 : r; p.lineTo(x + Math.cos(q) * R, y + Math.sin(q) * R); } p.closePath(); g.strokeStyle = css(STICKER); g.lineWidth = 2.4 * s; g.stroke(p); g.fillStyle = accent; g.fill(p); }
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
