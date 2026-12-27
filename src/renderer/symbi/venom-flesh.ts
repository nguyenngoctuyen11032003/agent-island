// Phần da thịt của Umbra, lấy theo tua ở đảo thu nhỏ (core/venom-sim.ts, renderer/venom/draw.ts, phỏng theo
// venom-button, MIT, xem ghi công ở venom-sim.ts): bóng hai lớp, màng nhớt giữa hai tua, tơ tách khi tua căng.
// Chỉ là lớp nét vẽ, vẽ đúng đường xương của mô phỏng: không thêm sóng hay cú giật riêng, tua chuyển động êm.
import { VENOM_GLOSS, VENOM_RIM, type Rgb } from "../../core/symbi/types";
import { NODES, type VenomPet } from "../../core/symbi/venom-pet";
import { css, type C2 } from "./kit";

const N1 = NODES - 1, TAU = Math.PI * 2;
/** hướng tới nguồn sáng trên màn hình */
const LX = -0.55, LY = -0.835;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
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
      const ax = c.arms[i]!.px[n]!, ay = c.arms[i]!.py[n]!, bx = c.arms[i + 1]!.px[n]!, by = c.arms[i + 1]!.py[n]!, dist = Math.hypot(bx - ax, by - ay);
      const w = k * size * (1 - smooth(26, 38, dist / s));
      if (w < 0.05 || dist < 3) continue;
      let mx = (ax + bx) / 2, my = (ay + by) / 2;
      const qx = (c.arms[i]!.px[0]! + c.arms[i + 1]!.px[0]!) / 2 - mx, qy = (c.arms[i]!.py[0]! + c.arms[i + 1]!.py[0]!) / 2 - my, ql = Math.hypot(qx, qy) || 1, sag = Math.min(ql, dist * 0.3);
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
  const a = c.arms[i]!, x = a.px, y = a.py;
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
