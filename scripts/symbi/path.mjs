// Quỹ đạo và tính nết: con trỏ đi thế nào, thân ba loài đi theo ra sao. In số đo, vẽ biểu đồ ra ảnh.
//   node scripts/symbi/path.mjs [--src thư-mục] [--out nao] [--no-image]
import { join } from "node:path";
import { args, load, LOOK, page, ROOT } from "./lib.mjs";
const { opt, flag } = args(), src = opt("src", ROOT);
const CODE = `export { createSymbiBrain } from "@pet/core/symbi/brain"; export { probe, table, TRIPS, trip } from "./path-lab";`;
const m = await load(CODE, { src });
console.table(m.table(m.createSymbiBrain));
if (!flag("no-image")) await page(`
import { createSymbiBrain } from "@pet/core/symbi/brain"; import { TRIPS, trip } from "./path-lab";
const host = (window as any).host, D = 2, W = 400, H = 210, V = 90, KINDS = ["cat", "dog", "venom"], NAMES: any = { cat: "Mèo", dog: "Chó", venom: "Umbra" }, INK: any = { cat: "#2a78d6", dog: "#eb6834", venom: "#4a3aa7" };
(async () => { try {
  const c = document.createElement("canvas"); c.width = (90 + W * 3) * D; c.height = TRIPS.length * (H + V + 26) * D + 40; const g = c.getContext("2d")!; g.scale(D, D); g.fillStyle = "#fcfcfb"; g.fillRect(0, 0, c.width, c.height); g.font = "11px Segoe UI";
  TRIPS.forEach((t: any, row: number) => KINDS.forEach((k, col) => {
    const r = trip(createSymbiBrain as any, k, t, 60, 11), x0 = 80 + col * W, y0 = 20 + row * (H + V + 26); let lx = 1e9, hx = -1e9, ly = 1e9, hy = -1e9; for (const p of r) { lx = Math.min(lx, p.x, p.cx); hx = Math.max(hx, p.x, p.cx); ly = Math.min(ly, p.y, p.cy); hy = Math.max(hy, p.y, p.cy); }
    const z = Math.min((W - 40) / (hx - lx + 1), (H - 30) / (hy - ly + 1), 1.6), X = (v: number) => x0 + 14 + (v - lx) * z, Y = (v: number) => y0 + 14 + (v - ly) * z;
    g.fillStyle = "#52514e"; if (!col) { g.save(); g.translate(14, y0 + 100); g.fillText(t.name, 0, 0); g.restore(); } g.fillStyle = "#0b0b0b"; if (!row) g.fillText(NAMES[k], x0 + 14, 14);
    g.strokeStyle = "#b9b8b2"; g.lineWidth = 1.2; g.beginPath(); r.forEach((p: any, i: number) => g[i ? "lineTo" : "moveTo"](X(p.cx), Y(p.cy))); g.stroke();
    g.strokeStyle = INK[k]; g.lineWidth = 2; g.beginPath(); r.forEach((p: any, i: number) => g[i ? "lineTo" : "moveTo"](X(p.x), Y(p.y))); g.stroke();
    g.fillStyle = INK[k]; r.forEach((p: any, i: number) => { if (i % 6 === 0) { g.beginPath(); g.arc(X(p.x), Y(p.y), 2.2, 0, 7); g.fill(); } });
    // tốc độ theo thời gian: xám là con trỏ, màu là thân
    const top = Math.max(200, ...r.map((p: any) => p.v), ...r.map((p: any) => Math.min(p.cv, 2500))), y1 = y0 + H + V - 8, T = (i: number) => x0 + 14 + (i / r.length) * (W - 40); g.strokeStyle = "#e4e3de"; g.lineWidth = 1; g.beginPath(); g.moveTo(x0 + 14, y1); g.lineTo(x0 + W - 26, y1); g.stroke();
    for (const [f, col2, w] of [["cv", "#b9b8b2", 1], ["v", INK[k], 1.6]] as any) { g.strokeStyle = col2; g.lineWidth = w; g.beginPath(); r.forEach((p: any, i: number) => g[i ? "lineTo" : "moveTo"](T(i), y1 - (Math.min(p[f], top) / top) * (V - 22))); g.stroke(); }
    g.strokeStyle = "#1baf7a"; g.lineWidth = 1; g.beginPath(); r.forEach((p: any, i: number) => g[i ? "lineTo" : "moveTo"](T(i), y1 - p.heed * (V - 22))); g.stroke();
    g.fillStyle = "#898781"; g.fillText(Math.round(top) + " px/s", x0 + 16, y1 - V + 18); if (!row && !col) g.fillText("xám: con trỏ   xanh lá: để ý (0..1)", x0 + 90, 14);
  }));
  await host.out("quy-dao.png", c.toDataURL()); host.done("");
} catch (e: any) { host.done(String(e?.stack ?? e)); } })();
`, { outDir: join(LOOK, opt("out", "nao")), src });
