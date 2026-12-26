// Nét mực của Umbra: chi thuôn đầu tròn có lỗ màng, vệt bóng thuôn hai đầu, dấu nhỏ cạnh đầu.
import type { Rgb } from "../../core/symbi/types";
import { css, type C2 } from "./kit";

const MAX = 40, X = new Float32Array(MAX), Y = new Float32Array(MAX), LX = new Float32Array(MAX), LY = new Float32Array(MAX), RX = new Float32Array(MAX), RY = new Float32Array(MAX);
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

/** dấu nhỏ cạnh đầu: nét trắng viền đen, đọc được trên mọi nền. k: hiện tới đâu */
export function mark(g: C2, kind: "?" | "!" | "x" | "z", x: number, y: number, s: number, k: number, ink: Rgb, paper: Rgb): void {
  if (k <= 0.02) return;
  const p = new Path2D(), d = new Path2D(), u = s * (0.7 + 0.3 * k);
  if (kind === "?") { p.moveTo(x - 2.9 * u, y - 3.6 * u); p.bezierCurveTo(x - 2.6 * u, y - 8 * u, x + 3.8 * u, y - 7.6 * u, x + 3 * u, y - 3.6 * u); p.bezierCurveTo(x + 2.5 * u, y - 1.4 * u, x + 0.1 * u, y - 1.5 * u, x + 0.1 * u, y + 1 * u); d.arc(x + 0.1 * u, y + 4.4 * u, 0.35 * u, 0, 6.3); }
  else if (kind === "!") { p.moveTo(x + 1 * u, y - 7 * u); p.lineTo(x + 0.2 * u, y + 0.6 * u); d.arc(x - 0.2 * u, y + 4.4 * u, 0.35 * u, 0, 6.3); }
  else if (kind === "z") { p.moveTo(x - 2.4 * u, y - 2.6 * u); p.lineTo(x + 2.4 * u, y - 2.6 * u); p.lineTo(x - 2.4 * u, y + 2.6 * u); p.lineTo(x + 2.4 * u, y + 2.6 * u); }
  else for (let i = 0; i < 4; i++) { const a = i * 1.5708 + 0.5, c = Math.cos(a), q = Math.sin(a), at = (f: number, h: number) => [x + (c * f - q * h) * u, y + (q * f + c * h) * u] as const, [x0, y0] = at(5.4, -1.5), [x1, y1] = at(1.6, -1.6), [x2, y2] = at(1.5, -5.4); p.moveTo(x0, y0); p.quadraticCurveTo(x1, y1, x2, y2); }
  const w = (kind === "z" ? 1.35 : kind === "x" ? 1.3 : 1.9) * u; g.save(); g.globalAlpha *= k; g.lineCap = g.lineJoin = "round";
  for (const [c, o] of [[ink, 2.2 * s], [paper, 0]] as const) { g.strokeStyle = css(c); g.lineWidth = w + o; g.stroke(p); if (kind === "?" || kind === "!") { g.lineWidth = w * 1.15 + o; g.stroke(d); } }
  g.restore();
}
