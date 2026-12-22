#!/usr/bin/env node
// Đo màu/vệt nhòe lem ra NGOÀI viền island (cửa sổ trong suốt): mọi điểm ảnh ngoài hình bo góc phải gần như trong suốt hoặc trung tính (bóng xám, lan ≤ 20 px).
//   npm run build && node scripts/visual/bleed-probe.mjs [--theme glass]
// Chụp nền trong suốt, bỏ qua dải 1 px khử răng cưa ở mép; báo alpha lớn nhất, độ ám màu lớn nhất (max−min kênh, đã nhân alpha) và khoảng lan.
import { launchApp, pageClient, postJson, sleep, waitFor } from "./lib.mjs";
import * as png from "./png.mjs";
const decode = png.decodePng ?? png.decode ?? png.readPng;
const ti = process.argv.indexOf("--theme"), theme = ti > 0 ? process.argv[ti + 1] : null;
const app = await launchApp({ config: { motion: "full", staleSec: 3600, ...(theme ? { theme } : {}) } });
let bad = 0;
try {
  const c = await pageClient(app, /index\.html/);
  await waitFor(c, "!!document.querySelector('.island')", 20000, "island");
  await c.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const ev = (id, p, ago) => postJson(app.port, app.token, "/event", { v: 1, ts: Date.now() - ago, env: { entrypoint: "cli" }, payload: { session_id: id, cwd: "C:\\work\\" + id, ...p } });
  await ev("web-app", { hook_event_name: "SessionStart", source: "startup" }, 300000); await ev("web-app", { hook_event_name: "UserPromptSubmit", prompt: "x" }, 200000);
  await sleep(1500);
  const probe = async (name) => {
    const rect = async () => c.eval("(() => { const e = document.querySelector('.island'), b = e.getBoundingClientRect(), s = getComputedStyle(e); return JSON.stringify({ x: b.x, y: b.y, w: b.width, h: b.height, rad: ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => parseFloat(s['border' + k + 'Radius'])), W: innerWidth, H: innerHeight, dpr: devicePixelRatio }); })()");
    // Khung phải đứng yên trước VÀ sau khi chụp, nếu không vị trí viền không khớp ảnh.
    let r, data;
    for (let i = 0; i < 12; i++) { const a = await rect(); await sleep(150); ({ data } = await c.send("Page.captureScreenshot", { format: "png" })); if (a === (await rect())) { r = JSON.parse(a); break; } await sleep(300); }
    if (!r) { bad++; console.log(`KHÔNG ĐO ĐƯỢC ${name}: khung không đứng yên`); return; }
    const im = decode(Buffer.from(data, "base64")), px = im.data ?? im.pixels ?? im.rgba, W = im.width, k = W / r.W;
    let maxA = 0, tint = 0, reach = 0, n = 0;
    for (let y = 0; y < im.height; y++) for (let x = 0; x < W; x++) {
      const X = (x + 0.5) / k - r.x, Y = (y + 0.5) / k - r.y;
      const rad = Math.min(r.h / 2, r.rad[Y < r.h / 2 ? (X < r.w / 2 ? 0 : 1) : X < r.w / 2 ? 3 : 2]);
      const dx = Math.max(rad - X, X - (r.w - rad), 0), dy = Math.max(rad - Y, Y - (r.h - rad), 0);
      const d = dx > 0 && dy > 0 ? Math.hypot(dx, dy) - rad : Math.max(-X, X - r.w, -Y, Y - r.h);
      if (d < 1.5) continue;
      const i = (y * W + x) * 4, a = px[i + 3]; if (a < 3) continue;
      const t = (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2])) * a / 255;
      n++; maxA = Math.max(maxA, a); tint = Math.max(tint, t); reach = Math.max(reach, d);
    }
    const ok = tint <= 4 && reach <= 20; if (!ok) bad++;
    console.log(`${ok ? "ĐẠT " : "LEM "} ${name.padEnd(12)} alpha ngoài viền ≤ ${(maxA / 2.55).toFixed(0)}%, ám màu ≤ ${tint.toFixed(1)}/255, lan ${reach.toFixed(0)} px, ${n} điểm`);
  };
  await probe("viên thuốc");
  await c.eval("document.querySelector('.island button, .island .notice').click(); setTimeout(() => document.querySelector('.dock [data-dock-id=pin]')?.click(), 60)");
  await waitFor(c, "!!document.querySelector('.dock')", 8000, "khung bung"); await sleep(1000); await probe("home");
  for (const id of ["agents", "timer", "system", "assistant"]) { await c.eval(`window.island.invoke("open:tab", "${id}").then(() => 1, () => 0)`); await sleep(1000); await probe(id); }
  await c.eval("document.querySelector('.aix-compose textarea, .glow-field textarea, .glow-field input')?.focus()"); await sleep(600); await probe("ô nhập sáng");
  await c.eval("document.activeElement?.blur(); document.querySelector('.dock [data-dock-id=pin]')?.click()");
  await c.eval("document.querySelector('.expanded')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  if (await waitFor(c, "!document.querySelector('.dock')", 6000, "thu lại").then(() => true, () => false)) { await sleep(700); await probe("sau khi thu"); } else console.log("(bỏ qua phép đo sau khi thu: khung chưa thu lại)");
} finally { await app.close(); }
process.exit(bad ? 1 : 0);
