import { describe, expect, it } from "vitest";
import { createBeast, type Beast, type BeastKind } from "../../src/core/symbi/beast";
import { createSymbiBrain } from "../../src/core/symbi/brain";
import { CAT_BODY } from "../../src/core/symbi/cat-body";
import { DOG_BODY } from "../../src/core/symbi/dog-body";
import { SYMBI_DEMOS, SYMBI_WHIMS, type SymbiFrame } from "../../src/core/symbi/types";

const JOINTS = ["hông", "eo", "ngực", "đầu", ...["trước trái", "trước phải", "sau phải", "sau trái"].flatMap((n) => [`gối ${n}`, `cổ chân ${n}`, `bàn chân ${n}`]), "chót đuôi"];
const KINDS = ["cat", "dog"] as const, seeded = () => { let r = 7; return () => (r = (r * 16807) % 2147483647) / 2147483647; };
/** chạy thẳng bằng khung tự dựng: vận tốc đúng tuyệt đối, không lẫn chuyện của não */
const FRAME: SymbiFrame = { ...createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false }).frame, life: 1 };
function glide(kind: BeastKind, path: (t: number) => [number, number], hz: number, sec: number, each: (c: Beast, f: SymbiFrame, t: number) => void): void {
  const c = createBeast(kind, seeded()); let [x0, y0] = path(0);
  for (let i = 1; i <= sec * hz; i++) { const t = i / hz, [x, y] = path(t), vx = (x - x0) * hz, vy = (y - y0) * hz, v = Math.hypot(vx, vy), f: SymbiFrame = { ...FRAME, dt: 1 / hz, x, y, vx, vy, cx: x + 50, cy: y + 21, gx: x + 50, gy: y + 21, act: v > 620 ? "run" : v > 14 ? "move" : "idle", at: t }; c.step(f, 1); each(c, f, t); x0 = x; y0 = y; }
}

describe("bộ xương thú bốn chân", () => {
  it.each(KINDS)("%s: đi 60–300 px/s mọi hướng, chân chống trượt dưới 1,5 px mỗi bước", (kind) => {
    for (const v of [60, 110, 180, 300]) for (let d = 0; d < 8; d++) {
      const a = (d * Math.PI) / 4, from: ([number, number] | null)[] = [null, null, null, null]; let slip = 0, steps = 0;
      glide(kind, (t) => [500 + Math.cos(a) * v * t, 500 + Math.sin(a) * v * t], 60, 3, (c, _f, t) => { if (t > 1) c.paws.forEach((p, i) => { if (!p.down) { from[i] = null; return; } if (!from[i]) { from[i] = [p.px, p.py]; steps++; } slip = Math.max(slip, Math.hypot(p.px - from[i]![0], p.py - from[i]![1])); }); });
      expect(slip, `${v} px/s hướng ${d}`).toBeLessThan(1.5); expect(steps).toBeGreaterThan(5);
    }
  });
  // chân vung nhanh gấp đôi thân, thân xoay kéo chân đi theo cung bán kính một thân: ngoài hai phần ấy, mỗi khung 60 Hz khớp chỉ được dời thêm 5,5 px (bản cũ: 12 tới 22)
  it.each(KINDS)("%s: không khớp nào nhảy khi đi, kiệu, phi, vòng tròn, quay đầu, dừng gấp", (kind) => {
    const paths: [string, (t: number) => [number, number]][] = [["đi", (t) => [t * 110, 0]], ["kiệu", (t) => [t * 260, 0]], ["phi", (t) => [t * 900, 0]], ["vòng", (t) => [Math.cos(t * 2.4) * 130, Math.sin(t * 2.4) * 70]], ["quay đầu", (t) => [Math.sin(t * 2) * 150, 0]], ["dừng", (t) => [t < 2 ? t * 700 : 1400 + 70 * (1 - Math.exp(-(t - 2) * 10)), 0]]];
    for (const [name, path] of paths) { let was: number[] | null = null, vm = 0, turn = 0, face = 0, worst = 0, who = "";
      glide(kind, path, 60, 4, (c, f, t) => { vm = Math.max(vm * 0.97, Math.hypot(f.vx, f.vy) / 60); turn = Math.max(turn * 0.9, Math.abs(((c.yaw - face + Math.PI * 3) % (Math.PI * 2)) - Math.PI)); face = c.yaw; const now = [c.hip, c.waist, c.chest, c.head].flatMap((s) => [s.x, s.y]).concat(c.paws.flatMap((p) => [p.kx, p.ky, p.ax, p.ay, p.px, p.py]), [c.tail.x[9]!, c.tail.y[9]!]); if (was && t > 0.8) for (let i = 0; i < now.length; i += 2) { const j = Math.hypot(now[i]! - was[i]!, now[i + 1]! - was[i + 1]!) - vm * 2.1 - turn * 24; if (j > worst) { worst = j; who = JOINTS[i / 2]!; } } was = now; });
      expect(worst, `${name}: ${who}`).toBeLessThan(5.5); }
  });
  it.each(KINDS)("%s: mọi hành động và việc tự làm, đoạn xương không giãn, bàn chân không lún dưới đất", (kind) => {
    const own = kind === "cat" ? CAT_BODY : DOG_BODY, b = createSymbiBrain({ scale: 1, sleepSec: 30, mode: "follow", calm: false, kind, rand: seeded() }), c = createBeast(kind, seeded()); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0);
    const look = () => { for (const p of c.paws) { const [u, v, w] = p.front ? own.fore : own.hind; expect(Math.hypot(p.kx - p.jx, p.ky - p.jy, p.kz - p.jz)).toBeLessThan(u * c.s * 1.02); expect(Math.hypot(p.ax - p.kx, p.ay - p.ky, p.az - p.kz)).toBeLessThan(v * c.s * 1.02); expect(Math.hypot(p.px - p.ax, p.py - p.ay, p.pz - p.az)).toBeLessThan(w * c.s * 1.02); } };
    for (const d of SYMBI_DEMOS) { b.demo(d); for (let i = 0; i < 80; i++) { c.step(b.step(1 / 60), 1); look(); } }
    for (const w of SYMBI_WHIMS) { b.force(w); for (let i = 0; i < 130; i++) { c.step(b.step(1 / 60), 1); look(); } }
  });
  it.each(KINDS)("%s: phi nước đại có pha bay, lưng gập rồi duỗi", (kind) => {
    let air = 0, n = 0, lo = 99, hi = 0; glide(kind, (t) => [t * 900, 0], 120, 3, (c, _f, t) => { if (t < 1) return; n++; if (!c.paws.some((p) => p.down)) air++; const l = (c.chest.x - c.hip.x) / c.s; lo = Math.min(lo, l); hi = Math.max(hi, l); });
    expect(air / n).toBeGreaterThan(0.25); expect(hi - lo).toBeGreaterThan(6);
  });
  it.each(KINDS)("%s: quay đầu là xoay cả thân qua các góc trung gian, không lật gương", (kind) => {
    let was = 0, most = 0, seen = 0; glide(kind, (t) => [Math.sin(t * 2) * 150, 0], 60, 4, (c, _f, t) => { if (t > 0.5) { const d = Math.abs(((c.yaw - was + Math.PI * 3) % (Math.PI * 2)) - Math.PI); most = Math.max(most, d); if (Math.abs(Math.cos(c.yaw)) < 0.5) seen++; } was = c.yaw; });
    expect(most).toBeLessThan(0.24); expect(seen).toBeGreaterThan(8);
  });
});
