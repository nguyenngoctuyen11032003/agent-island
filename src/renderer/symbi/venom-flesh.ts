// Phần "da thịt sống" của Umbra, lấy theo tua ở đảo thu nhỏ (core/venom-sim.ts, renderer/venom/draw.ts, phỏng theo
// venom-button, MIT, xem ghi công ở venom-sim.ts): sóng chạy dọc tua, cú co giật bằng lò xo 4,4 Hz, bóng hai lớp,
// màng nhớt giữa hai tua, tơ tách khi tua căng. Chùm sợi nhỏ thì dùng thẳng bộ mô phỏng của đảo (VenomPet.goo).
// Chỉ là lớp nét vẽ: không đụng mô phỏng, nên điểm chạm, tầm vươn và nhịp tiếng giữ nguyên. Mọi thứ tính từ c.time nên không cần trạng thái.
import { VENOM_GLOSS, VENOM_RIM, type Rgb } from "../../core/symbi/types";
import { NODES, type Arm, type VenomPet } from "../../core/symbi/venom-pet";
import { css, type C2 } from "./kit";

const N1 = NODES - 1, TAU = Math.PI * 2;
/** hướng tới nguồn sáng trên màn hình */
const LX = -0.55, LY = -0.835;
/** lò xo của đảo: 4,4 Hz; giảm chấn thấp hơn một chút để thấy được cú giật ở cỡ nhỏ */
const OM = TAU * 4.4, Z = 0.32, OMD = OM * Math.sqrt(1 - Z * Z);
/** lúc ngọn tua chạm điểm bấm (khớp HIT_AT ở venom-pet.ts) và độ dài cú quật (giây) */
const HIT_AT = 0.16, STRIKE_SEC = 0.42;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const hash = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
/** đáp ứng xung của lò xo sau t giây */
const spring = (t: number) => Math.exp(-Z * OM * t) * Math.sin(OMD * t);

/** đường xương đã co giật của từng tua, tính một lần mỗi khung; mọi nét vẽ dùng đường này */
export const QX = Array.from({ length: 10 }, () => new Float32Array(NODES));
export const QY = Array.from({ length: 10 }, () => new Float32Array(NODES));

/** cú co giật tự phát: mỗi tua một nhịp riêng, khoảng 1,1–2,5 giây xét một lần, bảy phần mười số lần thì giật. -1..1 */
export function jerk(time: number, seed: number): number {
  const every = 1.1 + 1.4 * hash(seed, 1), t = time + 7 * hash(seed, 2), n = Math.floor(t / every);
  if (hash(seed, n) > 0.7) return 0;
  return (hash(seed + 3, n) < 0.5 ? -1 : 1) * spring(t - n * every);
}

/** mức tua đang bận (quật, quấn, vươn): bận thì ngọn phải đúng chỗ */
const busy = (a: Arm) => (a.strike >= 0 && a.late <= 0 ? 1 : Math.max(a.hold, a.reach));

/** Sóng ngang và cú co rút trên đường xương. Gốc luôn đứng yên; chân giữ nguyên bàn; tua đang quật hay quấn giữ nguyên ngọn. */
export function flex(c: VenomPet, i: number, s: number): void {
  const a = c.arms[i]!, x = QX[i]!, y = QY[i]!, { px, py } = a, t = c.time;
  const still = c.frame!.calm, work = busy(a), alive = still ? 0 : (1 - 0.75 * c.melt) * (1 - 0.7 * c.stretch) * (1 - smooth(0, 0.3, c.twist));
  const twitch = jerk(t, i * 13 + 1) * alive * (1 - work), slack = 0.55 + 0.45 * Math.sin(t * 0.83 + a.phase * 2.3), loose = a.up ? 1 - work : 0;
  // cú quật: phóng ra thì lượn chữ S, chạm xong thì rung theo lò xo
  let whip = 0;
  if (!still && a.strike >= 0 && a.late <= 0) whip = a.strike < HIT_AT ? Math.sin((Math.PI * a.strike) / HIT_AT) : -1.3 * spring((a.strike - HIT_AT) * STRIKE_SEC);
  const rx = px[0]!, ry = py[0]!;
  x[0] = rx; y[0] = ry;
  for (let k = 1; k < NODES; k++) {
    const u = k / N1, p = k - 1, q = Math.min(N1, k + 1), dx = px[q]! - px[p]!, dy = py[q]! - py[p]!, l = Math.hypot(dx, dy) || 1;
    const arch = Math.sin(Math.PI * u), env = arch * (1 - loose) + smooth(0, 0.35, u) * (0.35 + 0.65 * arch) * loose;
    // sóng nhanh của đảo chồng lên một đợt chảy chậm và rộng: tua mềm như chất lỏng đặc
    const wave = (Math.sin(u * 8.5 - t * 7.5 + a.phase * 3) * (a.up ? 2.9 : 1.4) * slack + Math.sin(u * 4.2 - t * 2.6 + a.phase) * (a.up ? 2.6 : 0.9)) * alive * (1 - 0.6 * work);
    const d = env * (wave + twitch * (a.up ? 8 : 3.5) * Math.sin(u * Math.PI * 1.7)) * s + arch * whip * 8 * s * Math.sin(u * TAU) * a.way;
    const pull = 1 - 0.17 * Math.abs(twitch) * loose * u;
    x[k] = rx + (px[k]! - rx) * pull - (dy / l) * d;
    y[k] = ry + (py[k]! - ry) * pull + (dx / l) * d;
  }
}

/** hạt nhớt: thịt phồng từng đốt khi tua căng, và một nhịp nuốt chạy từ gốc ra ngọn */
export function swell(a: Arm, u: number, time: number, calm: boolean): number {
  if (calm) return 1;
  const gulp = 0.21 * Math.sin(u * 13 - time * 4.2 + a.phase * 2) * 4 * u * (1 - u);
  return 1 + gulp + busy(a) * 0.32 * Math.sin(u * TAU * 3.5 + a.phase) * Math.sin(Math.PI * u);
}

const sx = new Float32Array(NODES), sy = new Float32Array(NODES);
/** bóng như tua ở đảo: quầng rộng mờ rồi vệt hẹp sáng trên cùng một đường, lệch về phía đèn */
export function sheen(g: C2, x: Float32Array, y: Float32Array, W: Float32Array, k: number, full: boolean): void {
  const mid = W[NODES >> 1]!;
  if (mid < 0.9 || k <= 0.02) return;
  const last = NODES - 5;
  for (let i = 2; i <= last; i++) {
    const dx = x[i + 1]! - x[i - 1]!, dy = y[i + 1]! - y[i - 1]!, l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, o = clamp((nx * LX + ny * LY) * 3, -1, 1) * W[i]! * 0.45;
    sx[i] = x[i]! + nx * o; sy[i] = y[i]! + ny * o;
  }
  g.beginPath(); g.moveTo(sx[2]!, sy[2]!);
  for (let i = 3; i < last; i++) g.quadraticCurveTo(sx[i]!, sy[i]!, (sx[i]! + sx[i + 1]!) / 2, (sy[i]! + sy[i + 1]!) / 2);
  g.lineTo(sx[last]!, sy[last]!);
  const width = mid * 0.75;
  g.strokeStyle = css(VENOM_GLOSS);
  if (full) { g.globalAlpha = 0.22 * k; g.lineWidth = width; g.stroke(); }
  g.globalAlpha = 0.75 * k; g.lineWidth = Math.max(0.6, width * 0.3); g.stroke();
  g.globalAlpha = 1;
}

/** màng nhớt giữa hai tua gáy kề nhau: loe ở hai đầu bám, mảnh ở giữa, võng về phía gốc, dày mỏng theo nhịp */
export function webs(g: C2, c: VenomPet, W: readonly Float32Array[], s: number, ink: Rgb, rim = true): void {
  const p = new Path2D(), k = (1 - smooth(0.1, 0.5, c.stretch)) * (1 - smooth(0, 0.3, c.twist));
  if (k < 0.05) return;
  for (let i = 0; i + 1 < c.arms.length; i++) {
    if (!c.arms[i + 1]!.up) break;
    for (const [n, size] of [[3, 1], [5, 0.8], [7, 0.55]] as const) {
      const ax = QX[i]![n]!, ay = QY[i]![n]!, bx = QX[i + 1]![n]!, by = QY[i + 1]![n]!, dist = Math.hypot(bx - ax, by - ay);
      const breathe = c.frame!.calm ? 0.7 : 0.5 + 0.5 * Math.sin(c.time * 1.7 + i * 2.1 + n), w = k * size * smooth(0.05, 0.45, breathe) * (1 - smooth(26, 38, dist / s));
      if (w < 0.05 || dist < 3) continue;
      let mx = (ax + bx) / 2, my = (ay + by) / 2;
      const qx = (QX[i]![0]! + QX[i + 1]![0]!) / 2 - mx, qy = (QY[i]![0]! + QY[i + 1]![0]!) / 2 - my, ql = Math.hypot(qx, qy) || 1, sag = Math.min(ql, dist * 0.3);
      mx += (qx / ql) * sag; my += (qy / ql) * sag;
      const nx = -(by - ay) / dist, ny = (bx - ax) / dist, ea = Math.min(3 * s, W[i]![n]!) * w, eb = Math.min(3 * s, W[i + 1]![n]!) * w, m = 0.75 * s * w;
      p.moveTo(ax + nx * ea, ay + ny * ea);
      p.quadraticCurveTo(mx + nx * m, my + ny * m, bx + nx * eb, by + ny * eb);
      p.lineTo(bx - nx * eb, by - ny * eb);
      p.quadraticCurveTo(mx - nx * m, my - ny * m, ax - nx * ea, ay - ny * ea);
      p.closePath();
    }
  }
  if (rim) { g.strokeStyle = css(VENOM_RIM, 0.45); g.lineWidth = Math.sqrt(s); g.stroke(p); }
  g.fillStyle = css(ink); g.fill(p);
}

/** tơ mảnh tách khỏi tua đang quật, quấn hay vươn rồi nhập lại ở hai đầu */
export function fibres(g: C2, c: VenomPet, i: number, s: number, ink: Rgb): void {
  const a = c.arms[i]!, x = QX[i]!, y = QY[i]!;
  const fray = 5.5 * s * (a.strike >= 0 && a.late <= 0 ? Math.sin(Math.PI * clamp(a.strike / 0.6, 0, 1)) : Math.max(a.hold, a.reach));
  if (fray < 0.8 || c.frame!.calm) return;
  const p = new Path2D();
  for (let side = -1; side <= 1; side += 2) {
    p.moveTo(x[0]!, y[0]!);
    for (let k = 1; k < NODES; k++) {
      const dx = x[k]! - x[k - 1]!, dy = y[k]! - y[k - 1]!, l = Math.hypot(dx, dy) || 1, off = side * fray * Math.sin((Math.PI * k) / N1) * (side > 0 ? 1 : 0.6);
      p.lineTo(x[k]! - (dy / l) * off, y[k]! + (dx / l) * off);
    }
  }
  g.strokeStyle = css(VENOM_RIM, 0.55); g.lineWidth = 1.5 * Math.sqrt(s); g.stroke(p); g.strokeStyle = css(ink); g.lineWidth = 0.75 * Math.sqrt(s); g.stroke(p);
}
