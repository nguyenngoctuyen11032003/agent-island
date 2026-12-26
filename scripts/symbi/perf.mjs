// Đo độ mượt của thú cưng trong app thật đã build, môi trường cô lập, chuột giả lập trong main (không đụng chuột thật).
//   node scripts/symbi/perf.mjs [--app thư-mục] [--vs thư-mục-khác] [--rounds 3] [--only cat,dog] [--secs 4] [--affinity 3] [--dpr 1.25] [--sleep] [--out tệp.json]
// --vs: đo xen kẽ hai bản A, B, A, B… rồi lấy trung vị, vì máy thường có việc khác chạy cùng. --affinity (hex): nhốt app vào vài luồng CPU để giả lập máy yếu.
// Mỗi con, mỗi dáng có hai lượt: lượt đầu chỉ đếm khung và CPU, GPU; lượt sau vẽ thêm dấu màu lên thú rồi đọc lại từ màn hình đã ghép
// (probe.ps1) để biết khung nào thật sự hiện, hiện lúc nào, và có đúng chỗ não muốn không. Màn hình phải đang mở và không bị che ở giữa.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { Cdp, getJson, sleep } from "../e2e/lib/cdp.mjs";
import { args, HERE, ROOT } from "./lib.mjs";

const { flag, opt } = args(), SECS = Number(opt("secs", "4")), AFF = opt("affinity", ""), DPR = opt("dpr", ""), KINDS = opt("only", "venom,cat,dog").split(","), ROUNDS = Number(opt("rounds", "1"));
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; }, r1 = (v) => Math.round(v * 10) / 10, gaps = (t) => t.slice(1).map((v, i) => v - t[i]);
const even = (t, ms) => { const g = gaps(t); return { fps: r1((t.length * 1000) / ms), p50: r1(q(g, 0.5)), p95: r1(q(g, 0.95)), p99: r1(q(g, 0.99)), max: r1(Math.max(0, ...g)) }; };

const eye = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(HERE, "probe.ps1")], { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
const lines = createInterface({ input: eye.stdout }), wait = []; lines.on("line", (l) => wait.shift()?.(l)); const line = () => new Promise((r) => wait.push(r)), ask = async (c) => { const p = line(); eye.stdin.write(c + "\n"); const v = JSON.parse(await p); if (v.error) throw new Error(`màn hình: ${v.error}`); return v; };
const affinity = (hex) => spawnSync("powershell.exe", ["-NoProfile", "-Command", `(Get-Process -Id ${process.pid}).ProcessorAffinity=${hex}`]);

async function run(dir) {
  const { launchApp, freePort } = await import(pathToFileURL(join(dir, "scripts", "e2e", "lib", "app.mjs")).href), inspect = await freePort();
  const all = spawnSync("powershell.exe", ["-NoProfile", "-Command", `[long](Get-Process -Id ${process.pid}).ProcessorAffinity`], { encoding: "utf8" }).stdout.trim();
  if (AFF) affinity(`0x${AFF}`); // tiến trình con thừa hưởng
  let app; try { app = await launchApp({ config: { motion: "full", features: { symbi: { pet: false, sleepSec: 10 } } }, extraArgs: [`--inspect=${inspect}`, ...(DPR ? [`--force-device-scale-factor=${DPR}`] : []), ...opt("arg", "").split(" ").filter(Boolean)] }); } finally { if (AFF) affinity(all); }
  const open = [], res = { kinds: {} };
  try {
    await sleep(8000); // app vừa mở còn bận: chờ yên rồi mới lấy nền
    const m = await Cdp.connect((await getJson(inspect, "/json/list")).find((t) => t.webSocketDebuggerUrl).webSocketDebuggerUrl), c = await app.page(/index\.html/); open.push(m, c);
    await m.send("Runtime.enable");
    await m.eval(`(()=>{ const e = process.mainModule.require('electron'); globalThis.__e = e; const b = e.screen.getPrimaryDisplay().bounds; globalThis.__path = null; globalThis.__calls = []; globalThis.__logging = false; globalThis.__still = { x: Math.round(b.width/2), y: Math.round(b.height/2) };
      const now = () => Number(process.hrtime.bigint()) / 1e6;
      e.screen.getCursorScreenPoint = () => { let p = __still; const n = now(); if (__path) { const t = (n - __path.t0) / 1000; p = { x: Math.round(b.width/2 + Math.sin(t*__path.w)*__path.r), y: Math.round(b.height/2 + Math.sin(2*t*__path.w)*__path.r*0.35) }; } if (__logging) __calls.push([n, p.x, p.y]); return p; }; return true; })()`);
    const scr = JSON.parse(await m.eval("JSON.stringify({ hz: __e.screen.getPrimaryDisplay().displayFrequency, k: __e.screen.getPrimaryDisplay().scaleFactor, b: __e.screen.getPrimaryDisplay().bounds })")); res.screen = scr;
    const set = (patch) => c.eval(`window.island.invoke("settings:set", { features: { symbi: ${JSON.stringify(patch)} } }).then(() => true)`);
    /** CPU cộng dồn (giây) theo tiến trình của app, kèm GPU và dwm */
    const cost = async () => ({ rows: JSON.parse(await m.eval("JSON.stringify(__e.app.getAppMetrics().map((x) => [x.pid, x.type, x.cpu.cumulativeCPUUsage, x.memory.privateBytes]))")), g: await ask("gpu") });
    const spent = (a, b) => {
      const s = (b.g.t - a.g.t) / 1000, cpu = {}, was = new Map(a.rows.map((r) => [r[0], r[2]])); let gpu = 0, mem = 0, gmem = 0;
      for (const [pid, type, c, p] of b.rows) { cpu[type] = r1((cpu[type] ?? 0) + ((c - (was.get(pid) ?? 0)) / s) * 100); mem += p / 1024; gpu += (b.g.gpu[pid] ?? 0) - (a.g.gpu[pid] ?? 0); gmem += (b.g.mem[pid] ?? 0) / 1048576; }
      return { cpu, cpuSum: r1(Object.values(cpu).reduce((x, y) => x + y, 0)), dwmCpu: r1((b.g.dwmCpu - a.g.dwmCpu) / 1e5 / s), gpuApp: r1(gpu / 1e5 / s), gpuDwm: r1((b.g.gpu[b.g.dwm] - a.g.gpu[a.g.dwm]) / 1e5 / s), memMB: Math.round(mem), gpuMemMB: Math.round(gmem), dwmMemMB: Math.round(b.g.mem[b.g.dwm] / 1048576) };
    };
    const during = async (ms) => { const a = await cost(); await sleep(ms); return spent(a, await cost()); };
    res.off = await during(3000);
    await set({ pet: true }); await sleep(2000);
    const o = await app.waitPage(/symbi-overlay/, 8000, "pet"); open.push(o);
    // bản cũ báo từng khung bằng sự kiện "frame"; bản mới vẽ trong nhịp của màn hình rồi phát "symbi:drawn"
    await o.eval(`(()=>{ const cv = document.getElementById("symbi"), g = cv.getContext("2d"); globalThis.__t = []; globalThis.__ids = []; globalThis.__f = null; globalThis.__mark = false; let id = 0, modern = false;
      const done = (f, k, tx, ty) => { __f = { ...f }; __t.push(performance.now()); if (!__mark) return; id = (id + 1) & 0xffff; const x = Math.round(f.x * k + tx), y = Math.round(f.y * k + ty); g.setTransform(1,0,0,1,0,0); g.globalAlpha = 1; g.fillStyle = "#f0f"; g.fillRect(x - 12, y - 12, 24, 24); g.fillStyle = "#" + (0x500000 + id).toString(16); g.fillRect(x - 6, y - 6, 12, 12); __ids.push([id, f.x * k - 12, f.y * k - 12, f.cx, f.cy]); };
      window.addEventListener("symbi:drawn", (e) => { modern = true; const d = e.detail; globalThis.__symbiQuality = { ...d.q, level: d.level, cost: Math.round(d.cost * 10) / 10 }; done(d.f, d.k, d.tx, d.ty); });
      window.island.symbi.on("frame", (f) => { if (!modern) { const k = Math.min(2, devicePixelRatio); done(f, k, -f.wx * k, -f.wy * k); } }); return true; })()`);
    for (const kind of KINDS) {
      await set({ kind }); await sleep(500); res.kinds[kind] = {};
      for (const [name, w, r] of [["đi", 1.2, 160], ["chạy", 3.2, 420]]) {
        await m.eval(`__path = { t0: Number(process.hrtime.bigint()) / 1e6, w: ${w}, r: ${r} }; true`); await sleep(600);
        await o.eval("__t.length = 0, true"); const t0 = performance.now(), used = await during(SECS * 1000), t = JSON.parse(await o.eval("JSON.stringify(__t)")), ms = performance.now() - t0;
        const out = { ve: even(t, ms), ...used, quality: await o.eval("globalThis.__symbiQuality ?? null") };
        // lượt nhìn màn hình
        const k = scr.k, W = Math.round(scr.b.width * k), H = Math.round(scr.b.height * k), raw = [scr.b.width / 2 - r - 240, scr.b.height / 2 - r * 0.35 - 130, 2 * r + 480, r * 0.7 + 260].map((v) => Math.round(v * k)), X = Math.max(0, raw[0]), Y = Math.max(0, raw[1]), box = [X, Y, Math.min(W, raw[0] + raw[2]) - X, Math.min(H, raw[1] + raw[3]) - Y];
        await m.eval("__calls.length = 0, __logging = true"); await o.eval("__ids.length = 0, __mark = true"); await sleep(150);
        const seen = await ask(`scan ${Math.round(SECS * 750)} ${box.join(" ")}`);
        await o.eval("__mark = false, true"); const ids = new Map(JSON.parse(await o.eval("JSON.stringify(__ids)")).map((v) => [v[0], v])), calls = JSON.parse(await m.eval("__logging = false, JSON.stringify(__calls)"));
        const at = [], off = [], late = [], shake = []; let ex = 0, ey = 0; let was = -1, split = 0, lost = 0, ci = 0;
        for (const [ts, , x, y, id] of seen) {
          const f = ids.get(id); if (!f || x < 0) { lost++; continue; }
          off.push(Math.hypot(x - f[1], y - f[2])); if (was >= 0) shake.push(Math.hypot(x - f[1] - ex, y - f[2] - ey)); ex = x - f[1]; ey = y - f[2]; // lệch đều thì mắt không thấy, lệch đổi qua lại mới là rung
          if (id === was) { split++; continue; } // khung hình cũ mà màn hình lại đổi: thường là cửa sổ dời riêng
          was = id; at.push(ts);
          while (ci + 1 < calls.length && calls[ci + 1][0] < ts) ci++;
          for (let j = ci; j >= 0 && ts - calls[j][0] < 400; j--) if (calls[j][1] === f[3] && calls[j][2] === f[4]) { late.push(ts - calls[j][0]); break; }
        }
        out.manHinh = { ...even(at, SECS * 750), tre: { p50: r1(q(late, 0.5)), p95: r1(q(late, 0.95)) }, lech: { p50: r1(q(off, 0.5)), p95: r1(q(off, 0.95)), max: r1(Math.max(0, ...off)) }, rung: { p95: r1(q(shake, 0.95)), max: r1(Math.max(0, ...shake)) }, matDau: lost, capNhat: seen.length };
        res.kinds[kind][name] = out;
        const M = out.manHinh; console.log(`  ${kind} ${name}: vẽ ${out.ve.fps}/s p95 ${out.ve.p95} max ${out.ve.max} | màn hình ${M.fps}/s p50 ${M.p50} p95 ${M.p95} max ${M.max} ms, trễ ${M.tre.p50}/${M.tre.p95} ms, lệch ${M.lech.p50}/${M.lech.p95}/${M.lech.max} px, rung ${M.rung.p95}/${M.rung.max} px, mất dấu ${lost} | CPU ${out.cpuSum}% ${JSON.stringify(out.cpu)} dwm ${out.dwmCpu}% | GPU app ${out.gpuApp} dwm ${out.gpuDwm}%${out.quality ? ` | ${JSON.stringify(out.quality)}` : ""}`);
      }
      // chuột đứng yên: qua lúc hiếu động rồi mới tính
      await m.eval("__path = null, true"); await sleep(4000); await o.eval("__t.length = 0, true"); const still = await during(3000); res.kinds[kind].dung = { ...still, khungMoiGiay: r1((await o.eval("__t.length")) / 3) }; console.log(`  ${kind} đứng: ${res.kinds[kind].dung.khungMoiGiay} khung/s, CPU ${still.cpuSum}%`);
    }
    if (flag("sleep")) {
      await m.eval("__path = null, true"); let t = Infinity, s = 0; for (; s < 100 && t > 0; s += 4) { await o.eval("__t.length = 0, true"); await sleep(4000); t = await o.eval("__t.length"); }
      res.sleep = { saoGiay: s, khungTrong5s: 0, act: await o.eval("__f.act") }; await o.eval("__t.length = 0, true"); Object.assign(res.sleep, await during(5000)); res.sleep.khungTrong5s = await o.eval("__t.length"); console.log("  ngủ sâu", JSON.stringify(res.sleep));
    }
    console.log(`  tắt: CPU ${res.off.cpuSum}% dwm ${res.off.dwmCpu}% GPU dwm ${res.off.gpuDwm}% | màn hình ${scr.hz} Hz ×${scr.k}`);
  } finally { for (const p of open) p?.close(); await app.close(); }
  return res;
}

/** trung vị từng số của nhiều lượt, kèm khoảng thấp nhất..cao nhất để thấy độ nhiễu */
const blend = (list) => { const a = list.find((v) => v !== null && v !== undefined); if (typeof a === "number") { const s = list.filter((v) => typeof v === "number").sort((x, y) => x - y); return { tv: s[Math.floor(s.length / 2)], tu: s[0], den: s.at(-1) }; } if (a && typeof a === "object") return Object.fromEntries(Object.keys(a).map((k) => [k, blend(list.map((v) => v?.[k]))])); return a ?? null; };
let code = 0;
try {
  await line(); const dirs = [resolve(opt("app", ROOT)), ...(opt("vs", "") ? [resolve(opt("vs", ""))] : [])], got = dirs.map(() => []);
  for (let i = 0; i < ROUNDS; i++) for (const [n, d] of dirs.entries()) { console.log(`lượt ${i + 1} bản ${"AB"[n]}`); got[n].push(await run(d)); }
  const out = { thamSo: { SECS, ROUNDS, AFF, DPR }, ...Object.fromEntries(got.map((g, n) => ["AB"[n], { trungVi: blend(g), luot: g }])) };
  if (ROUNDS > 1 || got.length > 1) for (const [n, g] of got.entries()) { const b = blend(g); for (const [k, v] of Object.entries(b.kinds)) for (const [s, x] of Object.entries(v)) { if (!x.ve) { console.log(`${"AB"[n]} ${k} đứng: ${x.khungMoiGiay.tv} khung/s, CPU ${x.cpuSum.tv} (${x.cpuSum.tu}–${x.cpuSum.den})`); continue; } const f = (y) => `${y.tv} (${y.tu}–${y.den})`; console.log(`${"AB"[n]} ${k} ${s}: vẽ ${f(x.ve.fps)}/s p95 ${f(x.ve.p95)}; màn hình ${f(x.manHinh.fps)}/s p95 ${f(x.manHinh.p95)} max ${f(x.manHinh.max)}; trễ ${f(x.manHinh.tre.p50)}; lệch p95 ${f(x.manHinh.lech.p95)} rung p95 ${f(x.manHinh.rung.p95)}; CPU ${f(x.cpuSum)} dwm ${f(x.dwmCpu)}; GPU dwm ${f(x.gpuDwm)}`); } }
  if (opt("out", "")) { mkdirSync(dirname(resolve(opt("out", ""))), { recursive: true }); writeFileSync(opt("out", ""), JSON.stringify(out, null, 1)); }
} catch (e) { console.error(e); code = 1; } finally { eye.stdin.end(); }
process.exit(code);
