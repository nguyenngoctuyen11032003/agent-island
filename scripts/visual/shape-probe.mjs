// Đo phần island bị Windows cắt (setShape) trong lúc bung/thu: mỗi khung hình, khung nhìn thấy có nằm trong vùng hình dạng không.
import { Cdp, freePort, httpGet, launchApp, pageClient, postJson, sleep, waitFor } from "./lib.mjs";
const inspect = await freePort();
const app = await launchApp({ config: { motion: "full", collapseSec: 1, staleSec: 3600 }, extraArgs: [`--inspect=${inspect}`] });
try {
  const main = await Cdp.connect(JSON.parse(await httpGet(inspect, "/json/list"))[0].webSocketDebuggerUrl);
  const c = await pageClient(app, /index\.html/);
  await waitFor(c, "!!document.querySelector('.island')", 20000, "island");
  await main.send("Runtime.evaluate", { includeCommandLineAPI: true, expression: `(() => { const { BrowserWindow } = require('electron'); const w = BrowserWindow.getAllWindows().find(w => /index\\.html/.test(w.webContents.getURL())); const o = w.setShape.bind(w); globalThis.__s = []; w.setShape = (r) => { globalThis.__s.push({ t: Date.now(), r: r[0] }); o(r); }; })()` });
  const T0 = Date.now();
  const ev = (p, ago) => postJson(app.port, app.token, "/event", { v: 1, ts: T0 - ago, env: { entrypoint: "cli" }, payload: { session_id: "f1", cwd: "C:\\work\\web-app", ...p } });
  await ev({ hook_event_name: "SessionStart", source: "startup" }, 5000);
  await ev({ hook_event_name: "UserPromptSubmit", prompt: "Sửa lỗi đăng nhập" }, 4000);
  await sleep(4000);
  await c.eval(`window.__rec = () => { const out = window.__f = []; const end = Date.now() + 1500; const loop = () => { const r = document.querySelector('.island').getBoundingClientRect(); out.push({ t: Date.now(), l: r.left, r: r.right, b: r.bottom }); if (Date.now() < end) requestAnimationFrame(loop); }; loop(); }`);
  const measure = async (name, action) => {
    await c.eval("window.__rec()");
    const start = Date.now();
    await c.eval(action);
    await sleep(1700);
    const frames = JSON.parse(await c.eval("JSON.stringify(window.__f)"));
    const shapes = JSON.parse((await main.send("Runtime.evaluate", { expression: "JSON.stringify(globalThis.__s)", returnByValue: true })).result.value);
    let clipped = 0, worst = 0, lastClip = 0;
    for (const f of frames) {
      const s = shapes.filter((x) => x.t <= f.t).pop()?.r;
      if (!s) continue;
      const over = Math.max(0, s.x - f.l, f.r - (s.x + s.width), f.b - (s.y + s.height));
      if (over > 0.5) { clipped++; worst = Math.max(worst, over); lastClip = f.t - start; }
    }
    console.log(`${name.padEnd(22)} khung ${frames.length}, bị cắt ${clipped}, cắt sâu nhất ${worst.toFixed(0)} px, còn cắt tới ${lastClip} ms, setShape ${shapes.filter((x) => x.t >= start).length} lần`);
  };
  const click = "document.querySelector('.island button, .island .notice').click(); setTimeout(() => document.querySelector('.dock [data-dock-id=pin]')?.click(), 60)";
  await measure("viên thuốc -> bung", click);
  await sleep(600);
  await measure("home -> system", "document.querySelector('.dock [data-dock-id=system]')?.click()");
  await measure("system -> notes", "document.querySelector('.dock [data-dock-id=notes]')?.click()");
  await measure("notes -> assistant", "document.querySelector('.dock [data-dock-id=assistant]')?.click()");
  await measure("assistant -> home", "document.querySelector('.dock [data-dock-id=assistant]')?.click()");
  await measure("bung -> viên thuốc", "document.querySelector('.dock [data-dock-id=pin]')?.click(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
} finally { await app.close(); }
process.exit(0);
