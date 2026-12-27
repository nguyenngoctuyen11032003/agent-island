// Đồ nghề vẽ chung của các thú cưng: màu, bóng đổ, dải thuôn, bóng liền khối.
import type { Blob } from "../../core/symbi/blob";
import { SYMBI_INK, type Rgb, type SymbiEnergy } from "../../core/symbi/types";

export type C2 = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;
export const css = (c: Rgb, a = 1) => `rgb(${c[0]} ${c[1]} ${c[2]} / ${a})`;
export interface DrawOptions { energy: SymbiEnergy; scale: number; bones?: boolean; /** lời trong bong bóng khi kêu */ say?: string;
  /** màu da Umbra: nền đảo của giao diện đang dùng */ skin?: Rgb;
  /** điểm ảnh thật trên một DIP */ dpr?: number;
  /** bộ tự hạ chất lượng: 2 = đủ, 1 = bớt lớp sáng và nửa số hạt, 0 = tối giản */ detail?: 0 | 1 | 2;
  /** hệ số độ phân giải của khối dựng (1 = đủ) */ res?: number }

/** bóng đổ mềm trên mặt đất */
export function shadow(g: C2, x: number, y: number, r: number, wide: number, a: number): void {
  g.save(); g.translate(x, y); g.scale(wide, 0.34);
  const sh = g.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  sh.addColorStop(0, css(SYMBI_INK, a)); sh.addColorStop(0.6, css(SYMBI_INK, a * 0.42)); sh.addColorStop(1, css(SYMBI_INK, 0));
  g.fillStyle = sh; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.restore();
}

/** bóng nhãn dán: vệt tiếp đất dưới thân và một vệt dài ngả sang phải (đèn ở phía trên bên trái); high: thân đang nhấc khỏi đất chừng nào */
export function castShadow(g: C2, x: number, y: number, half: number, s: number, high: number, a: number): void {
  const k = a / (1 + high * 0.05);
  for (let i = 0; i < 2; i++) {
    const r = i ? half * 0.9 + 13 * s : half + 5 * s, q = i ? k * 0.55 : k;
    g.save(); g.translate(x + (i ? half * 0.75 + 10 * s : 3 * s) + high * 0.5, y + (i ? 0.6 : 1) * s); g.scale(1, i ? 0.17 : 0.26);
    const m = g.createRadialGradient(0, 0, 0, 0, 0, r); m.addColorStop(0, css(SYMBI_INK, q)); m.addColorStop(0.55, css(SYMBI_INK, q * 0.55)); m.addColorStop(1, css(SYMBI_INK, 0));
    g.fillStyle = m; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.restore();
  }
}

/** tia chớp bên sườn (đơn vị thân, cao chừng 9) */
const BOLT: readonly (readonly [number, number])[] = [[0.8, -4.8], [-3.1, 0.9], [-0.6, 0.9], [-1.6, 5], [3.2, -1.1], [0.6, -1.1], [2.8, -4.8]];
/** nhịp lóe của tia chớp: theo cú vỗ đang diễn ra (0 = không) */
export const zap = (paws: readonly { strike: number }[]): number => Math.sin(Math.min(1, paws.reduce((m, p) => Math.max(m, p.strike), 0)) * Math.PI);
/** dấu riêng của mèo: một tia chớp nhỏ trên sườn. seen: sườn lộ ra bao nhiêu (0 = khuất), flash: lóe khi bị bấm.
 *  Người gọi cắt theo bóng thân trước, nên dấu không bao giờ lòi ra ngoài. Bỏ dấu này: bỏ chỗ gọi ở draw-cat.ts */
export function bolt(g: C2, x: number, y: number, s: number, angle: number, seen: number, flash: number, fill: string, glow: string): void {
  if (seen < 0.02) return;
  const k = 1 + 0.2 * flash;
  g.save(); g.translate(x, y); g.rotate(angle); g.scale(s * k * (0.55 + 0.45 * seen), s * k); g.globalAlpha *= Math.min(1, seen * 1.8); g.lineJoin = "round";
  g.beginPath(); for (const [px, py] of BOLT) g.lineTo(px, py); g.closePath();
  if (flash > 0.02) { g.save(); g.strokeStyle = glow; g.globalAlpha *= 0.2 * flash; for (const w of [3.6, 2]) { g.lineWidth = w; g.stroke(); } g.restore(); } // quầng lóe hai lớp mềm
  g.fillStyle = flash > 0.5 ? glow : fill; g.fill(); g.restore();
}

/** đường viền liền khối của blob */
export function outline(b: Blob): Path2D {
  const p = new Path2D();
  b.trace((x, y) => p.moveTo(x, y), (cx, cy, x, y) => p.quadraticCurveTo(cx, cy, x, y), () => p.closePath());
  return p;
}

const lx = new Float32Array(32), ly = new Float32Array(32), rx = new Float32Array(32), ry = new Float32Array(32);
/** dải thuôn quanh đường xương từ đốt `from` tới `to`; half(u): nửa bề rộng, side(u): lệch sang bên (dương = trên-trái) */
export function ribbon(px: Float32Array, py: Float32Array, from: number, to: number, half: (u: number) => number, side?: (u: number) => number): Path2D {
  const p = new Path2D(), n = to - from + 1, last = px.length - 1;
  for (let i = 0; i < n; i++) {
    const k = from + i, a = Math.max(0, k - 1), b = Math.min(last, k + 1), dx = px[b]! - px[a]!, dy = py[b]! - py[a]!, l = Math.hypot(dx, dy) || 1, u = k / last;
    const nx = -dy / l, ny = dx / l, h = half(u), o = side ? side(u) * (nx + ny > 0 ? -1 : 1) : 0, x = px[k]! + nx * o, y = py[k]! + ny * o;
    lx[i] = x + nx * h; ly[i] = y + ny * h; rx[i] = x - nx * h; ry[i] = y - ny * h;
  }
  p.moveTo(lx[0]!, ly[0]!);
  for (let i = 1; i < n - 1; i++) p.quadraticCurveTo(lx[i]!, ly[i]!, (lx[i]! + lx[i + 1]!) / 2, (ly[i]! + ly[i + 1]!) / 2);
  p.lineTo(lx[n - 1]!, ly[n - 1]!); p.lineTo(rx[n - 1]!, ry[n - 1]!);
  for (let i = n - 2; i > 0; i--) p.quadraticCurveTo(rx[i]!, ry[i]!, (rx[i]! + rx[i - 1]!) / 2, (ry[i]! + ry[i - 1]!) / 2);
  p.lineTo(rx[0]!, ry[0]!); p.closePath();
  return p;
}

/** dải thuôn đầu tròn (đuôi): như ribbon nhưng ngọn bo tròn, gốc phẳng để chìm vào thân */
export function taper(px: Float32Array, py: Float32Array, ra: number, rb: number): Path2D {
  const p = new Path2D(), n = px.length, z = n - 1;
  for (let i = 0; i < n; i++) {
    const a = i ? i - 1 : 0, b = i < z ? i + 1 : z, dx = px[b]! - px[a]!, dy = py[b]! - py[a]!, l = Math.hypot(dx, dy) || 1, h = ra + (rb - ra) * (i / z);
    lx[i] = px[i]! - (dy / l) * h; ly[i] = py[i]! + (dx / l) * h; rx[i] = px[i]! + (dy / l) * h; ry[i] = py[i]! - (dx / l) * h;
  }
  p.moveTo(lx[0]!, ly[0]!);
  for (let i = 1; i < z; i++) p.quadraticCurveTo(lx[i]!, ly[i]!, (lx[i]! + lx[i + 1]!) / 2, (ly[i]! + ly[i + 1]!) / 2);
  const q = Math.atan2(ly[z]! - py[z]!, lx[z]! - px[z]!); p.arc(px[z]!, py[z]!, rb, q, q - Math.PI, true);
  for (let i = z - 1; i > 0; i--) p.quadraticCurveTo(rx[i]!, ry[i]!, (rx[i]! + rx[i - 1]!) / 2, (ry[i]! + ry[i - 1]!) / 2);
  p.lineTo(rx[0]!, ry[0]!); p.closePath();
  return p;
}

/** vạch toé quanh điểm vừa chạm: nét đậm có viền sáng, rõ trên mọi nền */
export function ticks(g: C2, x: number, y: number, u: number, s: number, big: boolean, ink: Rgb, rim: Rgb): void {
  const n = big ? 10 : 6, r0 = (big ? 9 + 20 * u : 6 + 8 * u) * s, r1 = r0 + (big ? 11 : 6) * s * (1 - u) + 0.4, a = Math.min(1, (1 - u) * 2.2), p = new Path2D();
  for (let i = 0; i < n; i++) { const q = (i / n) * TAU - 0.5, c = Math.cos(q), d = Math.sin(q); p.moveTo(x + c * r0, y + d * r0); p.lineTo(x + c * r1, y + d * r1); }
  g.lineCap = "round"; g.strokeStyle = css(rim, a * 0.85); g.lineWidth = 3.6 * s; g.stroke(p); g.strokeStyle = css(ink, a); g.lineWidth = 1.7 * s; g.stroke(p);
}

/** gợn loang trên mặt đất ngay chỗ bàn chân vừa chạm; vẽ dưới con vật */
export function ripple(g: C2, x: number, y: number, u: number, s: number, ink: Rgb, rim: Rgb): void {
  const k = 1 - (1 - u) ** 2, r = (5 + 13 * k) * s, a = (1 - u) ** 1.5;
  g.beginPath(); g.ellipse(x, y, r, r * 0.42, 0, 0, TAU); g.fillStyle = css(ink, 0.13 * a); g.fill(); g.strokeStyle = css(rim, 0.7 * a); g.lineWidth = 2.6 * s; g.stroke(); g.strokeStyle = css(ink, 0.5 * a); g.lineWidth = 1 * s; g.stroke();
}

/** vỗ trúng: vài vạch ngắn bắn ra phía trước bàn chân, theo hướng vỗ */
export function pats(g: C2, x: number, y: number, dir: number, u: number, s: number, ink: Rgb, rim: Rgb): void {
  const k = 1 - (1 - u) ** 3, p = new Path2D();
  for (let i = -1; i <= 1; i++) { const q = dir + i * 0.62, r0 = (8.5 + 4.5 * k) * s, r1 = r0 + (5.2 - Math.abs(i) * 1.1) * s * (1 - u * u) + 0.3; p.moveTo(x + Math.cos(q) * r0, y + Math.sin(q) * r0 * 0.8); p.lineTo(x + Math.cos(q) * r1, y + Math.sin(q) * r1 * 0.8); }
  const a = Math.min(1, (1 - u) * 1.8); g.lineCap = "round"; g.strokeStyle = css(rim, a * 0.85); g.lineWidth = 3.4 * s; g.stroke(p); g.strokeStyle = css(ink, a); g.lineWidth = 1.6 * s; g.stroke(p);
}

/** hai vạch cong hai bên: đang rung nhẹ */
export function shakes(g: C2, x: number, y: number, r: number, s: number, t: number, a: number, ink: Rgb, rim: Rgb): void {
  const p = new Path2D(), w = Math.sin(t * 9) * 1.6 * s;
  for (const q of [-1, 1]) for (let i = 0; i < 2; i++) { const R = r + i * 5 * s + w * q, h = 0.3 - i * 0.07, o = q > 0 ? 0 : Math.PI; p.moveTo(x + Math.cos(o - h) * R, y + Math.sin(o - h) * R); p.arc(x, y, R, o - h, o + h); }
  g.lineCap = "round"; g.strokeStyle = css(rim, a * 0.8); g.lineWidth = 3.2 * s; g.stroke(p); g.strokeStyle = css(ink, a * 0.85); g.lineWidth = 1.4 * s; g.stroke(p);
}

/** bong bóng lời khi kêu */
export function speech(g: C2, x: number, y: number, s: number, text: string, k: number, ink: Rgb, paper: Rgb): void {
  if (k <= 0.02) return;
  g.save(); g.translate(x, y); g.scale(k, k); g.rotate(-0.05);
  g.font = `800 ${8.6 * s}px "Segoe UI", system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  const w = g.measureText(text).width / 2 + 7 * s, h = 7.6 * s, p = new Path2D();
  p.ellipse(0, -h - 6 * s, w, h, 0, 0, TAU); const d1 = new Path2D(); d1.arc(-1 * s, -2.6 * s, 2.5 * s, 0, TAU); const d2 = new Path2D(); d2.arc(1.4 * s, 2.2 * s, 1.5 * s, 0, TAU);
  for (const q of [p, d1, d2]) { g.fillStyle = css(paper); g.fill(q); g.strokeStyle = css(ink); g.lineWidth = 1.5 * s; g.stroke(q); }
  g.fillStyle = css(ink); g.fillText(text, 0, -h - 5.6 * s); g.restore();
}
