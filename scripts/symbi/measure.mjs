// Đo chuyển động bằng số, không cần cửa sổ: độ trượt chân, bước nhảy lớn nhất của khớp giữa hai khung, giá một khung.
//   node scripts/symbi/measure.mjs [--src thư-mục] [--out tệp.json]
import { writeFileSync } from "node:fs";
import { args, load, ROOT } from "./lib.mjs";
const { opt } = args(), src = opt("src", ROOT);
const m = await load(`export { createSymbiBrain } from "@pet/core/symbi/brain"; export { createPet } from "@pet/renderer/symbi/pets"; export { createBeast } from "@pet/core/symbi/beast"; export { createVenomPet } from "@pet/core/symbi/venom-pet"; export { SCENES, play } from "./scenes";`, { src });
const seeded = () => { let r = 7; return () => (r = (r * 16807) % 2147483647) / 2147483647; }, body = (k) => (k === "venom" ? m.createVenomPet(8, seeded()) : m.createBeast(k, seeded()));
const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : 0; }, r2 = (v) => Math.round(v * 100) / 100, res = { slip: {}, jump: {} };

/** trượt: quãng bàn chân dời trên mặt đất trong lúc chống. Bản mới có cờ down; bản cũ thì coi là chống khi bàn chân ở sát mức thấp nhất của chu kỳ */
for (const kind of ["cat", "dog"]) for (const v of [60, 150, 300, 600, 1100]) {
  const c = body(kind), rows = [];
  m.play({ name: "", group: "", pre: v < 300 ? 5 : 1.5, sec: 2.5, path: (t) => [2000 + v * t, 1500] }, m.createSymbiBrain, (f) => c.step(f, 1), (_i, _n, f) => rows.push({ x: f.x, p: c.paws.map((p) => [p.px, p.py, p.down]) }), 120, kind);
  const per = [], ratio = []; let air = 0;
  for (let k = 0; k < 4; k++) {
    const low = Math.max(...rows.map((r) => r.p[k][1])); let from = null, moved = 0;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1].p[k], b = rows[i].p[k], down = b[2] === undefined ? a[1] > low - 0.35 && b[1] > low - 0.35 : a[2] && b[2];
      if (down) { const d = Math.abs(b[0] - a[0]); moved = (from === null ? 0 : moved) + d; from ??= i; ratio.push(d / Math.max(1e-6, Math.abs(rows[i].x - rows[i - 1].x))); } else if (from !== null) { per.push(moved); from = null; }
    }
  }
  if (rows[0].p[0][2] !== undefined) air = rows.filter((r) => r.p.every((p) => !p[2])).length / rows.length;
  (res.slip[kind] ??= {})[v] = { tiLe: r2(ratio.reduce((a, b) => a + b, 0) / (ratio.length || 1)), pxMoiBuoc: r2(per.length ? Math.max(...per) : 0), phaBay: r2(air), soBuoc: per.length };
}
/** nhảy: đoạn dời lớn nhất của từng khớp so với thân giữa hai khung 60 khung/giây */
for (const kind of ["cat", "dog", "venom"]) for (const s of m.SCENES) {
  const c = body(kind); let was = null, worst = 0, who = "";
  m.play(s, m.createSymbiBrain, (f) => c.step(f, 1), (_i, _n, f) => {
    const p = kind === "venom" ? { dau: [c.hx, c.hy], than: [c.x, c.y], ...Object.fromEntries(c.arms.flatMap((a, i) => [[`tua${i}giua`, [a.px[8], a.py[8]]], [`tua${i}ngon`, [a.px[15], a.py[15]]]])) }
      : { dau: [c.head.x, c.head.y], nguc: [c.chest.x, c.chest.y], hong: [c.hip.x, c.hip.y], duoi: [c.tail.x[9], c.tail.y[9]], ...Object.fromEntries(c.paws.flatMap((p, i) => [[`chan${i}`, [p.px, p.py]], [`goi${i}`, [p.kx, p.ky]]])) };
    const now = Object.fromEntries(Object.entries(p).map(([k, [x, y]]) => [k, [x - f.x, y - f.y]]));
    if (was) for (const k in now) { const d = Math.hypot(now[k][0] - was[k][0], now[k][1] - was[k][1]); if (d > worst) { worst = d; who = k; } } was = now;
  }, 60, kind);
  (res.jump[kind] ??= {})[s.name] = [r2(worst), who];
}
console.log("trượt", JSON.stringify(res.slip)); for (const k in res.jump) console.log("nhảy", k, Object.entries(res.jump[k]).map(([n, [d, w]]) => `${n} ${d} ${w}`).join(" | "));
if (opt("out", "")) writeFileSync(opt("out", ""), JSON.stringify(res, null, 1));
