// So các cách đặt cửa sổ cho thú cưng, tách khỏi app để chỉ còn đúng một biến: một hình cao ~100 px chạy theo quỹ đạo như perf.mjs, cùng cờ Electron với app (vẽ phần mềm).
//   node scripts/symbi/window-lab.mjs [--ways nho,nho1,vua,man] [--secs 4] [--rounds 2] [--gpu] [--dpr 1.25] [--affinity 3] [--out tệp.json]
// nho = cửa sổ 300 dời mỗi khung; nho1 = như vậy nhưng dời trễ một khung; vua = cửa sổ 640 chỉ dời khi thú gần mép; man = cửa sổ phủ màn hình (hụt 1 px), to = như vậy nhưng gấp bốn diện tích (thay cho màn hình 4K); --gpu: bật tăng tốc phần cứng (app thật thì tắt).
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { args, HERE, ROOT } from "./lib.mjs";
const { flag, opt } = args(), SECS = Number(opt("secs", "4")), ways = opt("ways", "nho,nho1,vua,man").split(","), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; }, r1 = (v) => Math.round(v * 10) / 10, gaps = (t) => t.slice(1).map((v, i) => v - t[i]);
const talk = (p) => { const w = []; createInterface({ input: p.stdout }).on("line", (l) => { if (/^[[{\d]/.test(l)) w.shift()?.(l); }); return { next: () => new Promise((r) => w.push(r)), ask(c) { const n = this.next(); p.stdin.write(c + "\n"); return n.then(JSON.parse); } }; };
const eye = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(HERE, "probe.ps1")], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true }), E = talk(eye); await E.next();
const dir = mkdtempSync(join(tmpdir(), "symbi-lab-"));
writeFileSync(join(dir, "pre.cjs"), `const { contextBridge, ipcRenderer } = require("electron"); contextBridge.exposeInMainWorld("host", { beat: (t) => ipcRenderer.invoke("beat", t), log: (v) => ipcRenderer.send("log", v), on: (f) => ipcRenderer.on("go", (_e, v) => f(v)) });`);
writeFileSync(join(dir, "p.html"), `<!doctype html><style>html,body{margin:0;background:transparent;overflow:hidden}canvas{position:fixed;left:0;top:0;${opt("css", "top:0")}}</style><canvas id=c></canvas><script>
const k = Math.min(2, devicePixelRatio), S = 300, cv = document.getElementById("c"), g = cv.getContext("2d"); cv.width = cv.height = Math.ceil(S * k); cv.style.width = cv.style.height = Math.ceil(S * k) / k + "px";
let next = null, id = 0, busy = false, log = null; host.on((v) => { if (v) log = []; else { host.log(log); log = null; } });
const draw = () => {
  if (next) { const f = next; next = null; const ox = Math.round((f.x - S / 2 - f.wx) * k), oy = Math.round((f.y - S / 2 - f.wy) * k), wide = f.w > S; if (wide) cv.style.transform = "translate(" + ox / k + "px," + oy / k + "px)";
    const tx = -Math.round(f.wx * k) - (wide ? ox : 0), ty = -Math.round(f.wy * k) - (wide ? oy : 0); g.setTransform(1,0,0,1,0,0); g.clearRect(0,0,cv.width,cv.height); const X = f.x * k + tx, Y = f.y * k + ty;
    const m = g.createRadialGradient(X - 10, Y - 10, 4, X, Y, 50 * k); m.addColorStop(0, "#667"); m.addColorStop(1, "#112"); g.fillStyle = m; g.beginPath(); g.ellipse(X, Y, 45 * k, 38 * k, 0, 0, 7); g.fill();
    id = (id + 1) & 0xffff; const x = Math.round(X), y = Math.round(Y); g.fillStyle = "#f0f"; g.fillRect(x - 12, y - 12, 24, 24); g.fillStyle = "#" + (0x500000 + id).toString(16); g.fillRect(x - 6, y - 6, 12, 12); if (log) log.push([id, f.x * k - 12, f.y * k - 12, f.t]); } };
const loop = (t) => { requestAnimationFrame(loop); draw();
  if (!busy) { busy = true; host.beat(t).then((f) => { next = f; busy = false; ${flag("now") ? "draw();" : ""} }); } }; requestAnimationFrame(loop);</script>`);
writeFileSync(join(dir, "main.cjs"), `const { app, BrowserWindow, ipcMain, screen } = require("electron"); app.setPath("userData", ${JSON.stringify(join(dir, "u"))}); const [way, w, r] = process.argv.slice(-3), W = +w, R = +r;
${flag("gpu") ? "" : "app.disableHardwareAcceleration();"} app.commandLine.appendSwitch("renderer-process-limit", "1"); app.commandLine.appendSwitch("process-per-site"); ${opt("dpr", "") ? `app.commandLine.appendSwitch("force-device-scale-factor", "${opt("dpr", "")}");` : ""}
const now = () => Number(process.hrtime.bigint()) / 1e6; app.whenReady().then(() => { const b = screen.getPrimaryDisplay().bounds, k = screen.getPrimaryDisplay().scaleFactor, S = way === "man" || way === "to" ? 0 : way === "vua" ? 640 : 300;
  const first = way === "to" ? { x: b.x, y: b.y, width: b.width * 2, height: b.height * 2 } : way === "man" ? { x: b.x, y: b.y, width: b.width, height: b.height - 1 } : { x: 100, y: 100, width: S, height: S };
  const win = new BrowserWindow({ ...first, show: false, frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true, alwaysOnTop: true, fullscreenable: false, hasShadow: false, focusable: false, webPreferences: { preload: ${JSON.stringify(join(dir, "pre.cjs"))}, backgroundThrottling: false } });
  win.setAlwaysOnTop(true, "screen-saver"); win.setIgnoreMouseEvents(true); win.loadFile(${JSON.stringify(join(dir, "p.html"))}); win.once("ready-to-show", () => { win.showInactive(); win.setBounds(first); });
  let at = first, late = null; const go = (x, y) => { if (at.x !== x || at.y !== y) { at = { x, y, width: S, height: S }; win.setBounds(at); } };
  ipcMain.handle("beat", () => { const n = now(), t = n / 1000, x = b.width / 2 + Math.sin(t * W) * R, y = b.height / 2 + Math.sin(2 * t * W) * R * 0.35; let wx = Math.round(x - S / 2), wy = Math.round(y - S / 2);
    if (way === "nho") go(wx, wy); else if (way === "nho1") { if (late) go(...late); late = [wx, wy]; } else if (way === "vua") { if (Math.abs(x - at.x - S / 2) > S / 2 - 100 || Math.abs(y - at.y - S / 2) > S / 2 - 100) go(wx, wy); wx = at.x; wy = at.y; } else { wx = first.x; wy = first.y; } return { x, y, wx, wy, w: way === "nho" || way === "nho1" ? 300 : 1000, t: n }; });
  let got; ipcMain.on("log", (_e, v) => got(v)); const say = (v) => process.send(v);
  process.on("message", async (l) => { if (l === "m") say(app.getAppMetrics().map((x) => [x.pid, x.type, x.cpu.cumulativeCPUUsage, x.memory.privateBytes])); else if (l === "on") { win.webContents.send("go", true); say(1); } else if (l === "off") { const p = new Promise((r) => { got = r; }); win.webContents.send("go", false); say(await p); } else app.exit(0); }); process.on("disconnect", () => app.exit(0));
  setTimeout(() => say({ b, k }), 1500); });`);
const affinity = (v) => spawnSync("powershell.exe", ["-NoProfile", "-Command", `$p = Get-Process -Id ${process.pid}; [long]$p.ProcessorAffinity${v ? `; $p.ProcessorAffinity=${v}` : ""}`], { encoding: "utf8" }).stdout.trim(), AFF = opt("affinity", ""), every = affinity("");
const exe = join(ROOT, "node_modules", "electron", "dist", "electron.exe"), env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; const all = [];
try {
  for (let i = 0; i < Number(opt("rounds", "2")); i++) for (const way of ways) for (const [name, w, r] of [["đi", 1.2, 160], ["chạy", 3.2, 420]]) {
    if (AFF) affinity(`0x${AFF}`);
    const p = spawn(exe, [join(dir, "main.cjs"), way, w, r], { env, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true }), A = { next: () => new Promise((r2) => p.once("message", r2)), ask(c) { const n = this.next(); p.send(c); return n; } }, { b, k } = await A.next(); if (AFF) affinity(every);
    const g0 = await E.ask("gpu"), m0 = new Map((await A.ask("m")).map((x) => [x[0], x])); await sleep(SECS * 1000); const g1 = await E.ask("gpu"), m1 = await A.ask("m"), s = (g1.t - g0.t) / 1000, cpu = {}; let mem = 0, gmem = 0, gpu = 0;
    for (const [pid, type, c, pb] of m1) { cpu[type] = r1((cpu[type] ?? 0) + ((c - (m0.get(pid)?.[2] ?? 0)) / s) * 100); mem += pb / 1024; gmem += (g1.gpu[pid] === undefined ? 0 : g1.mem[pid] ?? 0) / 1048576; gpu += ((g1.gpu[pid] ?? 0) - (g0.gpu[pid] ?? 0)) / 1e5 / s; }
    await A.ask("on"); const box = [b.width / 2 - r - 240, b.height / 2 - r * 0.35 - 130, 2 * r + 480, r * 0.7 + 260].map((v) => Math.round(v * k)), seen = await E.ask(`scan ${SECS * 750} ${box.join(" ")}`), ids = new Map((await A.ask("off")).map((v) => [v[0], v]));
    p.disconnect(); await new Promise((r2) => { p.on("exit", r2); setTimeout(r2, 3000); });
    const at = [], off = [], late = []; let was = -1, lost = 0; for (const [ts, , x, y, id] of seen) { const f = ids.get(id); if (!f || x < 0) { lost++; continue; } off.push(Math.hypot(x - f[1], y - f[2])); if (id === was) continue; was = id; at.push(ts); late.push(ts - f[3]); }
    const d = gaps(at), o = { way, name, fps: r1((at.length * 1000) / (SECS * 750)), p95: r1(q(d, 0.95)), max: r1(Math.max(0, ...d)), tre: r1(q(late, 0.5)), lechP95: r1(q(off, 0.95)), lechMax: r1(Math.max(0, ...off)), nhay10: off.filter((v) => v > 10).length, mat: lost, cpu, cpuSum: r1(Object.values(cpu).reduce((x, y) => x + y, 0)), dwmCpu: r1((g1.dwmCpu - g0.dwmCpu) / 1e5 / s), gpu: r1(gpu), gpuDwm: r1((g1.gpu[g1.dwm] - g0.gpu[g0.dwm]) / 1e5 / s), memMB: Math.round(mem), gpuMemMB: Math.round(gmem) };
    all.push(o); console.log(JSON.stringify(o));
  }
  const mid = (a) => { const v = [...a].sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
  for (const way of ways) for (const name of ["đi", "chạy"]) { const g = all.filter((o) => o.way === way && o.name === name), f = (k) => `${mid(g.map((o) => o[k]))} (${Math.min(...g.map((o) => o[k]))}–${Math.max(...g.map((o) => o[k]))})`; console.log(`${way} ${name}: ${f("fps")}/s, p95 ${f("p95")}, trễ ${f("tre")} ms, lệch p95 ${f("lechP95")} max ${f("lechMax")} px, CPU ${f("cpuSum")} dwm ${f("dwmCpu")}, GPU ${f("gpu")} dwm ${f("gpuDwm")}, RAM ${f("memMB")} GPU ${f("gpuMemMB")} MB`); }
  if (opt("out", "")) { mkdirSync(dirname(resolve(opt("out"))), { recursive: true }); writeFileSync(opt("out"), JSON.stringify(all, null, 1)); }
} finally { eye.stdin.end(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
process.exit(0);
