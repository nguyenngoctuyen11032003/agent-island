// Bảng khung hình của thú cưng: mỗi hành động một hàng, đủ hướng đi và chạy, trên nền sáng, tối, rối.
//   node scripts/symbi/sheet.mjs [--kind cat] [--scene di,cuon] [--bg sang,toi,roi] [--size 100] [--dpr 1] [--zoom 1] [--cols 12] [--cell 150] [--src thư-mục-mã-khác] [--out tên] [--arrow 0]: mũi tên cho thấy con trỏ ở đâu
import { join } from "node:path";
import { args, LOOK, page, ROOT } from "./lib.mjs";
const { opt } = args(), o = { kinds: opt("kind", "cat,dog,venom").split(","), scenes: opt("scene", "").split(",").filter(Boolean), bgs: opt("bg", "sang,toi,roi").split(","), size: Number(opt("size", "100")) / 100, dpr: Number(opt("dpr", "1")), zoom: Number(opt("zoom", "1")), cols: Number(opt("cols", "12")), cell: Number(opt("cell", "150")), rows: Number(opt("rows", "8")), energy: opt("energy", ""), hz: Number(opt("hz", "60")), arrow: opt("arrow", "1") === "1" };
const tweak = opt("tweak", ""); // mã chạy trước khi vẽ, để so tỉ lệ: --tweak "CAT_BODY.head = 11"
const src = opt("src", ROOT), outDir = join(LOOK, opt("out", "sheet"));
await page(`
import { createPet } from "@pet/renderer/symbi/pets"; import { createSymbiBrain } from "@pet/core/symbi/brain"; import { SCENES, play } from "./scenes"; import { SYMBI_NATURAL, PET_SAYS } from "@pet/core/symbi/types";
${tweak ? `import { CAT_BODY } from "@pet/core/symbi/cat-body"; import { DOG_BODY } from "@pet/core/symbi/dog-body"; ${tweak};` : ""}
const o = ${JSON.stringify(o)}, host = (window as any).host, W = o.cell, D = o.dpr * o.zoom;
const busy = (() => { const c = document.createElement("canvas"); c.width = c.height = W * D; const g = c.getContext("2d")!; g.scale(D, D); let q = 5; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 26; i++) { g.fillStyle = "hsl(" + r() * 360 + " 55% " + (20 + r() * 65) + "%)"; g.fillRect(r() * W - 20, r() * W - 20, 20 + r() * 60, 10 + r() * 50); } g.font = "11px Segoe UI"; for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? "#fff" : "#111"; g.fillText("const thu = cung(" + i + "); // nền rối", 2, 12 + i * 17); } return c; })();
const BG: Record<string, string> = { sang: "#f4f5f7", toi: "#14161b" };
(async () => { try {
  for (const kind of o.kinds) {
    const list = SCENES.filter((s) => !o.scenes.length || o.scenes.some((x) => s.name === x || s.group === x || (!SCENES.some((y) => y.name === x) && s.name.startsWith(x))));
    for (let at = 0, page = 1; at < list.length; at += o.rows, page++) {
      const part = list.slice(at, at + o.rows), sheets = o.bgs.map(() => { const c = document.createElement("canvas"); c.width = o.cols * W * D; c.height = part.length * (W + 16) * D; return c; });
      part.forEach((s, row) => {
        const pet = createPet(kind as any, 8, (() => { let q = 7; return () => (q = (q * 16807) % 2147483647) / 2147483647; })());
        let col = 0;
        play(s, createSymbiBrain as any, (f) => pet.step(f, o.size), (i, n, f) => {
          if (i < Math.floor((col * n) / o.cols)) return; const cx = f.x, cy = f.y - 6 * o.size;
          sheets.forEach((c, k) => { const g = c.getContext("2d")!; g.setTransform(D, 0, 0, D, col * W * D, row * (W + 16) * D); g.save(); g.beginPath(); g.rect(0, 0, W, W); g.clip(); const bg = o.bgs[k]!; if (BG[bg]) { g.fillStyle = BG[bg]!; g.fillRect(0, 0, W, W); } else g.drawImage(busy, 0, 0, W, W);
            g.translate(W / 2 - cx, W * 0.55 - cy); pet.draw(g, { energy: (o.energy || SYMBI_NATURAL[kind as "cat"]) as any, scale: o.size, say: PET_SAYS[kind as "cat"].vi, dpr: D } as any); if (o.arrow) { g.translate(f.cx, f.cy); g.beginPath(); for (const [x, y] of [[0, 0], [0, 16], [3.7, 12.5], [6.2, 18], [8.6, 17], [6.2, 11.6], [11, 11.2]]) g.lineTo(x!, y!); g.closePath(); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = "#000"; g.lineWidth = 1; g.stroke(); } g.restore();
            if (col === 0) { g.fillStyle = "#c33"; g.font = "11px Segoe UI"; g.fillText(kind + " " + s.name, 4, W + 12); } });
          col++;
        }, o.hz, kind, o.size);
      });
      for (let k = 0; k < sheets.length; k++) await host.out(kind + "-" + page + "-" + o.bgs[k] + ".png", sheets[k]!.toDataURL());
    }
  }
  host.done("");
} catch (e: any) { host.done(String(e?.stack ?? e)); } })();
`, { outDir, src });
console.log(outDir);
