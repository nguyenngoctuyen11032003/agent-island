// Nét mực của Umbra: chi thuôn đầu tròn có lỗ màng, vệt bóng thuôn hai đầu, dấu nhỏ cạnh đầu.
import type { Rgb } from "../../core/symbi/types";
import { css, type C2 } from "./kit";

const MAX = 40, X = new Float32Array(MAX), Y = new Float32Array(MAX), LX = new Float32Array(MAX), LY = new Float32Array(MAX), RX = new Float32Array(MAX), RY = new Float32Array(MAX), LW = new Float32Array(MAX);
/** đường cong mềm qua các trung điểm của n điểm (px, py) */
function soft(p: Path2D, px: Float32Array, py: Float32Array, n: number, back: boolean): void {
  for (let m = 1; m < n - 1; m++) { const i = back ? n - 1 - m : m, j = back ? i - 1 : i + 1; p.quadraticCurveTo(px[i]!, py[i]!, (px[i]! + px[j]!) / 2, (py[i]! + py[j]!) / 2); }
  const e = back ? 0 : n - 1; p.lineTo(px[e]!, py[e]!);
}
/** một chi: thân thuôn theo nửa bề dày W, ngọn tròn. hole: khoét lỗ bầu dục ở đốt `at`, nửa dài `long` đốt, nửa rộng `wide` lần bề dày */
export function limb(px: Float32Array, py: Float32Array, W: Float32Array, at = 0, long = 0, wide = 0): Path2D {
  const p = new Path2D(), n = px.length, e = n - 1; let ang = 0;
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(e, i + 1), dx = px[b]! - px[a]!, dy = py[b]! - py[a]!, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * W[i]!, ny = (dx / l) * W[i]!; LX[i] = px[i]! + nx; LY[i] = py[i]! + ny; RX[i] = px[i]! - nx; RY[i] = py[i]! - ny; if (i === e) ang = Math.atan2(dy, dx); }
  p.moveTo(LX[0]!, LY[0]!); soft(p, LX, LY, n, false); p.arc(px[e]!, py[e]!, Math.max(0.01, W[e]!), ang + Math.PI / 2, ang - Math.PI / 2, true); soft(p, RX, RY, n, true); p.closePath();
  if (wide > 0.04) { // đi ngược chiều thân nên tô nonzero để thủng
    for (let j = 0; j <= 14; j++) {
      const k = at + (j <= 7 ? -long + (2 * long * j) / 7 : long - (2 * long * (j - 7)) / 7), i = Math.min(e - 1, Math.max(0, Math.floor(k))), r = k - i, dx = px[i + 1]! - px[i]!, dy = py[i + 1]! - py[i]!, l = Math.hypot(dx, dy) || 1, q = (k - at) / long, h = (W[i]! + (W[i + 1]! - W[i]!) * r) * wide * Math.sqrt(Math.max(0, 1 - q * q)) * (1 + 0.25 * q) * (j <= 7 ? -1 : 1);
      X[j] = px[i]! + dx * r - (dy / l) * h; Y[j] = py[i]! + dy * r + (dx / l) * h;
    }
    p.moveTo((X[13]! + X[0]!) / 2, (Y[13]! + Y[0]!) / 2); for (let j = 0; j < 14; j++) p.quadraticCurveTo(X[j]!, Y[j]!, (X[j]! + X[(j + 1) % 14]!) / 2, (Y[j]! + Y[(j + 1) % 14]!) / 2); p.closePath();
  }
  return p;
}

/** vệt bóng: dải mảnh thuôn nhọn hai đầu quanh n điểm; h: nửa bề dày tại từng điểm */
export function sliver(p: Path2D, x: Float32Array, y: Float32Array, h: Float32Array, n: number): void {
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = x[b]! - x[a]!, dy = y[b]! - y[a]!, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * h[i]!, ny = (dx / l) * h[i]!; LX[i] = x[i]! + nx; LY[i] = y[i]! + ny; RX[i] = x[i]! - nx; RY[i] = y[i]! - ny; }
  p.moveTo(LX[0]!, LY[0]!); soft(p, LX, LY, n, false); soft(p, RX, RY, n, true); p.closePath();
}

/** lọn cong từ (x0, y0) qua (x1, y1) tới ngọn (x2, y2), gốc rộng 2w, ngọn nhọn hơi tròn */
export function lick(p: Path2D, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, w: number): void {
  const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * w, ny = (dx / l) * w, ex = x2 - x1, ey = y2 - y1, m = Math.hypot(ex, ey) || 1, mx = (-ey / m) * w * 0.42, my = (ex / m) * w * 0.42;
  p.moveTo(x0 + nx, y0 + ny); p.quadraticCurveTo(x1 + mx + nx * 0.2, y1 + my + ny * 0.2, x2, y2); p.quadraticCurveTo(x1 - mx - nx * 0.2, y1 - my - ny * 0.2, x0 - nx, y0 - ny); p.closePath();
}

/** gai nhỏ mọc từ sống tua ở đốt k: chân loe dài theo sống, ngọn ngả về phía ngọn tua, cao `h` (âm = phía bên kia); cùng chiều với thân chi nên nhập làm một */
export function spur(p: Path2D, px: Float32Array, py: Float32Array, W: Float32Array, k: number, h: number): void {
  const dx = px[k + 1]! - px[k - 1]!, dy = py[k + 1]! - py[k - 1]!, l = Math.hypot(dx, dy) || 1, q = h < 0 ? -1 : 1, H = Math.abs(h), tx = (dx / l) * H, ty = (dy / l) * H, nx = -ty * q, ny = tx * q, b = (W[k]! * 0.8) / H, x = px[k]! + nx * b, y = py[k]! + ny * b;
  const at = (t: number, n: number, m: number, o: number) => p.quadraticCurveTo(x + tx * t * q + nx * n, y + ty * t * q + ny * n, x + tx * m * q + nx * o, y + ty * m * q + ny * o);
  p.moveTo(x - tx * (q > 0 ? 1.2 : -1.5) - (q > 0 ? 0 : nx * 0.3), y - ty * (q > 0 ? 1.2 : -1.5) - (q > 0 ? 0 : ny * 0.3));
  if (q > 0) { at(0.5, 0.3, 1.9, 0.92); at(1.15, 0.3, 1.5, -0.3); } else { at(-1.15, 0.3, -1.9, 0.92); at(-0.5, 0.3, 1.3, -0.1); }
  p.closePath();
}

/** Sợi nhớt nối hai cục (x0, y0, r0) và (x1, y1, r1), võng theo (gx, gy): loe ở hai đầu, thắt ở giữa còn `thin`; đứt rồi (whole < 1) thì mỗi đầu rút về cục của nó thành núm nhọn */
export function strand(p: Path2D, x0: number, y0: number, r0: number, x1: number, y1: number, r1: number, thin: number, whole: number, gx: number, gy: number): void {
  for (const e of [0, 1]) {
    for (let i = 0; i < 9; i++) { const v = (i / 8) * 0.54 * whole, u = e ? 1 - v : v, q = i / 8, w = Math.sin(u * Math.PI); X[i] = x0 + (x1 - x0) * u + gx * w; Y[i] = y0 + (y1 - y0) * u + gy * w; LW[i] = (e ? r1 : r0) * 0.72 * (1 - q) ** 2.2 + thin + 0.05; }
    sliver(p, X, Y, LW, 9);
  }
}
export interface Rope { px: Float32Array; py: Float32Array }
/** Màng giữa tua lớn (đốt `to`) và chi mọc cạnh hay lưng (đốt `far`): mép nhớt võng vào phía gốc, dưới mép là lỗ bầu dục nhìn xuyên qua được. k: căng tới đâu, tụt dần thì đứt ở giữa. */
export function web(p: Path2D, a: Rope, A: Float32Array, to: number, b: Rope, B: Float32Array, far: number, s: number, k: number): void {
  const x1 = b.px[far]!, y1 = b.py[far]!, dx = x1 - a.px[to]!, dy = y1 - a.py[to]!, d = Math.hypot(dx, dy) || 1, w = A[to]!, r = Math.min(1, 2.5 * k), x0 = a.px[to]! + (dx / d) * w * 0.4, y0 = a.py[to]! + (dy / d) * w * 0.4, mx = (x0 + x1) / 2, my = (y0 + y1) / 2, gx = ((a.px[0]! + b.px[0]!) / 2 - mx) * 0.24, gy = ((a.py[0]! + b.py[0]!) / 2 - my) * 0.24, thin = 1.5 * s * Math.max(0, 2 * k - 1);
  strand(p, x0, y0, w * 0.85 * r, x1, y1, B[far]! * 1.15 * r, thin, Math.min(1, 0.3 + 1.1 * k), gx, gy);
}

/** một nét đặc đầu tròn thành một đường viền kín duy nhất, bề dày theo LW cộng `fat` */
function tube(p: Path2D, n: number, fat: number): void {
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = X[b]! - X[a]!, dy = Y[b]! - Y[a]!, l = Math.hypot(dx, dy) || 1, w = LW[i]! + fat, nx = (-dy / l) * w, ny = (dx / l) * w; LX[i] = X[i]! + nx; LY[i] = Y[i]! + ny; RX[i] = X[i]! - nx; RY[i] = Y[i]! - ny; }
  const e = n - 1, a1 = Math.atan2(Y[e]! - Y[e - 1]!, X[e]! - X[e - 1]!), a0 = Math.atan2(Y[1]! - Y[0]!, X[1]! - X[0]!), H = Math.PI / 2;
  p.moveTo(LX[0]!, LY[0]!); soft(p, LX, LY, n, false); p.arc(X[e]!, Y[e]!, LW[e]! + fat, a1 + H, a1 - H, true); soft(p, RX, RY, n, true); p.arc(X[0]!, Y[0]!, LW[0]! + fat, a0 - H, a0 + H, true); p.closePath();
}
/** chữ z nở đều ra `fat` */
function zed(p: Path2D, x: number, y: number, u: number, fat: number): void {
  for (let i = 0; i < 10; i++) {
    const at = (j: number, o: number) => Z[((j + 10) % 10) * 2 + o]!, X0 = at(i, 0), Y0 = at(i, 1), ax = X0 - at(i - 1, 0), ay = Y0 - at(i - 1, 1), bx = at(i + 1, 0) - X0, by = at(i + 1, 1) - Y0, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    const mx = ay / la + by / lb, my = -ax / la - bx / lb, m = Math.min(1.6, 2 / (mx * mx + my * my || 1)), px = x + X0 * u + mx * m * fat, py = y + Y0 * u + my * m * fat; if (i) p.lineTo(px, py); else p.moveTo(px, py);
  }
  p.closePath();
}
const Z = [-2.9, -3.3, 2.9, -3.3, 2.9, -1.9, -0.7, 1.9, 2.9, 1.9, 2.9, 3.3, -2.9, 3.3, -2.9, 1.9, 0.7, -1.9, -2.9, -1.9];
/** Dấu nhỏ cạnh đầu: hình đen đặc, viền sáng mảnh như chính con thú, đọc được trên mọi nền. Viền là một vành khép quanh hình chứ không nằm dưới hình, nên cả dấu mờ đi như một lớp. k: hiện tới đâu */
export function mark(g: C2, kind: "?" | "!" | "x" | "z", x: number, y: number, s: number, k: number, ink: Rgb, paper: Rgb): void {
  if (k <= 0.02) return;
  const u = s * (0.86 + 0.3 * k), fat = 1.05 * Math.sqrt(s), was = g.globalAlpha, put = (i: number, a: number, b: number, w: number) => { X[i] = x + a * u; Y[i] = y + b * u; LW[i] = w * 1.25 * u; };
  const both = (draw: (p: Path2D, fat: number) => void) => { const inner = new Path2D(), ring = new Path2D(); draw(inner, 0); draw(ring, fat); draw(ring, 0); g.fillStyle = css(ink); g.fill(ring, "evenodd"); g.fillStyle = css(paper); g.fill(inner); };
  const dot = (a: number, r: number) => both((p, o) => { p.moveTo(x + a * u + r * u + o, y + 5 * u); p.arc(x + a * u, y + 5 * u, r * u + o, 0, Math.PI * 2, true); p.closePath(); });
  g.globalAlpha = was * Math.min(1, k);
  if (kind === "?") {
    for (let i = 0; i < 13; i++) { const t = i < 8 ? i / 8 : (i - 8) / 4, v = 1 - t, c = (a: number, b: number, d: number, e: number) => v * v * v * a + 3 * v * v * t * b + 3 * v * t * t * d + t * t * t * e; if (i < 8) put(i, c(-3.1, -2.9, 4.4, 3.2), c(-4, -9.2, -8.6, -3.8), 1.15); else put(i, c(3.2, 2.6, 0.1, 0.1), c(-3.8, -1.5, -1.6, 1), 1.15); }
    both((p, o) => tube(p, 13, o)); dot(0.1, 1.6);
  } else if (kind === "!") { put(0, 1.1, -7.2, 1.7); put(1, 0.7, -3.2, 1.4); put(2, 0.3, 1, 0.8); both((p, o) => tube(p, 3, o)); dot(0, 1.7); }
  else if (kind === "z") both((p, o) => zed(p, x, y, u, o));
  else for (let i = 0; i < 4; i++) { const a = i * 1.5708 + 0.5, c = Math.cos(a), q = Math.sin(a); for (let j = 0; j < 5; j++) { const t = j / 4, v = 1 - t, f = v * v * 6.4 + 2 * v * t * 2.2 + t * t * 2, h = -(v * v * 2 + 2 * v * t * 2.2 + t * t * 6.4); put(j, c * f - q * h, q * f + c * h, 0.7 + 0.45 * Math.sin(t * Math.PI)); } both((p, o) => tube(p, 5, o * 0.85)); }
  g.globalAlpha = was;
}
