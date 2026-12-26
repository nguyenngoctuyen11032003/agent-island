// Các chuyến đi của con trỏ để đo tính nết; dùng chung cho công cụ vẽ (path.mjs) và test.
export interface Trip { name: string; sec: number; at(t: number): readonly [number, number] }
type Make = (o: any) => any;
const ease = (u: number) => { const q = u < 0 ? 0 : u > 1 ? 1 : u; return q * q * (3 - 2 * q); };
export const TRIPS: readonly Trip[] = [
  { name: "dời 400", sec: 2.6, at: (t) => [900 + 400 * ease(t / 0.35), 500 - 90 * ease(t / 0.35)] },
  { name: "dời 120", sec: 2.6, at: (t) => [900 + 120 * ease(t / 0.3), 500] },
  { name: "rê 110", sec: 4, at: (t) => [600 + 110 * t, 500] },
  { name: "rê 900", sec: 1.6, at: (t) => [300 + 900 * Math.min(t, 1.2), 500] },
  { name: "ngoặt", sec: 1.8, at: (t) => [600 + (t < 0.6 ? 1000 * t : 600 - 1000 * Math.min(t - 0.6, 0.6)), 500] },
  { name: "lượn s14", sec: 6, at: (t) => [900 + Math.sin(t * 3.2) * 420, 500 + Math.sin(t * 6.4) * 147] },
];
export interface Mark { x: number; y: number; cx: number; cy: number; vx: number; vy: number; v: number; cv: number; heed: number; act: string }
export function trip(make: Make, kind: string, t: Trip, hz = 60, seed = 11, over: object = {}): Mark[] {
  let q = seed; const rand = () => (q = (q * 16807) % 2147483647) / 2147483647, b = make({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand, ...over }), out: Mark[] = [], [x0, y0] = t.at(0);
  b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(x0, y0, 0); for (let i = 0; i < hz * 1.5; i++) b.step(1 / hz);
  for (let i = 1; i <= t.sec * hz; i++) { const [x, y] = t.at(i / hz), [px, py] = t.at((i - 1) / hz); b.pointer(Math.round(x), Math.round(y), 2000 + (i * 1000) / hz); const f = b.step(1 / hz); out.push({ x: f.x, y: f.y, cx: f.cx, cy: f.cy, vx: f.vx, vy: f.vy, v: Math.hypot(f.vx, f.vy), cv: Math.hypot(x - px, y - py) * hz, heed: f.heed, act: f.act }); }
  return out;
}
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
/** số đo tính nết, trung bình trên nhiều lần thử */
export function probe(make: Make, kind: string, runs = 24): Record<string, number> {
  const react: number[] = [], over: number[] = [], bow: number[] = [], heed: number[] = [], stay: number[] = [], peak: number[] = [], done: number[] = [];
  for (let s = 1; s <= runs; s++) {
    const far = trip(make, kind, TRIPS[0]!, 120, s * 977), go = far.findIndex((p) => p.v > 20), halt = far.findIndex((p, i) => i > go && go >= 0 && p.v < 1), end = far[halt < 0 ? far.length - 1 : halt]!, a = far[0]!, dx = end.x - a.x, dy = end.y - a.y, l = Math.hypot(dx, dy) || 1;
    react.push(go / 120); heed.push(far[Math.max(0, go)]!.heed); peak.push(Math.max(...far.map((p) => p.v)));
    over.push(Math.max(...far.map((p) => ((p.x - end.x) * dx + (p.y - end.y) * dy) / l)));
    let path = 0; for (let i = 1; i <= halt; i++) path += Math.hypot(far[i]!.x - far[i - 1]!.x, far[i]!.y - far[i - 1]!.y); bow.push(path / l);
    done.push(halt / 120);
    stay.push(trip(make, kind, TRIPS[1]!, 60, s * 977).slice(0, 120).every((p) => p.v < 5) ? 1 : 0);
  }
  const slow = trip(make, kind, TRIPS[2]!, 60, 5).slice(120).map((p) => p.v), m = mean(slow), chase = trip(make, kind, TRIPS[5]!, 60, 5).slice(60);
  return { phanUng: mean(react), heedKhiDi: mean(heed), tocDoDinh: mean(peak), chayLo: mean(over), duongTrenThang: mean(bow), toiNoi: mean(done), chiNhin: mean(stay), nhipTruon: Math.sqrt(mean(slow.map((v) => (v - m) ** 2))) / m, xaNhatS14: Math.max(...chase.map((p) => Math.hypot(p.x - p.cx, p.y - p.cy))) };
}
export const table = (make: Make) => Object.fromEntries(["cat", "dog", "venom"].map((k) => [k, Object.fromEntries(Object.entries(probe(make, k)).map(([n, v]) => [n, Math.round(v * 100) / 100]))]));
