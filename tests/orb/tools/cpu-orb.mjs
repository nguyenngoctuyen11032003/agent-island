#!/usr/bin/env node
// Đo CPU của cây tiến trình app (cô lập) ở từng trạng thái Orb. Chỉ ĐỌC (sample-tree.ps1), không đụng tiến trình nào khác.
//   npm run build && node tests/orb/tools/cpu-orb.mjs [--secs 10] [--motion full|reduced] [--json <tệp>]
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startScenario } from "../../../scripts/e2e/lib/app.mjs";
import { sleep, waitFor } from "../../../scripts/e2e/lib/cdp.mjs";

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const SECS = Number(arg("--secs", 10));
const MOTION = arg("--motion", "full");
const ONLY = arg("--only", "");
const psFile = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "e2e", "lib", "sample-tree.ps1");

const S = await startScenario("orb-cpu", { config: { motion: MOTION } });
await S.run(async (S) => {
  await S.start();
  const c = S.c;
  const pid = S.app.child.pid;
  await waitFor(c, "!!document.querySelector('.island')", 20_000, "island");
  const sample = () => new Promise((res) => {
    const p = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psFile, "-RootPid", String(pid)], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let out = ""; p.stdout.on("data", (d) => (out += d));
    p.on("exit", () => { try { res(JSON.parse(out)); } catch { res(null); } });
  });
  const prev = (d) => c.eval(`window.dispatchEvent(new CustomEvent("ai:smart-preview", { detail: ${JSON.stringify(d)} })); true`);
  const byType = (s) => { const m = {}; for (const p of s.procs) m[p.type] = (m[p.type] ?? 0) + p.cpu; return m; };
  const rows = [];
  async function measure(label, detail) {
    if (ONLY && !label.includes(ONLY)) return;
    await prev(detail);
    await sleep(2500);
    const a = await sample();
    await sleep(SECS * 1000);
    const b = await sample();
    if (!a || !b) { S.ok(`đo ${label}`, false, "không lấy được mẫu"); return; }
    const dt = (b.t - a.t) * 10_000;
    const ta = byType(a), tb = byType(b);
    const types = {};
    let total = 0;
    for (const k of Object.keys(tb)) { const v = ((tb[k] - (ta[k] ?? 0)) / dt) * 100; types[k] = +v.toFixed(2); total += v; }
    rows.push({ label, motion: MOTION, totalPctOfOneCore: +total.toFixed(2), types });
    S.info(`CPU ${label}`, `${total.toFixed(2)} % của 1 lõi — ${JSON.stringify(types)}`);
  }
  await measure("pill (island thường, nghỉ)", { mode: "normal", attention: 0, assistant: "idle", level: 0 });
  await measure("orb nghỉ", { mode: "orb", attention: 0, assistant: "idle", level: 0 });
  await measure("orb attention 1", { mode: "orb", attention: 1 });
  await measure("orb attention 4", { mode: "orb", attention: 4 });
  await measure("orb nghe (mức mic 0,5)", { mode: "orb", attention: 0, assistant: "listening", level: 0.5 });
  await measure("orb nói", { mode: "orb", attention: 0, assistant: "speaking", level: 0 });
  await measure("orb nghĩ", { mode: "orb", attention: 0, assistant: "thinking", level: 0 });
  const o = arg("--json", "");
  if (o) writeFileSync(o, JSON.stringify(rows, null, 1));
  S.ok("không có ngoại lệ JS", S.exceptions().length === 0, S.exceptions().join("|"));
});
