// Bộ con trỏ mực: vẽ bằng trường khoảng cách (nét chàm bóng, mép nhớt, viền sáng) rồi đóng thành tệp .cur/.ani của Windows. Thuần.
import { MUC_BODY, MUC_DEEP, SYMBI_ENERGY, type SymbiEnergy } from "./types";

type Field = (x: number, y: number) => number;
const cap = (x0: number, y0: number, x1: number, y1: number, r0: number, r1 = r0): Field => {
  const dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy || 1;
  return (x, y) => { const k = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / l)); return Math.hypot(x - x0 - dx * k, y - y0 - dy * k) - (r0 + (r1 - r0) * k); };
};
const dot = (cx: number, cy: number, r: number): Field => (x, y) => Math.hypot(x - cx, y - cy) - r;
const ring = (cx: number, cy: number, r: number, w: number): Field => (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - r) - w;
const poly = (p: readonly (readonly [number, number])[], round: number): Field => (x, y) => {
  let d = Infinity, inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[j]!, [bx, by] = p[i]!, ex = bx - ax, ey = by - ay, k = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
    d = Math.min(d, Math.hypot(x - ax - ex * k, y - ay - ey * k));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return (inside ? -d : d) - round;
};
/** hợp mềm: chỗ hai hình gặp nhau chảy vào nhau như chất nhớt */
const melt = (k: number, ...f: Field[]): Field => (x, y) => { let d = f[0]!(x, y); for (let i = 1; i < f.length; i++) { const e = f[i]!(x, y), h = Math.max(0, Math.min(1, 0.5 + (0.5 * (e - d)) / k)); d = e + (d - e) * h - k * h * (1 - h); } return d; };

export const CURSOR_NAMES = ["arrow", "hand", "text", "wait", "busy", "cross", "move", "ns", "we", "nwse", "nesw", "no", "help"] as const;
export type CursorName = (typeof CURSOR_NAMES)[number];
export interface CursorImage { size: number; hotX: number; hotY: number; rgba: Uint8Array }
export const WAIT_FRAMES = 12;

/** toạ độ vẽ là ô 32x32 */
const ARROW = melt(1.6,
  poly([[2.2, 2.2], [2.2, 21.5], [7.4, 17.2], [11, 24.6], [14.6, 22.9], [11.2, 15.8], [17.6, 15.2]], 0.7),
  cap(12.8, 23.6, 13.6, 28.2, 1.5, 0.35), cap(2.8, 21, 2.9, 25.4, 1.1, 0.3), cap(17, 15.2, 20.6, 17.6, 1.1, 0.3));
const twoWay = (a: number): Field => {
  const c = Math.cos(a), s = Math.sin(a), at = (u: number, v: number): [number, number] => [16 + u * c - v * s, 16 + u * s + v * c];
  const tip = (q: number) => poly([at(q * 12.4, 0), at(q * 6.6, -5), at(q * 7.4, 0), at(q * 6.6, 5)], 0.6);
  return melt(1.8, tip(1), tip(-1), cap(...at(-7, 0), ...at(7, 0), 1.5));
};
const spinner = (cx: number, cy: number, r: number, phase: number, k = 1): Field => melt(1.5 * k, ring(cx, cy, r, 0.55 * k), ...Array.from({ length: 5 }, (_, i) => { const a = phase * Math.PI * 2 - i * 0.5; return dot(cx + Math.cos(a) * r, cy + Math.sin(a) * r, (3.1 - i * 0.48) * k); }));

export const CURSOR_SHAPES: Record<CursorName, { hot: [number, number]; field(phase: number): Field }> = {
  arrow: { hot: [2, 2], field: () => ARROW },
  hand: { hot: [11.5, 2.5], field: () => melt(1.4, cap(11.6, 4, 11.8, 16, 1.9, 2.3), cap(16, 12.6, 16, 18, 1.9), cap(19.8, 13.6, 19.8, 19, 1.8), cap(23.2, 15.2, 23, 20, 1.6), cap(6.2, 15.4, 11, 21.5, 1.7, 2.6), poly([[10.4, 16], [23.6, 17], [22.6, 24.4], [19.6, 27.6], [13, 27.6], [9.8, 23]], 1), cap(14.4, 28, 14.1, 31, 1.2, 0.3), cap(19, 28, 19.6, 30.4, 1, 0.3)) },
  text: { hot: [16, 16], field: () => melt(1.7, cap(16, 6, 16, 26, 0.95), cap(12.4, 4.6, 16, 6.2, 0.6, 1), cap(19.6, 4.6, 16, 6.2, 0.6, 1), cap(12.4, 27.4, 16, 25.8, 0.6, 1), cap(19.6, 27.4, 16, 25.8, 0.6, 1)) },
  wait: { hot: [16, 16], field: (p) => spinner(16, 16, 9.4, p) },
  busy: { hot: [2, 2], field: (p) => { const a = ARROW, b = spinner(24, 9, 4.6, p, 0.55); return (x, y) => Math.min(a(x, y), b(x, y)); } },
  cross: { hot: [16, 16], field: () => melt(1.4, cap(16, 4, 16, 28, 0.85), cap(4, 16, 28, 16, 0.85)) },
  move: { hot: [16, 16], field: () => { const a = twoWay(0), b = twoWay(Math.PI / 2); return melt(1.4, a, b); } },
  we: { hot: [16, 16], field: () => twoWay(0) },
  ns: { hot: [16, 16], field: () => twoWay(Math.PI / 2) },
  nwse: { hot: [16, 16], field: () => twoWay(Math.PI / 4) },
  nesw: { hot: [16, 16], field: () => twoWay(-Math.PI / 4) },
  no: { hot: [16, 16], field: () => melt(1.6, ring(16, 16, 9.6, 1.5), cap(9.6, 9.6, 22.4, 22.4, 1.4)) },
  help: { hot: [2, 2], field: () => { const q = melt(0.9, cap(20.6, 5.4, 22.6, 3.6, 1), cap(22.6, 3.6, 26.4, 3.8, 1), cap(26.4, 3.8, 27.4, 6.8, 1), cap(27.4, 6.8, 24.2, 9.6, 1), cap(24.2, 9.6, 24.1, 11.4, 1)), d = dot(24.1, 14.6, 1.25); return (x, y) => Math.min(ARROW(x, y), q(x, y), d(x, y)); } },
};

export function drawCursor(name: CursorName, size: number, energy: SymbiEnergy, phase = 0, SS = 3): CursorImage {
  const { hot, field } = CURSOR_SHAPES[name], f = field(phase), k = 32 / size, rgba = new Uint8Array(size * size * 4), { light, deep } = SYMBI_ENERGY[energy], thin = name === "text" || name === "cross";
  const rim = Math.max(1.05, 1.15 * k);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let R = 0, G = 0, B = 0, A = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const x = (px + (sx + 0.5) / SS) * k, y = (py + (sy + 0.5) / SS) * k, d = f(x, y);
      if (d > rim) continue;
      let c = light as readonly number[], a = 1;
      if (d <= 0) {
        // mép trên trái bắt sáng, lòng đen sâu, gần viền ửng màu năng lượng
        const e = 0.35, nx = f(x + e, y) - f(x - e, y), ny = f(x, y + e) - f(x, y - e), l = Math.hypot(nx, ny) || 1, lit = Math.max(0, (-nx - ny) / l / 1.414), edge = Math.max(0, 1 + d / 2.4), shine = thin ? 0 : lit * edge * (1 - Math.max(0, 1 + d / 0.5)) * 1.3, warm = edge * 0.28 * (1 - lit);
        c = MUC_DEEP.map((v, i) => Math.min(255, v + (MUC_BODY[i]! * 1.7 - v) * Math.min(1, shine) + (deep[i]! - v) * warm * 0.6));
      } else a = d > rim * 0.8 ? 0.85 : 1;
      R += c[0]! * a; G += c[1]! * a; B += c[2]! * a; A += a;
    }
    if (!A) continue;
    const o = (py * size + px) * 4;
    rgba[o] = Math.round(R / A); rgba[o + 1] = Math.round(G / A); rgba[o + 2] = Math.round(B / A); rgba[o + 3] = Math.round((A / (SS * SS)) * 255);
  }
  return { size, hotX: Math.min(size - 1, Math.round(hot[0] / k)), hotY: Math.min(size - 1, Math.round(hot[1] / k)), rgba };
}

/** Tệp .cur một ảnh 32-bit (BMP trong ICONDIR). */
export function encodeCur(im: CursorImage): Uint8Array {
  const n = im.size, mask = Math.ceil(n / 32) * 4 * n, bytes = 40 + n * n * 4 + mask, out = new Uint8Array(22 + bytes), v = new DataView(out.buffer);
  v.setUint16(2, 2, true); v.setUint16(4, 1, true);
  out[6] = n >= 256 ? 0 : n; out[7] = n >= 256 ? 0 : n;
  v.setUint16(10, im.hotX, true); v.setUint16(12, im.hotY, true); v.setUint32(14, bytes, true); v.setUint32(18, 22, true);
  v.setUint32(22, 40, true); v.setInt32(26, n, true); v.setInt32(30, n * 2, true); v.setUint16(34, 1, true); v.setUint16(36, 32, true); v.setUint32(42, n * n * 4 + mask, true);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const s = ((n - 1 - y) * n + x) * 4, d = 62 + (y * n + x) * 4;
    out[d] = im.rgba[s + 2]!; out[d + 1] = im.rgba[s + 1]!; out[d + 2] = im.rgba[s]!; out[d + 3] = im.rgba[s + 3]!;
  }
  return out;
}

/** Tệp .ani: các khung .cur, mỗi khung `jiffies` phần 60 giây. */
export function encodeAni(frames: readonly Uint8Array[], jiffies: number): Uint8Array {
  const pad = (n: number) => n + (n & 1), list = 4 + frames.reduce((a, f) => a + 8 + pad(f.length), 0), total = 12 + 8 + 36 + 8 + list, out = new Uint8Array(total), v = new DataView(out.buffer);
  const tag = (o: number, s: string) => { for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i); };
  tag(0, "RIFF"); v.setUint32(4, total - 8, true); tag(8, "ACON"); tag(12, "anih"); v.setUint32(16, 36, true);
  [36, frames.length, frames.length, 0, 0, 0, 0, jiffies, 1].forEach((x, i) => v.setUint32(20 + i * 4, x, true));
  tag(56, "LIST"); v.setUint32(60, list, true); tag(64, "fram");
  let o = 68;
  for (const f of frames) { tag(o, "icon"); v.setUint32(o + 4, f.length, true); out.set(f, o + 8); o += 8 + pad(f.length); }
  return out;
}

export const cursorFile = (n: CursorName): string => (n === "wait" || n === "busy" ? `${n}.ani` : `${n}.cur`);
export function cursorBytes(n: CursorName, size: number, energy: SymbiEnergy): Uint8Array {
  if (n !== "wait" && n !== "busy") return encodeCur(drawCursor(n, size, energy));
  return encodeAni(Array.from({ length: WAIT_FRAMES }, (_, i) => encodeCur(drawCursor(n, size, energy, i / WAIT_FRAMES, 2))), 4);
}
