#!/usr/bin/env node
// A/B đo RAM nhàn rỗi của TOÀN CÂY tiến trình (Electron + PowerShell + conhost…) trên app cô lập, xen kẽ A,B,A,B… (gói perf-ram).
//   node scripts/ram-ab.mjs --variants <tệp.json> [--rounds 3] [--warm 30] [--samples 5] [--out kq.json] [--config '{"modules":{…}}']
// Mỗi biến thể: { "name": "A", "args": ["--js-flags=…"], "env": {"K":"V"}, "appDir": "đường dẫn thư mục app (mặc định worktree này)", "config": {…} }; "exe": bản đã đóng gói (thay appDir).
// Số đo mỗi tiến trình: privateMB = PrivatePageCount (commit, đúng cơ sở của `npm run perf`), wsMB = working set, wsPrivMB = working set riêng.
// Mỗi lần chạy lấy TRUNG VỊ các mẫu; mỗi biến thể lấy TRUNG VỊ giữa các lần chạy. Chỉ đọc cây tiến trình do mình khởi động (theo PID gốc).
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, electronExe, launchApp, sleep } from "./e2e/lib/app.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const variants = JSON.parse(readFileSync(opt("variants"), "utf8"));
const rounds = Number(opt("rounds", "3")), warm = Number(opt("warm", "30")), nSamples = Number(opt("samples", "5"));
const out = opt("out", "");
const baseConfig = JSON.parse(opt("config", "{}"));
const psFile = join(ROOT, "scripts", "ram-ab-tree.ps1");

const med = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
const MB = 1 / 1048576;
function sampleTree(pid) {
  const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", psFile, "-RootPid", String(pid)], { encoding: "utf8", windowsHide: true, timeout: 30000 });
  return JSON.parse(r.stdout.trim());
}
const kindOf = (p) => (/^(powershell|pwsh)/i.test(p.name) ? `ps:${p.script || "?"}` : /^conhost/i.test(p.name) ? "conhost" : p.type === "main" ? "Browser" : p.type === "renderer" ? "Tab" : p.type === "gpu-process" ? "GPU" : p.type === "utility" ? "Utility" : p.type);

async function oneRun(v) {
  const app = await launchApp({
    minimal: true, prefix: "ai-ram-", config: { ...baseConfig, ...(v.config ?? {}) }, extraEnv: { ...(v.exe ? { PORTABLE_EXECUTABLE_FILE: v.exe } : {}), ...(v.env ?? {}) },
    exe: v.exe ?? electronExe(), extraArgs: [...(v.exe ? [] : [v.appDir ?? ROOT]), ...(v.args ?? [])],
  });
  try {
    await sleep(warm * 1000);
    const samples = [];
    for (let i = 0; i < nSamples; i++) { samples.push(sampleTree(app.child.pid)); if (i < nSamples - 1) await sleep(2000); }
    // gộp theo loại; cộng toàn cây mỗi mẫu rồi lấy trung vị
    const kinds = new Set(); for (const s of samples) for (const p of s.procs) kinds.add(kindOf(p));
    const per = {};
    for (const k of kinds) {
      per[k] = {};
      for (const m of ["priv", "ws", "wsPriv"]) per[k][m] = med(samples.map((s) => s.procs.filter((p) => kindOf(p) === k).reduce((a, p) => a + p[m], 0) * MB));
      per[k].count = med(samples.map((s) => s.procs.filter((p) => kindOf(p) === k).length));
    }
    const tot = (m, pred = () => true) => med(samples.map((s) => s.procs.filter((p) => pred(kindOf(p))).reduce((a, p) => a + p[m], 0) * MB));
    const isElectron = (k) => !k.startsWith("ps:") && k !== "conhost";
    return {
      treePrivMB: tot("priv"), treeWsMB: tot("ws"), treeWsPrivMB: tot("wsPriv"),
      elecPrivMB: tot("priv", isElectron), elecWsMB: tot("ws", isElectron), elecWsPrivMB: tot("wsPriv", isElectron),
      procCount: med(samples.map((s) => s.procs.length)), per,
    };
  } finally { await app.close(); }
}

const results = Object.fromEntries(variants.map((v) => [v.name, []]));
for (let r = 0; r < rounds; r++) {
  for (const v of variants) {
    const res = await oneRun(v);
    results[v.name].push(res);
    console.log(`[vòng ${r + 1}] ${v.name.padEnd(14)} Electron priv ${res.elecPrivMB.toFixed(1)} | ws ${res.elecWsMB.toFixed(1)} | wsPriv ${res.elecWsPrivMB.toFixed(1)} || cả cây priv ${res.treePrivMB.toFixed(1)} | ws ${res.treeWsMB.toFixed(1)} | wsPriv ${res.treeWsPrivMB.toFixed(1)} | ${res.procCount} tiến trình`);
  }
}
const summary = {};
console.log("\nTRUNG VỊ giữa các vòng (MB):");
console.log("biến thể".padEnd(16) + "Elec.priv".padStart(10) + "Elec.ws".padStart(10) + "Elec.wsPriv".padStart(12) + "Cây.priv".padStart(10) + "Cây.ws".padStart(10) + "Cây.wsPriv".padStart(12) + "  (khoảng Elec.priv)");
for (const v of variants) {
  const rs = results[v.name];
  const m = (k) => med(rs.map((x) => x[k]));
  const perKinds = {};
  for (const k of new Set(rs.flatMap((x) => Object.keys(x.per)))) perKinds[k] = { count: med(rs.map((x) => x.per[k]?.count ?? 0)), priv: med(rs.map((x) => x.per[k]?.priv ?? 0)), ws: med(rs.map((x) => x.per[k]?.ws ?? 0)), wsPriv: med(rs.map((x) => x.per[k]?.wsPriv ?? 0)) };
  summary[v.name] = { elecPrivMB: m("elecPrivMB"), elecWsMB: m("elecWsMB"), elecWsPrivMB: m("elecWsPrivMB"), treePrivMB: m("treePrivMB"), treeWsMB: m("treeWsMB"), treeWsPrivMB: m("treeWsPrivMB"), per: perKinds, runsElecPriv: rs.map((x) => x.elecPrivMB) };
  const s = summary[v.name];
  console.log(v.name.padEnd(16) + s.elecPrivMB.toFixed(1).padStart(10) + s.elecWsMB.toFixed(1).padStart(10) + s.elecWsPrivMB.toFixed(1).padStart(12) + s.treePrivMB.toFixed(1).padStart(10) + s.treeWsMB.toFixed(1).padStart(10) + s.treeWsPrivMB.toFixed(1).padStart(12) + "  " + s.runsElecPriv.map((x) => x.toFixed(0)).join("/"));
}
console.log("\nPhân rã theo loại tiến trình (trung vị, MB; priv / ws / wsPriv):");
for (const v of variants) {
  console.log(`  ${v.name}:`);
  for (const [k, e] of Object.entries(summary[v.name].per)) console.log(`    ${k.padEnd(11)} x${e.count}  ${e.priv.toFixed(1)} / ${e.ws.toFixed(1)} / ${e.wsPriv.toFixed(1)}`);
}
if (out) writeFileSync(out, JSON.stringify({ when: new Date().toISOString(), rounds, warm, nSamples, variants: variants.map((v) => ({ name: v.name, args: v.args, env: v.env, appDir: v.appDir })), summary, results }, null, 2));
