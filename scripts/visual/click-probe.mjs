// Kiểm bấm được và không treo: mở từng tab trong app cô lập, mọi nút đang hiện phải là phần tử trên cùng tại tâm của nó;
// ghi khoảng dừng khung hình dài nhất khi đổi tab. Chỉ dò vị trí (elementFromPoint), không bấm nút có tác dụng thật.
import { launchApp, pageClient, sleep, waitFor } from "./lib.mjs";
const app = await launchApp({ config: { motion: "full" } });
let bad = 0;
try {
  const c = await pageClient(app, /index\.html/);
  await waitFor(c, "!!document.querySelector('.island')", 20000, "island");
  await c.eval(`window.island.invoke("settings:set", { modules: { controls: true, calendar: true, notifications: true, inbox: true, lyrics: true, study: true, media: true, clipboard: true }, features: { clip: { enabled: true }, la: { enabled: false }, quick: { enabled: ["units", "clocks"] } } }).then(() => 1)`);
  await sleep(1500);
  await c.eval("document.querySelector('.island button').click(); setTimeout(() => document.querySelector('.dock [data-dock-id=pin]')?.click(), 60)");
  await waitFor(c, "!!document.querySelector('.dock')", 8000, "khung bung");
  await sleep(1500);
  const ids = JSON.parse(await c.eval("JSON.stringify([...document.querySelectorAll('.dock-track [data-dock-id]')].map((b) => b.dataset.dockId))"));
  const scan = `(() => { const out = []; let n = 0;
    for (const b of document.querySelectorAll('.island button, .island input:not([type=file]), .island select, .island textarea, .island summary')) {
      if (b.disabled || !b.checkVisibility() || b.closest('.hide-btn') || b.closest('[style*="display: none"]')) continue;
      b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue; n++;
      const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const f = document.querySelector('.island').getBoundingClientRect();
      const ok = e && (b.contains(e) || e.closest('label')?.contains(b));
      if (!ok || r.right > f.right + 1 || r.left < f.left - 1) out.push((b.className || b.tagName) + ' "' + (b.getAttribute('aria-label') || b.textContent || '').slice(0, 30) + '" <- ' + (e ? e.className?.baseVal ?? e.className : 'ngoài khung'));
    } return JSON.stringify({ n, out }); })()`;
  const visit = async (name, action) => {
    await c.eval(`window.__g = 0; (() => { let p = performance.now(); const end = p + 900; const l = (t) => { window.__g = Math.max(window.__g, t - p); p = t; if (t < end) requestAnimationFrame(l); }; requestAnimationFrame((t) => { p = t; requestAnimationFrame(l); }); })()`);
    await c.eval(action);
    await sleep(1100);
    const gap = Math.round(await c.eval("window.__g"));
    const { n, out } = JSON.parse(await c.eval(scan));
    const size = await c.eval("(() => { const r = document.querySelector('.island').getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); })()");
    if (out.length || gap > 250) bad++;
    console.log(`${name.padEnd(14)} ${size.padEnd(9)} ${String(n).padStart(3)} nút, che/khuất ${out.length}, dừng khung dài nhất ${gap} ms${out.length ? "\n    " + out.join("\n    ") : ""}`);
  };
  await visit("home", "1");
  for (const id of ids) {
    if (!(await c.eval(`!!document.querySelector('.dock [data-dock-id="${id}"]')`))) { console.log(`${id}: nút đã tự ẩn (không còn nội dung)`); continue; }
    await visit(id, `document.querySelector('.dock [data-dock-id="${id}"]').click()`);
    if (await c.eval("!!document.querySelector('.vhead-slot .seg')")) await visit(`${id} (ngăn 2)`, "document.querySelector('.vhead-slot .seg button:not(.on)').click()");
  }
  // Đổi tab dồn dập: giao diện phải còn trả lời và đúng tab cuối.
  await c.eval(`(async () => { const b = [...document.querySelectorAll('.dock-track .dock-btn')]; for (let i = 0; i < 60; i++) { b[i % b.length].click(); await new Promise((r) => setTimeout(r, 25)); } })()`);
  await sleep(600);
  if (!(await c.eval("!!document.querySelector('.dock [data-dock-id=notes]')"))) console.log("DOCK MẤT:", (await c.eval("document.querySelector('.island')?.outerHTML.slice(0, 900)")));
  await visit("sau 60 lần đổi", `(document.querySelector('.dock [data-dock-id=notes].on') || document.querySelector('.dock [data-dock-id=notes]').click())`);
  if (!(await c.eval("!!document.querySelector('.nte-panel')"))) { bad++; console.log("KHÔNG mở được Ghi chú sau khi đổi dồn dập"); }
} finally { await app.close(); }
console.log(bad ? `${bad} mục cần xem` : "Đạt"); process.exit(bad ? 1 : 0);
