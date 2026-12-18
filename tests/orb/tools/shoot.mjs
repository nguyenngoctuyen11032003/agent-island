#!/usr/bin/env node
// Chụp Orb ở mọi trạng thái trong app ĐÃ BUILD (dist/), môi trường cô lập (scripts/visual/lib.mjs). Xem ảnh bằng Read.
//   node tests/orb/tools/shoot.mjs --out <thư mục> [--bg dark|light|mid] [--dpr 2] [--motion full|reduced] [--lang vi] [--states rest,att1,...]
// Cách lái: sự kiện cửa sổ `ai:smart-preview` (chỉ đổi cách VẼ trong cửa sổ island; xem src/renderer/orb/smart.ts).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { decodePng, encodePng } from "../../../scripts/visual/png.mjs";
import { launchApp, pageClient, sleep, waitFor } from "../../../scripts/visual/lib.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const OUT = resolve(opt("out", "orb-shots"));
const BG = opt("bg", "mid");
const DPR = Number(opt("dpr", "2"));
const MOTION = opt("motion", "full");
const LANG = opt("lang", "vi");
const BGS = { dark: "#101114", mid: "#3a3d46", light: "#e9eaee", white: "#ffffff" };
const STATES = {
  rest: { mode: "orb", assistant: "idle", level: 0, attention: 0 },
  att1: { mode: "orb", attention: 1 }, att2: { mode: "orb", attention: 2 }, att3: { mode: "orb", attention: 3 }, att4: { mode: "orb", attention: 4 },
  listen0: { mode: "orb", assistant: "listening", level: 0.05, attention: 0 }, listen5: { mode: "orb", assistant: "listening", level: 0.5, attention: 0 }, listen9: { mode: "orb", assistant: "listening", level: 0.95, attention: 0 },
  speak: { mode: "orb", assistant: "speaking", level: 0.5, attention: 0 },
  think: { mode: "orb", assistant: "thinking", level: 0, attention: 0 },
};
const want = opt("states", Object.keys(STATES).join(",")).split(",");

const prev = (c, d) => c.eval(`window.dispatchEvent(new CustomEvent("ai:smart-preview", { detail: ${JSON.stringify(d)} })); true`);

async function shoot(c, file) {
  await c.send("Emulation.setDeviceMetricsOverride", { width: 104, height: 104, deviceScaleFactor: DPR, mobile: false });
  const shot = await c.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  await c.send("Emulation.clearDeviceMetricsOverride");
  const buf = Buffer.from(shot.data, "base64");
  writeFileSync(join(OUT, file), buf);
  return decodePng(buf);
}

function sheet(imgs, cols, pad, bg) {
  const w = imgs[0].width, h = imgs[0].height, rows = Math.ceil(imgs.length / cols);
  const W = cols * (w + pad) + pad, H = rows * (h + pad) + pad;
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = bg[0]; data[i * 4 + 1] = bg[1]; data[i * 4 + 2] = bg[2]; data[i * 4 + 3] = 255; }
  imgs.forEach((im, k) => {
    const ox = pad + (k % cols) * (w + pad), oy = pad + Math.floor(k / cols) * (h + pad);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4, d = ((oy + y) * W + ox + x) * 4, a = im.data[s + 3] / 255;
      for (let ch = 0; ch < 3; ch++) data[d + ch] = Math.round(im.data[s + ch] * a + data[d + ch] * (1 - a));
    }
  });
  return { width: W, height: H, data };
}

mkdirSync(OUT, { recursive: true });
const app = await launchApp({ language: LANG, config: { motion: MOTION } });
const c = await pageClient(app, /index\.html/);
try {
  await waitFor(c, "!!document.querySelector('.island')", 20_000, "island hiện ra");
  await c.eval(`(() => { const s = document.createElement('style'); s.id='__bg'; s.textContent = 'html,body{background:${BGS[BG] ?? BG}!important}'; document.head.appendChild(s); })()`);
  await prev(c, STATES.rest);
  await waitFor(c, "!!document.querySelector('.sorb-root[data-shown=\"true\"]')", 8_000, "orb hiện ra");
  await sleep(700);
  const imgs = [], names = [];
  for (const name of want) {
    const st = STATES[name];
    if (!st) continue;
    await prev(c, st);
    await sleep(name.startsWith("att") || name === "speak" || name === "think" ? 900 : 450);
    imgs.push(await shoot(c, `${name}.png`)); names.push(name);
    if (name === "speak") { for (const ms of [170, 190, 230]) { await sleep(ms); imgs.push(await shoot(c, `${name}-t${ms}.png`)); names.push(`${name}-t${ms}`); } }
    console.log("chụp", name);
  }
  const bgc = BG === "light" ? [233, 234, 238] : BG === "dark" ? [16, 17, 20] : BG === "white" ? [255, 255, 255] : [58, 61, 70];
  writeFileSync(join(OUT, `sheet-${BG}-${DPR}x-${MOTION}.png`), encodePng(sheet(imgs, 5, 6, bgc)));
  console.log("xong:", join(OUT, `sheet-${BG}-${DPR}x-${MOTION}.png`), names.join(","));
} finally {
  c.close();
  await app.close();
}
