// Hình học thân bo góc (viên thuốc, bong bóng, bóng tròn) cho gốc sợi Venom. Thuần, không DOM.

export interface VenomPoint { x: number; y: number }
export interface VenomRect { x: number; y: number; w: number; h: number }
/** Hình chữ nhật bo góc. r được kẹp về [0, min(w,h)/2]. Tròn khi w === h === 2r. */
export interface VenomBody extends VenomRect { r: number }

const HALF_PI = Math.PI / 2;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const radius = (b: VenomBody): number => clamp(b.r, 0, Math.min(b.w, b.h) / 2);

export function perimeter(b: VenomBody): number {
  const r = radius(b);
  return 2 * (b.w - 2 * r) + 2 * (b.h - 2 * r) + 2 * Math.PI * r;
}

/** s đo theo chiều kim đồng hồ từ điểm (x + r, y), tự cuộn vòng. (nx, ny) là pháp tuyến đơn vị hướng ra ngoài. */
export function pointAt(b: VenomBody, s: number): { x: number; y: number; nx: number; ny: number } {
  const r = radius(b), sw = b.w - 2 * r, sh = b.h - 2 * r, arc = HALF_PI * r, P = perimeter(b);
  if (P <= 0) return { x: b.x, y: b.y, nx: 0, ny: -1 };
  let t = ((s % P) + P) % P;
  const corner = (cx: number, cy: number, from: number) => {
    const a = from + (arc > 0 ? t / r : 0), nx = Math.cos(a), ny = Math.sin(a);
    return { x: cx + nx * r, y: cy + ny * r, nx, ny };
  };
  if (t <= sw) return { x: b.x + r + t, y: b.y, nx: 0, ny: -1 };
  t -= sw;
  if (t <= arc) return corner(b.x + b.w - r, b.y + r, -HALF_PI);
  t -= arc;
  if (t <= sh) return { x: b.x + b.w, y: b.y + r + t, nx: 1, ny: 0 };
  t -= sh;
  if (t <= arc) return corner(b.x + b.w - r, b.y + b.h - r, 0);
  t -= arc;
  if (t <= sw) return { x: b.x + b.w - r - t, y: b.y + b.h, nx: 0, ny: 1 };
  t -= sw;
  if (t <= arc) return corner(b.x + r, b.y + b.h - r, HALF_PI);
  t -= arc;
  if (t <= sh) return { x: b.x, y: b.y + b.h - r - t, nx: -1, ny: 0 };
  t -= sh;
  return corner(b.x + r, b.y + r, Math.PI);
}

/** dist âm khi p ở trong thân. */
export function nearest(b: VenomBody, p: VenomPoint): { s: number; dist: number } {
  const r = radius(b), sw = b.w - 2 * r, sh = b.h - 2 * r, arc = HALF_PI * r;
  const x0 = b.x + r, x1 = x0 + sw, y0 = b.y + r, y1 = y0 + sh;
  let cx = clamp(p.x, x0, x1), cy = clamp(p.y, y0, y1);
  let dx = p.x - cx, dy = p.y - cy;
  let len = Math.hypot(dx, dy), dist = len - r;
  if (len === 0) {
    // p trong lõi: đi ra cạnh lõi gần nhất
    const sides = [[p.y - y0, 0, -1], [x1 - p.x, 1, 0], [y1 - p.y, 0, 1], [p.x - x0, -1, 0]] as const;
    let best: readonly [number, number, number] = sides[0];
    for (const side of sides) if (side[0] < best[0]) best = side;
    [, dx, dy] = best;
    if (dx !== 0) cx = dx > 0 ? x1 : x0; else cy = dy > 0 ? y1 : y0;
    dist = -(r + best[0]);
    len = 1;
  }
  const nx = dx / len, ny = dy / len;
  const sTop = sw + arc, sRight = sTop + sh + arc, sBottom = sRight + sw + arc;
  const ang = Math.atan2(ny, nx);
  let s: number;
  if (nx > 0 && ny < 0) s = sw + (ang + HALF_PI) * r;
  else if (nx > 0 && ny > 0) s = sTop + sh + ang * r;
  else if (nx < 0 && ny > 0) s = sRight + sw + (ang - HALF_PI) * r;
  else if (nx < 0 && ny < 0) s = sBottom + sh + (ang + Math.PI) * r;
  else if (ny < 0) s = cx - x0;
  else if (nx > 0) s = sTop + (cy - y0);
  else if (ny > 0) s = sRight + (x1 - cx);
  else s = sBottom + (y1 - cy);
  return { s, dist };
}

/** Hiệu cung có dấu ngắn nhất từ `from` tới `to`, trong (-P/2, P/2]. */
export function loopDiff(b: VenomBody, from: number, to: number): number {
  const P = perimeter(b);
  if (P <= 0) return 0;
  const d = (((to - from) % P) + P) % P;
  return d > P / 2 ? d - P : d;
}

/** Chỉ số thân gần p nhất; -1 nếu mảng rỗng. */
export function nearestBody(bodies: readonly VenomBody[], p: VenomPoint): number {
  let best = -1, bd = Infinity;
  bodies.forEach((b, i) => { const d = nearest(b, p).dist; if (d < bd) { bd = d; best = i; } });
  return best;
}

export function inRects(rects: readonly VenomRect[], p: VenomPoint): boolean {
  return rects.some((r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h);
}
