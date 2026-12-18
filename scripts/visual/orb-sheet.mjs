#!/usr/bin/env node
// Chụp quả cầu trò chuyện (mô hình + bộ vẽ THẬT, tín hiệu âm giả lập xác định) bằng Edge headless, KHÔNG dùng dữ liệu người dùng.
//   node scripts/visual/orb-sheet.mjs [--out NOTES/img] [--bench]
// Ra: orb-states-{dark,light}-dpr{1,2}.png (lưới trạng thái × thời điểm), orb-motion-speaking.png (chuỗi khung), và số đo chi phí vẽ với --bench.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const argv = process.argv.slice(2);
const OUT = resolve(ROOT, argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : "NOTES/img");
const BENCH = argv.includes("--bench");
const EDGE = ["C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
if (!EDGE) { console.error("Không thấy Microsoft Edge"); process.exit(2); }
mkdirSync(OUT, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "orb-sheet-"));
await build({ entryPoints: [join(ROOT, "scripts/visual/orb/entry.ts")], bundle: true, format: "iife", outfile: join(tmp, "h.js"), target: "chrome120", logLevel: "error" });
const tokens = readFileSync(join(ROOT, "src/renderer/design/tokens.css"), "utf8");
const STATES = [["idle", "Nghỉ"], ["listening", "Nghe"], ["thinking", "Nghĩ"], ["speaking", "Nói"], ["error", "Lỗi / không mic"]];
const page = (scheme, dpr, body, w, h) => `<!doctype html><meta charset=utf-8><style>${tokens}
html{background:${scheme === "dark" ? "#08080d" : "#eef0f6"};color:var(--ai-fg);font:12px Segoe UI,sans-serif} body{margin:0;padding:10px;width:${w}px}
.stage{--accent:var(--ai-accent)} .g{display:grid;gap:4px;justify-items:center} .row{display:flex;gap:2px} .cell{text-align:center} .cell b{display:block;font-weight:600;margin:2px 0}
canvas{display:block}</style><script src="h.js"></script><body data-scheme="${scheme}"><div class="stage" id="host">${body}</div>`;
const sheet = (scheme, dpr) => page(scheme, dpr, `<div class="g" id="g"></div><script>
const H=document.getElementById('host'),g=document.getElementById('g');
const times=[0.8,1.6,2.4,3.2];
for (const [m,l] of ${JSON.stringify(STATES)}) { const r=document.createElement('div'); r.className='row'; for(const t of times){ const c=document.createElement('div'); c.className='cell'; c.appendChild(orbHarness.runState(m,t,${dpr},H)); const b=document.createElement('b'); b.textContent=l+' '+t+'s'; c.appendChild(b); r.appendChild(c);} g.appendChild(r);} document.title='ready';</script>`, 4 * 246, 0);
const motion = (dpr) => page("dark", dpr, `<div class="row" id="r"></div><script>
const H=document.getElementById('host'),r=document.getElementById('r');
for (let i=0;i<8;i++){ const c=document.createElement('div'); c.className='cell'; c.appendChild(orbHarness.runState('speaking',2+i*0.0834,${dpr},H)); r.appendChild(c);} </script>`, 8 * 246, 0);
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Edge headless có thể trả về trước khi ghi xong tệp: chờ tệp xuất hiện và đủ kích thước ổn định. */
const waitFile = (p, ms = 20000) => { let last = -1; for (let t = 0; t < ms; t += 250) { if (existsSync(p)) { const n = statSync(p).size; if (n > 0 && n === last) return true; last = n; } nap(250); } return false; };
const shot = (name, html, dpr, w, h) => {
  const f = join(tmp, name + ".html"); writeFileSync(f, html);
  const out = join(OUT, name + ".png");
  rmSync(out, { force: true });
  let r;
  for (let i = 0; i < 4 && !existsSync(out); i++) {
    r = spawnSync(EDGE, [`--user-data-dir=${join(tmp, "p" + name + i)}`, "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", `--force-device-scale-factor=${dpr}`, `--window-size=${w},${h}`, "--virtual-time-budget=4000", `--screenshot=${out}`, "file:///" + f.replace(/\\/g, "/")], { encoding: "utf8", timeout: 60000 });
    waitFile(out);
  }
  if (!existsSync(out)) { console.error("không chụp được", name, String(r?.stderr).slice(0, 400)); process.exit(1); }
  console.log("ok", out);
};
const ONLY_COMP = argv.includes("--component");
if (!ONLY_COMP) for (const scheme of ["dark", "light"]) for (const dpr of [1, 2]) shot(`orb-states-${scheme}-dpr${dpr}`, sheet(scheme, dpr), dpr, 4 * 246 + 20, 5 * 270 + 20);
if (!ONLY_COMP) shot("orb-motion-speaking", motion(1), 1, 8 * 246 + 20, 270);
/** Đo chi phí vẽ qua CDP (Edge headless, cổng gỡ lỗi cục bộ): ms/khung và % một nhân ở 60 fps. */
async function bench(dpr) {
  const port = 9400 + dpr;
  const f = join(tmp, `bench${dpr}.html`);
  writeFileSync(f, page("dark", dpr, `<div id=o></div>`, 300, 0));
  const { spawn } = await import("node:child_process");
  const ch = spawn(EDGE, [`--user-data-dir=${join(tmp, "bench" + dpr)}`, "--no-first-run", "--headless=new", `--remote-debugging-port=${port}`, "--remote-allow-origins=*", `--force-device-scale-factor=${dpr}`, "file:///" + f.replace(/\\/g, "/")], { stdio: "ignore" });
  try {
    let tab;
    for (let i = 0; i < 80 && !tab; i++) { try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page" && t.url.includes("bench")); } catch { /* chưa lên */ } if (!tab) await new Promise((r) => setTimeout(r, 250)); }
    if (!tab) throw new Error("không thấy tab đo");
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("WebSocket CDP bị từ chối")); });
    let id = 0; const pend = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); };
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send("Performance.enable");
    for (let i = 0; i < 40; i++) { if ((await send("Runtime.evaluate", { expression: "typeof orbHarness" })).result.result.value === "object") break; await new Promise((r) => setTimeout(r, 250)); }
    const get = async () => Object.fromEntries((await send("Performance.getMetrics")).result.metrics.map((m) => [m.name, m.value]));
    const m0 = await get();
    const r = await send("Runtime.evaluate", { expression: "JSON.stringify(orbHarness.bench(" + dpr + ", document.getElementById('host')))", returnByValue: true });
    const m1 = await get();
    if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500));
    const res = JSON.parse(r.result.result.value);
    const r2 = await send("Runtime.evaluate", { expression: "JSON.stringify(orbHarness.bench(" + dpr + ", document.getElementById('host'), false))", returnByValue: true });
    res.recordOnly = JSON.parse(r2.result.result.value);
    ws.close();
    const cpu = m1.ScriptDuration - m0.ScriptDuration, task = m1.TaskDuration - m0.TaskDuration;
    return { ...res, scriptMsPerFrame: +((cpu * 1000) / 660).toFixed(3), taskMsPerFrame: +((task * 1000) / 660).toFixed(3), coreAt60Pct: +((res.meanMs * 60) / 10).toFixed(2) };
  } finally { spawnSync("taskkill", ["/F", "/T", "/PID", String(ch.pid)], { stdio: "ignore" }); }
}

/** Chế độ --component: gắn LiveView thật + CSS thật vào Edge (CDP), đo rAF thật + tác vụ dài, chụp từng phase ở vi/en. */
async function component() {
  const { spawn } = await import("node:child_process");
  await build({ entryPoints: [join(ROOT, "scripts/visual/orb/component.tsx")], bundle: true, format: "iife", outfile: join(tmp, "c.js"), target: "chrome120", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, loader: { ".css": "empty", ".png": "dataurl", ".svg": "dataurl" }, logLevel: "error" });
  const css = ["design/tokens.css", "styles/assistant.css", "styles/voice-sphere.css", "styles/voice-orb.css"].map((p) => readFileSync(join(ROOT, "src/renderer", p), "utf8")).join("\n");
  const html = (extra) => `<!doctype html><meta charset=utf-8><style>${css}
html,body{margin:0;background:#08080d;color:var(--ai-fg);font:13px Segoe UI,sans-serif} .stage{--accent:var(--ai-accent);width:${extra.w}px;height:${extra.h}px;display:flex;flex-direction:column;background:#101018;border-radius:24px;overflow:hidden}
.aix-live{flex:1;min-height:0;display:flex;flex-direction:column}</style><body><div class="stage"><div class="assistant ai aix ${extra.wide ? "aix-wide" : ""}" style="flex:1;min-height:0;display:flex;flex-direction:column"><div id=root style="display:contents"></div></div></div><script src="c.js"></script>`;
  let port = 9420;
  const results = {};
  for (const [name, q, w, h, wide, dpr] of [["vi", "lang=vi", 460, 460, false, 1], ["vi-caption", "lang=vi&caption=1", 460, 520, false, 2], ["en", "lang=en", 460, 460, false, 1], ["en-caption", "lang=en&caption=1", 460, 520, false, 1], ["vi-wide", "lang=vi", 640, 560, true, 1]].filter((c) => !argv.includes("--only") || c[0] === argv[argv.indexOf("--only") + 1])) {
    port++;
    const f = join(tmp, `comp-${name}.html`); writeFileSync(f, html({ w, h, wide }));
    const ch = spawn(EDGE, [`--user-data-dir=${join(tmp, "comp" + name)}`, "--no-first-run", "--headless=new", `--remote-debugging-port=${port}`, "--remote-allow-origins=*", `--force-device-scale-factor=${dpr}`, `--window-size=${w + 20},${h + 20}`, "file:///" + f.replace(/\\/g, "/") + "?" + q], { stdio: "ignore" });
    try {
      let tab;
      for (let i = 0; i < 80 && !tab; i++) { try { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page" && t.url.includes(`comp-${name}.html`)); } catch { /* chưa lên */ } if (!tab) await new Promise((r) => setTimeout(r, 250)); }
      const ws = new WebSocket(tab.webSocketDebuggerUrl);
      await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("CDP")); });
      let id = 0; const pend = new Map();
      ws.onmessage = (e) => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); };
      const send = (method, params = {}) => new Promise((r, j) => { const i = ++id; const to = setTimeout(() => j(new Error("CDP quá hạn: " + method)), 25000); pend.set(i, (m) => { clearTimeout(to); r(m); }); ws.send(JSON.stringify({ id: i, method, params })); });
      const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
      for (let i = 0; i < 40 && !(await ev("!!document.querySelector('.aix-sphere-cv') && typeof setPhase === 'function'")); i++) await new Promise((r) => setTimeout(r, 250));
      await send("Page.bringToFront"); await send("Emulation.setFocusEmulationEnabled", { enabled: true });
      await send("Performance.enable");
      await ev("window.__lt = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration; }).observe({ entryTypes: ['longtask'] }); true");
      const out = { href: await ev("location.href + \" \" + document.querySelector(\".aix-live-feed\")?.innerText") };
      for (const phase of ["waiting", "listening", "thinking", "speaking"]) {
        console.error("  phase", name, phase);
        await ev(`setPhase('${phase}'); true`);
        await new Promise((r) => setTimeout(r, 1800));
        // đo 3 s: số khung rAF thực, mốc khung dài nhất, tác vụ dài
        const m = await ev(`new Promise((res) => { setTimeout(() => res({ fps: -1, note: 'rAF không chạy trong 6 s' }), 6000); let n = 0, last = performance.now(), worst = 0; const lt0 = window.__lt; const t0 = last; const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < 3000) requestAnimationFrame(f); else res({ fps: +(n / ((t - t0) / 1000)).toFixed(1), worstFrameMs: +worst.toFixed(1), longTaskMs: +(window.__lt - lt0).toFixed(1), src: document.querySelector('.aix-sphere-cv').dataset.src ?? '', mode: document.querySelector('.aix-sphere-cv').dataset.mode }); }; requestAnimationFrame(f); })`);
        const mm0 = (await send("Performance.getMetrics")).result.metrics; const g0 = Object.fromEntries(mm0.map((x) => [x.name, x.value]));
        await new Promise((r) => setTimeout(r, 3000));
        const g1 = Object.fromEntries((await send("Performance.getMetrics")).result.metrics.map((x) => [x.name, x.value]));
        m.hidden = await ev('document.visibilityState'); m.mainThreadCpuPct = +(((g1.TaskDuration - g0.TaskDuration) / 3) * 100).toFixed(2);
        out[phase] = m;
        if (name === "vi" || name === "vi-caption" || name === "en-caption" || name === "vi-wide") {
          const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
          writeFileSync(join(OUT, `orb-live-${name}-${phase}.png`), Buffer.from(shot.result.data, "base64"));
        }
      }
      // ẩn trang: vòng lặp phải dừng (document.hidden giả lập bằng Emulation)
      await send("Emulation.setFocusEmulationEnabled", { enabled: false });
      results[name] = out;
      ws.close();
    } finally { spawnSync("taskkill", ["/F", "/T", "/PID", String(ch.pid)], { stdio: "ignore" }); }
  }
  return results;
}
if (argv.includes("--component")) console.log("component:", JSON.stringify(await component(), null, 1));
if (BENCH) for (const dpr of [1, 2]) console.log(`bench dpr${dpr} (Edge headless, GPU mặc định, 600 khung nói, mô hình + vẽ + đọc lại điểm ảnh):`, JSON.stringify(await bench(dpr)));
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { /* Edge còn giữ hồ sơ tạm: để hệ điều hành dọn */ }
