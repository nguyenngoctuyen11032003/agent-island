// Thú cưng làm con trỏ: đo thân bám con trỏ sát tới đâu, có rung không, và vẽ bảng khung hình có bóng ở điểm trỏ.
//   node scripts/symbi/tether.mjs [--src thư-mục] [--out bong] [--no-image] [--scene keo,xuong]
import { join } from "node:path";
import { args, load, LOOK, page, ROOT } from "./lib.mjs";
const { opt, flag } = args(), src = opt("src", ROOT), only = opt("scene", "");
const TRIPS = `
const X = 900, Y = 500, go = (deg: number, v: number, stop = 9) => (t: number) => [X + Math.cos(deg) * v * Math.min(t, stop), Y + Math.sin(deg) * v * Math.min(t, stop)];
export const TRIPS: any = { "re-cham": [1.6, go(0, 120)], "phai": [0.6, go(0, 900)], "xuong": [0.5, go(Math.PI / 2, 700)], "len": [0.5, go(-Math.PI / 2, 700)], "trai": [0.7, go(Math.PI, 900)], "vut": [0.9, go(0.3, 4000, 0.18)], "vut-trai": [0.9, go(Math.PI, 4000, 0.18)], "quay-dau": [1, (t: number) => [X + (t < 0.4 ? t * 900 : 360 - (t - 0.4) * 900), Y]],
  "vong": [2, (t: number) => [X + Math.cos(t * 6) * 160, Y + Math.sin(t * 6) * 120]], "dung": [1.6, go(0, 800, 0.35)], "dung-len": [1.8, go(-Math.PI / 2, 800, 0.35)], "nhay-cho": [1, (t: number) => (t < 0.3 ? [X, Y] : [X + 700, Y + 200])], "mep-tren": [1.4, (t: number) => [X + Math.max(0, t - 0.8) * 500, Math.max(8, Y - t * 1200)]], "lac-manh": [3.2, (t: number) => (t < 0.7 ? [X + Math.sin(t * 34) * 110, Y] : [X + Math.min(1, (t - 0.7) * 3) * 420, Y + 120])] };
export function run(make: any, kind: string, name: string, each: (f: any, i: number, n: number) => void, hz = 60, scale = 1) {
  let q = 11; const rand = () => (q = (q * 16807) % 2147483647) / 2147483647, [sec, at] = TRIPS[name], b = make({ scale, sleepSec: 300, mode: "follow", calm: false, kind, rand, asCursor: true }), n = Math.round(sec * hz);
  const [x0, y0] = at(0); b.room({ x: 0, y: 0, width: 6000, height: 4000 }); b.pointer(x0, y0, 0); for (let i = 0; i < hz; i++) each(b.step(1 / hz), -1, n);
  for (let i = 0; i < n; i++) { const [x, y] = at(i / hz); b.pointer(Math.round(x), Math.round(y), 2000 + (i * 1000) / hz); each(b.step(1 / hz), i, n); }
}`;
const m = await load(`export { createSymbiBrain } from "@pet/core/symbi/brain"; ${TRIPS}`, { src });
for (const kind of ["cat", "dog", "venom"]) {
  const rows = {};
  for (const name of Object.keys(m.TRIPS)) {
    const gap = [], acts = new Set(); let rough = 0, a = null, z = null;
    m.run(m.createSymbiBrain, kind, name, (f, i) => { if (i < 0) return; gap.push(Math.hypot(f.x - f.cx, f.y + 21 - f.cy)); acts.add(f.act); if (z) rough = Math.max(rough, Math.hypot(f.vx - a.vx, f.vy - a.vy) / 60); z = a; a = { vx: f.vx, vy: f.vy }; }, 60);
    gap.sort((p, q) => p - q); rows[name] = { giua: Math.round(gap[gap.length >> 1]), p95: Math.round(gap[Math.floor(gap.length * 0.95)]), xaNhat: Math.round(gap.at(-1)), doiTocDoMoiKhung: Math.round(rough), lam: [...acts].join(" ") };
  }
  console.log(kind); console.table(rows);
}
if (!flag("no-image")) await page(`
import { createPet } from "@pet/renderer/symbi/pets"; import { createSymbiBrain } from "@pet/core/symbi/brain"; import { SYMBI_NATURAL, PET_SAYS } from "@pet/core/symbi/types"; ${TRIPS}
const host = (window as any).host, W = 170, C = 10, names = Object.keys(TRIPS).filter((n) => !${JSON.stringify(only)} || ${JSON.stringify(only)}.split(",").includes(n));
(async () => { try { for (const kind of ["cat", "dog", "venom"]) {
  const c = document.createElement("canvas"); c.width = W * C; c.height = names.length * W; const g = c.getContext("2d")!; g.fillStyle = "#eaeaea"; g.fillRect(0, 0, c.width, c.height);
  names.forEach((name, row) => { let q = 7, col = 0; const pet = createPet(kind as any, 8, () => (q = (q * 16807) % 2147483647) / 2147483647);
    run(createSymbiBrain, kind, name, (f, i, n) => { pet.step(f, 1); if (i < 0 || i < Math.floor((col * n) / C)) return;
      g.save(); g.beginPath(); g.rect(col * W, row * W, W, W); g.clip(); g.translate(col * W + W / 2 - f.cx, row * W + W / 2 - f.cy); pet.draw(g, { energy: SYMBI_NATURAL[kind as "cat"], scale: 1, say: PET_SAYS[kind as "cat"].vi, dpr: 1 } as any);
      for (const [r, a] of [[7.5, 0.1], [6, 0.18], [4.5, 0.32]]) { g.beginPath(); g.arc(f.cx, f.cy, r!, 0, 7); g.fillStyle = "rgba(60,60,58," + a + ")"; g.fill(); } g.restore(); if (!col) { g.fillStyle = "#c33"; g.font = "12px Segoe UI"; g.fillText(name, 4, row * W + 14); } col++; });
  });
  await host.out(kind + ".png", c.toDataURL()); } host.done(""); } catch (e: any) { host.done(String(e?.stack ?? e)); } })();
`, { outDir: join(LOOK, opt("out", "bong")), src });
