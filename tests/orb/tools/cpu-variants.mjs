#!/usr/bin/env node
// Thử các biến thể CSS (chèn <style>) để xem biến thể nào tốn CPU: dùng khi tối ưu hoạt ảnh nghỉ của Orb. Chỉ đọc số đo.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startScenario } from "../../../scripts/e2e/lib/app.mjs";
import { sleep, waitFor } from "../../../scripts/e2e/lib/cdp.mjs";

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SECS = Number(arg("--secs", 8));
const only = arg("--only", "");
const psFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "e2e", "lib", "sample-tree.ps1");
const V = JSON.parse(arg("--variants", "null")) ?? {};
const S = await startScenario("orb-cpu-var", { config: { motion: "full" } });
await S.run(async (S) => {
  await S.start();
  const c = S.c, pid = S.app.child.pid;
  await waitFor(c, "!!document.querySelector('.island')", 20_000, "island");
  const sample = () => new Promise((res) => {
    const p = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psFile, "-RootPid", String(pid)], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let out = ""; p.stdout.on("data", (d) => (out += d)); p.on("exit", () => { try { res(JSON.parse(out)); } catch { res(null); } });
  });
  const prev = (d) => c.eval(`window.dispatchEvent(new CustomEvent("ai:smart-preview", { detail: ${JSON.stringify(d)} })); true`);
  const byType = (s) => { const m = {}; for (const p of s.procs) if (!/powershell|conhost/.test(p.name)) m[p.type] = (m[p.type] ?? 0) + p.cpu; return m; };
  await prev({ mode: "orb" });
  await waitFor(c, "!!document.querySelector('.sorb-root[data-shown=\"true\"]')", 8_000, "orb");
  for (const [name, css] of Object.entries(V)) {
    if (only && !name.includes(only)) continue;
    await c.eval(`(()=>{ let s = document.getElementById("cpu-var"); if(!s){ s=document.createElement("style"); s.id="cpu-var"; document.head.appendChild(s);} s.textContent=${JSON.stringify(css)}; return true; })()`);
    await sleep(2000);
    const a = await sample();
    const frames = await c.eval(`new Promise(r=>{let n=0;const t0=performance.now();const f=()=>{n++; if(performance.now()-t0<2000) requestAnimationFrame(f); else r(n/2);}; requestAnimationFrame(f);})`);
    await sleep(SECS * 1000);
    const b = await sample();
    const dt = (b.t - a.t) * 10_000; const ta = byType(a), tb = byType(b);
    let total = 0; const types = {};
    for (const k of Object.keys(tb)) { const v = ((tb[k] - (ta[k] ?? 0)) / dt) * 100; types[k] = +v.toFixed(1); total += v; }
    console.log(`VAR ${name.padEnd(28)} ${total.toFixed(1).padStart(5)} %  rafFps=${frames}  ${JSON.stringify(types)}`);
  }
});
