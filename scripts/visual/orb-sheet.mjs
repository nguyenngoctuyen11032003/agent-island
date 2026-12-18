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
for (const scheme of ["dark", "light"]) for (const dpr of [1, 2]) shot(`orb-states-${scheme}-dpr${dpr}`, sheet(scheme, dpr), dpr, 4 * 246 + 20, 5 * 270 + 20);
shot("orb-motion-speaking", motion(1), 1, 8 * 246 + 20, 270);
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
if (BENCH) for (const dpr of [1, 2]) console.log(`bench dpr${dpr} (Edge headless, GPU mặc định, 600 khung nói, mô hình + vẽ + đọc lại điểm ảnh):`, JSON.stringify(await bench(dpr)));
try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 400 }); } catch { /* Edge còn giữ hồ sơ tạm: để hệ điều hành dọn */ }
