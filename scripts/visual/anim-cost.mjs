#!/usr/bin/env node
// Đo CPU của hoạt ảnh lặp trên viên thuốc ở vài nhịp khung hình và hai cách vẽ, trong app cô lập (npm run build trước).
//   node scripts/visual/anim-cost.mjs [--sec 5]
// CPU = tổng cpuTime mọi tiến trình của app (CDP SystemInfo.getProcessInfo) chia thời gian đo; 100% = một lõi.
import { Cdp, httpGet, launchApp, pageClient, postJson, sleep, waitFor } from "./lib.mjs";
const si = process.argv.indexOf("--sec"), SEC = si > 0 ? Number(process.argv[si + 1]) : 2.5;
const app = await launchApp({ config: { motion: "full", staleSec: 3600 } });
try {
  const b = await Cdp.connect(JSON.parse(await httpGet(app.cdpPort, "/json/version")).webSocketDebuggerUrl);
  const c = await pageClient(app, /index\.html/);
  await waitFor(c, "!!document.querySelector('.island')", 20000, "island");
  const ev = (id, p, ago) => postJson(app.port, app.token, "/event", { v: 1, ts: Date.now() - ago, env: { entrypoint: "cli" }, payload: { session_id: id, cwd: "C:\\work\\" + id, ...p } });
  for (const id of ["web-app", "api-server"]) { await ev(id, { hook_event_name: "SessionStart", source: "startup" }, 300000); await ev(id, { hook_event_name: "UserPromptSubmit", prompt: "x" }, 200000); }
  await waitFor(c, "!!document.querySelector('.rr-arc, .ros-arc')", 10000, "vòng đang chạy"); await sleep(6000);
  const cpu = async () => { const o = {}; for (const p of (await b.send("SystemInfo.getProcessInfo")).processInfo) o[p.type] = (o[p.type] ?? 0) + p.cpuTime; return o; };
  const css = (t) => c.eval(`(() => { let s = document.getElementById("probe"); if (!s) { s = document.createElement("style"); s.id = "probe"; document.head.append(s); } s.textContent = ${JSON.stringify(t)}; })()`);
  // .layer: phần tử HTML có will-change (lên lớp riêng); .svg: phần tử con SVG (vẽ lại ở luồng chính).
  await c.eval(`document.body.insertAdjacentHTML("beforeend", '<div style="position:fixed;top:14px;left:40%;color:#4aa3ff"><i class="pb-l" style="display:inline-block;width:14px;height:14px;border:2px solid;border-right-color:transparent;border-radius:50%"></i><svg width="14" height="14" viewBox="0 0 24 24"><path class="pb-s" d="M20.5 12a8.5 8.5 0 1 1-4.1-7.3" fill="none" stroke="currentColor" stroke-width="2"/></svg></div>')`);
  const base = `.island *, .island *::before, .island *::after { animation: none !important; } @keyframes p-s { to { transform: rotate(360deg); } } .pb-s { transform-box: view-box; transform-origin: center; }`;
  const spin = (k, n) => `${base} .pb-${k} { ${k === "l" ? "will-change: transform; " : ""}animation: p-s 1.2s ${n ? `steps(${n}, end)` : "linear"} infinite; }`;
  const cases = [["đứng yên", base], ["svg 10 hình/s", spin("s", 12)], ["svg 30 hình/s", spin("s", 36)], ["lớp riêng 10 hình/s", spin("l", 12)], ["lớp riêng 30 hình/s", spin("l", 36)], ["lớp riêng 60 hình/s", spin("l", 72)], ["lớp riêng theo màn hình", spin("l", 0)]];
  const res = new Map(cases.map(([n]) => [n, []]));
  await sleep(4000);
  for (let r = 0; r < 2; r++) for (const [name, t] of r ? [...cases].reverse() : cases) {
    await css(t); await sleep(400); const a = await cpu(), t0 = performance.now(); await sleep(SEC * 1000);
    const z = await cpu(), dt = (performance.now() - t0) / 1000 / 100; res.get(name).push(Object.fromEntries(Object.keys(z).map((k) => [k, (z[k] - (a[k] ?? 0)) / dt])));
  }
  for (const [name, rs] of res) console.log(name.padEnd(26), rs.map((r) => Object.entries(r).filter(([, v]) => v > 0.5).map(([k, v]) => `${k} ${(v / 1).toFixed(0)}%`).join(" ")).join("  |  "));
} finally { await app.close(); }
process.exit(0);
