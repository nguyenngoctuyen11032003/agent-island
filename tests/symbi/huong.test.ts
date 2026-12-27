// Chủ dự án báo: chuột đi từ phải sang trái, từ dưới lên trên mà bấm thì con vật chạy sang bên kia rồi mới vỗ; gõ phím thì nó to nhỏ.
import { describe, expect, it } from "vitest";
import { createBeast, type BeastKind } from "../../src/core/symbi/beast";
import { BRAIN, createSymbiBrain } from "../../src/core/symbi/brain";
import { createVenomPet } from "../../src/core/symbi/venom-pet";
import { SYMBI_KINDS, type SymbiFrame, type SymbiKind } from "../../src/core/symbi/types";

const BEASTS = ["cat", "dog"] as const, NAMES = ["phải", "phải xuống", "xuống", "trái xuống", "trái", "trái lên", "lên", "phải lên"], MODES = ["thường", "có chữ", "gõ phím", "làm việc lâu"] as const;
const seeded = (q: number) => () => (q = (q * 16807) % 2147483647) / 2147483647, FEET = BRAIN.feet;
function hand(kind: SymbiKind, seed: number, x = 1280, y = 720) {
  const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, rand: seeded(seed) }); b.room({ x: 0, y: 0, width: 2560, height: 1440 }); b.pointer(x, y, 0); let t = 0;
  const go = (s: number, each?: (f: SymbiFrame) => void) => { for (let i = 0; i < Math.round(s * 60); i++) { t += 1000 / 60; const f = b.step(1 / 60); each?.(f); } };
  const move = (s: number, dx: number, dy: number, each?: (f: SymbiFrame) => void) => { const x0 = b.frame.cx, y0 = b.frame.cy, n = Math.round(s * 60); for (let i = 1; i <= n; i++) { const e = (i / n) ** 2 * (3 - (2 * i) / n); b.pointer(Math.round(x0 + dx * e), Math.round(y0 + dy * e), t); go(1 / 60, each); } };
  return { b, go, move, click() { b.button("left", true); b.button("left", false); } };
}
/** đưa chuột 0,45 giây theo hướng d rồi bấm sau `wait` giây */
function tap(kind: SymbiKind, d: number, mode: (typeof MODES)[number], wait: number, seed: number) {
  const h = hand(kind, seed), ux = Math.cos((d * Math.PI) / 4), uy = Math.sin((d * Math.PI) / 4); h.go(1.2);
  if (mode === "làm việc lâu") for (let i = 0; i < 12; i++) { h.move(0.9, i % 2 ? -200 : 200, 0); h.go(0.8); } else if (mode !== "thường") h.b.shape(mode === "có chữ" ? "text" : "hidden");
  h.move(0.45, ux * 340, uy * 340); h.go(wait); const { cx, cy } = h.b.frame; h.click(); let hit = 9, k = 0, past = -99, path = 0, { x, y } = h.b.frame;
  h.go(1.2, (f) => { k++; if (f.hits.length && hit > 8) hit = k / 60; past = Math.max(past, (f.x - cx) * ux + (f.y + FEET - cy) * uy); path += Math.hypot(f.x - x, f.y - y); x = f.x; y = f.y; });
  return { hit, past, path, dx: x - cx, dy: y + FEET - cy };
}

describe("chuột tới từ hướng nào cũng vỗ ngay tại chỗ", () => {
  for (const kind of BEASTS) it.each(MODES)(`${kind}, %s: vỗ trong 0,1 giây, không chạy vượt sang bên kia con trỏ`, (mode) => {
    for (let d = 0; d < 8; d++) for (const wait of [0, 0.05, 0.2, 0.6]) { const r = tap(kind, d, mode, wait, 3 + d), at = `${NAMES[d]}, bấm sau ${wait}s`; expect(r.hit, at).toBeLessThanOrEqual(0.1); expect(r.past, at).toBeLessThan(4); expect(r.path, at).toBeLessThan(75); }
  });
  it.each(BEASTS)("%s: bên trái và bên phải là ảnh gương của nhau", (kind) => {
    for (const mode of MODES) for (const [a, b] of [[0, 4], [1, 3], [7, 5]] as const) { const p = tap(kind, a, mode, 0.3, 5), q = tap(kind, b, mode, 0.3, 5), at = `${mode}: ${NAMES[a]} và ${NAMES[b]}`; expect(Math.abs(p.dx + q.dx), at).toBeLessThan(12); expect(Math.abs(p.dy - q.dy), at).toBeLessThan(12); }
  });
  it.each(BEASTS)("%s: đang chạy theo mà bấm giữa đường cũng không vượt lên trước", (kind) => {
    for (let d = 0; d < 8; d++) { const h = hand(kind, 9), ux = Math.cos((d * Math.PI) / 4), uy = Math.sin((d * Math.PI) / 4); h.go(1.2); let k = 0, past = -99; h.move(1.2, ux * 600, uy * 600, (f) => { if (++k % 18 === 0) h.click(); if (k > 30) past = Math.max(past, (f.x - f.cx) * ux + (f.y + FEET - f.cy) * uy); }); expect(past, NAMES[d]).toBeLessThan(4); }
  });
});

describe("giữ nguyên cỡ đã chỉnh", () => {
  /** kéo dài xương đùi khi thân nghiêng thì không tính: đo bán kính đầu, thứ không đổi theo dáng */
  const head = (kind: BeastKind, mode: string) => { const h = hand(kind, 4), c = createBeast(kind, seeded(4)); let lo = 99, hi = 0; const see = (f: SymbiFrame) => { c.step(f, 1); lo = Math.min(lo, c.head.r); hi = Math.max(hi, c.head.r); };
    h.go(1, see); if (mode === "text" || mode === "hidden") h.b.shape(mode); if (mode === "menu") { h.b.button("right", true); h.b.button("right", false); } h.go(1.5, see); h.move(0.5, -300, 0, see); h.b.shape("arrow"); h.click(); h.go(1.5, see); if (mode === "work") for (let i = 0; i < 12; i++) { h.move(0.9, i % 2 ? -200 : 200, 0, see); h.go(0.8, see); } h.b.alive(false); h.go(0.6, see); h.b.alive(true); h.go(0.6, see); return hi / lo; };
  it.each(BEASTS)("%s: gõ phím, có chữ, mở menu, làm việc lâu, hiện ra và tan đi đều một cỡ", (kind) => { for (const mode of ["text", "hidden", "menu", "work"]) expect(head(kind, mode), mode).toBeLessThan(1.001); });
  it("venom: gõ phím, rê qua chữ thì thân và đầu không lún xuống, không nhỏ đi", () => {
    const tall = (shape: "arrow" | "text" | "hidden") => { const h = hand("venom", 4), c = createVenomPet(8, seeded(4)); let sum = 0, n = 0, s = 0; h.go(1, (f) => c.step(f, 1)); h.b.shape(shape); h.go(3, (f) => { c.step(f, 1); if (++n > 90) { sum += c.ground - c.hy; s = Math.max(s, Math.abs(c.s - 1)); } }); expect(s).toBe(0); return sum / (n - 90); };
    const usual = tall("arrow"); for (const shape of ["text", "hidden"] as const) expect(Math.abs(tall(shape) - usual), shape).toBeLessThan(2);
  });
  it.each(SYMBI_KINDS)("%s: khung của não không còn số nào bảo thu nhỏ", (kind) => { const h = hand(kind, 4); h.b.shape("text"); h.go(2); expect(h.b.frame).not.toHaveProperty("small"); });
});
