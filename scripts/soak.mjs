#!/usr/bin/env node
// `npm run soak`: chạy app thật (cô lập) dưới tải mô phỏng qua MÁY CHỦ HOOK THẬT, lấy mẫu RAM/handle/số tiến trình/CPU của cả cây tiến trình
// theo chu kỳ, rồi so nửa đầu với nửa cuối (sau thời gian khởi động ổn định) và kết luận theo ngưỡng 10% (Prompt mục 3). M11, Prompt 15.1.
//
//   node scripts/soak.mjs --minutes 20                 bản ngắn (mặc định 20 phút)
//   node scripts/soak.mjs --hours 72                   bản dài (CẦN NGƯỜI DÙNG CHẠY; agent không chạy 72 giờ)
// Tùy chọn: --warm-min <phút>  --interval <giây, mặc định 15>  --rate <sự kiện/giây, mặc định 3>  --sessions <số phiên ảo, mặc định 6>
//           --perm-every <giây, mặc định 20>  --settings-every <phút, mặc định 4, 0=tắt>  --hook-every <N: cứ N sự kiện chạy hook/hook.js thật, mặc định 150>
//           --churn <số lượt/phiên trước khi thay phiên mới, mặc định 40>  --idle-tail <phút, mặc định 2: dừng tải rồi đo thêm để thấy RAM/CPU khi rảnh>  --seed <số>  --out <tệp json>  --profile default|e2e (default = cấu hình mặc định của app; e2e = bộ module rút gọn)
// Cần đã build (`npm run build`). Dữ liệu tạm cô lập, cổng 0; không đụng bản đã cài/dữ liệu thật. Mã thoát: 0 = drift ≤ 10%, 1 = drift, 2 = lỗi hạ tầng.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, launchApp, sleep } from "./e2e/lib/app.mjs";
import { makeRng } from "./e2e/lib/rng.mjs";
import { ev as hookEv, runRealHook, sendEvent, turnScript } from "./e2e/lib/hook.mjs";
import { cpuByType, checkHelpers, durationMs, evaluateDrift, latencyDrift, normalizeSample, summarizeSample, warmupMs, withCpu } from "./e2e/lib/soak-math.mjs";

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") ? argv[i + 1] : d; };
const num = (k, d) => { const v = Number(opt(k, d)); return Number.isFinite(v) ? v : d; };

const total = durationMs({ hours: opt("hours"), minutes: opt("minutes") });
const warm = warmupMs(total, opt("warm-min") !== undefined ? num("warm-min", 3) * 60_000 : undefined);
const intervalS = num("interval", 15), rate = num("rate", 3), nSessions = Math.max(1, Math.round(num("sessions", 6)));
const permEveryS = num("perm-every", 20), settingsEveryMin = num("settings-every", 4), hookEvery = Math.max(0, Math.round(num("hook-every", 150)));
const churn = Math.max(2, Math.round(num("churn", 40))), idleTailMin = num("idle-tail", 2), seed = num("seed", 20261218), profile = opt("profile", "default");
const outFile = resolve(opt("out", join(ROOT, "soak-result.json")));
const rnd = makeRng(seed);
const log = (...a) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...a);

const app = await launchApp({ minimal: profile === "default", prefix: "ai-e2e-soak-", log: (m) => log(m) }).catch((e) => { console.error("Lỗi hạ tầng:", e.message); process.exit(2); });
const page = await app.waitPage(/index\.html/, 20000, "island");
if (!page) { console.error("Lỗi hạ tầng: không nối được CDP tới island"); await app.close(); process.exit(2); }
const inv = (ch, ...a) => page.body(`return await window.island.invoke(${JSON.stringify(ch)}, ...${JSON.stringify(a)})`);
const t0 = Date.now();
let stop = false;
/** Ngủ nhưng thức ngay khi `stop` (tránh chờ trọn chu kỳ dài sau khi hết giờ tải). */
const nap = async (ms) => { const end = Date.now() + ms; while (!stop && Date.now() < end) await sleep(Math.min(1000, end - Date.now())); };

// Giữ máy KHÔNG ngủ trong lúc soak (chỉ trong tiến trình con này, tự hết hiệu lực khi nó chết; không đổi cấu hình nguồn của hệ thống).
// Lần chạy thật đầu tiên bị máy ngủ ~17 phút giữa đoạn rảnh cuối làm kiểm tra sức khỏe hỏng — xem docs/soak.md.
let awake = null;
if (!argv.includes("--no-keepawake") && process.platform === "win32") {
  const code = "Add-Type -Namespace W -Name P -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint f);'; while ($true) { [void][W.P]::SetThreadExecutionState(0x80000001); Start-Sleep -Seconds 30 }";
  awake = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", code], { stdio: "ignore", windowsHide: true });
  awake.on("error", () => { awake = null; });
}
const stopAwake = () => { try { awake?.kill(); } catch { /* đã thoát */ } };
process.on("exit", stopAwake);
const gaps = []; // khoảng khựng bất thường giữa hai mẫu (máy ngủ/treo): ghi lại để người đọc biết số liệu bị ảnh hưởng
let lastEnd = Date.now();
function noteGap(where) { const now = Date.now(), gap = now - lastEnd; lastEnd = now; if (gap > Math.max(4 * intervalS * 1000, 60_000)) { gaps.push({ at: new Date().toISOString(), where, seconds: Math.round(gap / 1000) }); log(`⚠ KHỰNG ${Math.round(gap / 1000)} s giữa hai mẫu (${where}) — máy ngủ/bận? số liệu quanh mốc này không đáng tin`); } }

// ---------------------------------------------------------------- lấy mẫu cây tiến trình
const psFile = join(dirname(fileURLToPath(import.meta.url)), "e2e", "lib", "sample-tree.ps1");
const rawSamples = [];
function sampleOnce() {
  return new Promise((res) => {
    const c = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", psFile, "-RootPid", String(app.child.pid)], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
    let out = ""; c.stdout.on("data", (d) => (out += d));
    c.on("exit", () => { try { res(normalizeSample(JSON.parse(out))); } catch { res(null); } });
  });
}
const kidSummary = (r) => { const c = {}; for (const k of r.kids ?? []) c[k.script] = (c[k.script] ?? 0) + 1; return Object.entries(c).map(([k, v]) => `${k}×${v}`).join(" ") || "—"; };
const extra = []; // số liệu trong app theo từng mẫu
async function takeSample() {
  const s = await sampleOnce();
  if (!s || !s.procs.length) return null;
  const row = summarizeSample(s);
  try {
    const m = await page.eval(`(async()=>{ const s = await window.island.invoke('state:get'); return { sessions: (s.sessions||[]).length, perms: (s.permissions||[]).length, snapBytes: JSON.stringify(s).length }; })()`);
    Object.assign(row, m);
  } catch { /* trang bận: bỏ qua số liệu trong app của mẫu này */ }
  rawSamples.push(row);
  return row;
}

// ---------------------------------------------------------------- tải mô phỏng
const stats = { sent: 0, ok: 0, rejected: 0, errors: 0, perms: 0, permsDecided: 0, hooksReal: 0, hooksRealFail: 0, settingsCycles: 0, settingsClosed: 0 };
const lat = [];
const cwds = ["C:\\work\\web-app", "C:\\work\\api-server", "C:\\work\\mobile", "D:\\repo\\docs", "D:\\repo\\infra", "C:\\work\\tools"];
let sidSeq = 0;
const sessions = Array.from({ length: nSessions }, () => ({ sid: "soak-" + ++sidSeq, cwd: cwds[sidSeq % cwds.length], queue: [hookEv.sessionStart("soak-" + sidSeq, cwds[sidSeq % cwds.length])], turn: 0, started: false }));
let inflight = 0;

function post(payload) {
  inflight++;
  const t = Date.now();
  stats.sent++;
  sendEvent({ port: app.port, token: app.token, payload, timeoutMs: 10000 })
    .then((r) => { lat.push({ t, ms: Date.now() - t }); if (r.status === 200 || r.status === 204) stats.ok++; else stats.rejected++; })
    .catch(() => { stats.errors++; })
    .finally(() => { inflight--; });
}
function nextPayload(s) {
  if (!s.queue.length) {
    s.turn++;
    // thỉnh thoảng kết thúc phiên cũ, mở phiên mới (đổi số phiên theo thời gian nhưng giữ cố định số phiên đang mở)
    if (s.turn % churn === 0) {
      const old = s.sid, cwd = s.cwd;
      s.sid = "soak-" + ++sidSeq; s.turn = 0;
      s.queue = [hookEv.sessionEnd(old, cwd), hookEv.sessionStart(s.sid, cwd)];
    } else s.queue = turnScript(s.sid, s.cwd, s.turn, rnd.next);
  }
  return s.queue.shift();
}
async function loadLoop() {
  let credit = 0, last = Date.now();
  while (!stop) {
    await sleep(100);
    const now = Date.now(); credit += ((now - last) / 1000) * rate; last = now;
    while (credit >= 1 && inflight < 16) {
      credit -= 1;
      const s = sessions[rnd.int(0, sessions.length - 1)];
      const payload = nextPayload(s);
      if (hookEvery && stats.sent % hookEvery === 0) {
        stats.hooksReal++;
        runRealHook({ root: ROOT, home: app.home, payload }).then((r) => { if (r.code !== 0) stats.hooksRealFail++; });
        stats.sent++;
      } else post(payload);
    }
    if (credit > 50) credit = 50; // không dồn nợ khi máy bận
  }
}
async function permLoop() {
  if (permEveryS <= 0) return;
  let n = 0;
  while (!stop) {
    await nap(permEveryS * 1000);
    if (stop) break;
    n++; stats.perms++;
    const s = sessions[n % sessions.length];
    const held = sendEvent({ port: app.port, token: app.token, payload: hookEv.permission(s.sid, s.cwd, "Bash", { command: `echo soak ${n}` }), path: "/permission", timeoutMs: 30000 }).catch(() => null);
    await sleep(1500);
    try {
      const st = await inv("state:get");
      for (const p of st.permissions ?? []) { if (await inv("perm:decide", p.id, n % 2 ? "allow" : "deny")) stats.permsDecided++; }
    } catch { /* trang bận */ }
    await held;
  }
}
async function settingsLoop() {
  if (settingsEveryMin <= 0) return;
  while (!stop) {
    await nap(settingsEveryMin * 60_000);
    if (stop) break;
    try {
      stats.settingsCycles++;
      await inv("app:settings");
      const c = await app.waitPage(/settings\.html/, 15000, "settings");
      if (c) { await sleep(3000); await c.eval("window.close()", { awaitPromise: false }).catch(() => {}); c.close(); await sleep(1500); const still = (await app.targets()).some((t) => /settings\.html/.test(t.url)); if (!still) stats.settingsClosed++; }
    } catch { /* ghi nhận qua số chu kỳ/đóng được */ }
  }
}

// ---------------------------------------------------------------- vòng chính
log(`SOAK ${(total / 60000).toFixed(1)} phút, khởi động ổn định ${(warm / 60000).toFixed(1)} phút, mẫu mỗi ${intervalS}s, tải ${rate} sự kiện/s × ${nSessions} phiên ảo, hồ sơ ${profile}, hạt ${seed}`);
await sleep(5000); // đợi app lên hẳn
const loaders = [loadLoop(), permLoop(), settingsLoop()];
let lastPrint = 0;
while (Date.now() - t0 < total) {
  const a = Date.now();
  if (app.exited()) { log("APP ĐÃ THOÁT GIỮA CHỪNG"); break; }
  const row = await takeSample();
  noteGap("tải");
  if (row && Date.now() - lastPrint > 60_000) {
    lastPrint = Date.now();
    const done = rawSamples.length;
    log(`+${((Date.now() - t0) / 60000).toFixed(1)}p mẫu ${done}: RAM riêng ${row.wsPrivMB.toFixed(0)} MB, commit ${row.privMB.toFixed(0)} MB, handle ${row.handles}, tiến trình ${row.procs}, phiên ${row.sessions ?? "?"}, snapshot ${row.snapBytes ?? "?"} B | gửi ${stats.sent} (ok ${stats.ok}, từ chối ${stats.rejected}, lỗi ${stats.errors}), quyền ${stats.permsDecided}/${stats.perms} | phụ: ${kidSummary(row)}`);
  }
  await sleep(Math.max(0, intervalS * 1000 - (Date.now() - a)));
}
stop = true;
await Promise.allSettled(loaders);
const loadEnd = Date.now();
// Đoạn rảnh cuối: dừng tải, đo tiếp để thấy RAM/CPU rảnh (không tính vào drift).
if (idleTailMin > 0 && !app.exited()) {
  log(`dừng tải, đo rảnh thêm ${idleTailMin} phút`);
  const tEnd = Date.now() + idleTailMin * 60_000;
  while (Date.now() < tEnd) { const a = Date.now(); await takeSample(); noteGap("rảnh"); await sleep(Math.max(0, intervalS * 1000 - (Date.now() - a))); }
}
const appAlive = !app.exited();
let healthy = false, exceptions = page.exceptions.length;
for (let i = 0; i < 3 && !healthy; i++) { try { healthy = !!(await inv("state:get")); } catch { await sleep(5000); /* app chưa kịp trả lời (vừa hết khựng?) */ } }
const hookUp = await sendEvent({ port: app.port, token: app.token, payload: hookEv.prompt("soak-final", "C:\\work\\final", "kiểm tra cuối") }).then((r) => r.status === 200).catch(() => false);
const lastPids = rawSamples.at(-1)?.pids ?? [];
page.close();
const closeInfo = await app.close();
stopAwake();
await sleep(1500);
const orphan = await aliveAny(lastPids);

async function aliveAny(pids) {
  const alive = [];
  for (const p of pids) { try { process.kill(p, 0); alive.push(p); } catch { /* đã thoát */ } }
  return alive;
}

// ---------------------------------------------------------------- kết luận
const rows = withCpu(rawSamples);
const loadRows = rows.filter((r) => r.t <= loadEnd);
const idleRows = rows.filter((r) => r.t > loadEnd + intervalS * 1000);
const ev = evaluateDrift(loadRows, { warmMs: warm });
const ld = latencyDrift(lat, warm, t0);
const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : String(v));
const LABEL = { wsPrivMB: "RAM riêng (private working set, MB)", privMB: "Bộ nhớ commit (private bytes, MB)", handles: "Handle", procs: "Số tiến trình", cpuPct: "CPU (% một lõi)" };
console.log("\n==== KẾT QUẢ SOAK ====");
console.log(`Thời lượng thực ${(rawSamples.length ? (rawSamples.at(-1).t - rawSamples[0].t) / 60000 : 0).toFixed(1)} phút, ${rawSamples.length} mẫu (khởi động bỏ qua: ${ev.warmSamples}; nửa đầu ${ev.firstN ?? 0}, nửa cuối ${ev.secondN ?? 0}).`);
if (!ev.enough) console.log("KHÔNG ĐỦ MẪU: " + ev.reason);
else {
  console.log("Chỉ số".padEnd(38) + "nửa đầu".padStart(11) + "nửa cuối".padStart(11) + "chênh".padStart(10) + "%".padStart(8) + "  kết luận");
  for (const m of ev.metrics) console.log(LABEL[m.key].padEnd(38) + f(m.first, 2).padStart(11) + f(m.second, 2).padStart(11) + f(m.delta, 2).padStart(10) + f(m.pct, 1).padStart(8) + "  " + (m.verdict === "ok" ? "ĐẠT" : m.verdict === "noise" ? `ĐẠT (dưới sàn nhiễu ${m.floor})` : "DRIFT > 10%"));
}
if (idleRows.length >= 2) {
  const mean = (k) => idleRows.reduce((a, r) => a + r[k], 0) / idleRows.length;
  const lastLoad = loadRows.slice(-Math.max(3, Math.floor(loadRows.length / 10)));
  const mL = (k) => lastLoad.reduce((a, r) => a + r[k], 0) / lastLoad.length;
  console.log(`Đoạn rảnh cuối (${idleRows.length} mẫu): RAM riêng ${f(mean("wsPrivMB"), 0)} MB (cuối tải ${f(mL("wsPrivMB"), 0)}), handle ${f(mean("handles"), 0)} (${f(mL("handles"), 0)}), tiến trình ${f(mean("procs"), 1)} (${f(mL("procs"), 1)}), CPU ${f(mean("cpuPct"), 2)} % một lõi (cuối tải ${f(mL("cpuPct"), 2)}).`);
}
{ // CPU theo loại tiến trình trong đoạn tải sau khởi động (chẩn đoán vòng nóng)
  const after = loadRows.filter((r) => r.t - loadRows[0].t >= warm);
  const byTy = cpuByType(after);
  const parts = Object.entries(byTy).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${f(v, 1)}%`);
  if (parts.length) console.log("CPU theo loại tiến trình (đoạn tải sau khởi động, % một lõi): " + parts.join(", "));
}
// Họ PowerShell phụ: thường trú đúng 1 bản/loại, không script lạ; helper dựng theo tương tác (focus.ps1, whisper-server…) = nhiễu từ ngoài.
const hp = checkHelpers(rows);
console.log(`PowerShell phụ: ${hp.ok ? "ổn" : "BẤT THƯỜNG"} — sinh đôi ${JSON.stringify(hp.dup)}, script lạ [${hp.unknown.join(", ")}].`);
if (!hp.clean) console.log(`⚠ NHIỄU TỪ NGOÀI: thấy [${hp.interference.join(", ")}] — soak không bao giờ hover/bấm phím vào island, nên có người dùng/tiến trình khác trên máy đang chạm vào cửa sổ island hoặc nhấn phím tắt toàn cục. Số đo vô giá trị: chạy lại khi máy yên.`);
if (ld.enough) console.log(`Độ trễ gửi sự kiện (ms): p50 ${ld.p50.map((x) => f(x, 0)).join("→")}, p95 ${ld.p95.map((x) => f(x, 0)).join("→")}, p99 ${ld.p99.map((x) => f(x, 0)).join("→")} — ${ld.verdict === "drift" ? "DRIFT" : "ổn"}`);
console.log(`Tải: ${stats.sent} sự kiện (ok ${stats.ok}, từ chối ${stats.rejected}, lỗi mạng ${stats.errors}); hook.js thật ${stats.hooksReal} (lỗi ${stats.hooksRealFail}); quyền ${stats.permsDecided}/${stats.perms} đã quyết; Cài đặt mở/đóng ${stats.settingsClosed}/${stats.settingsCycles}.`);
if (gaps.length) console.log(`⚠ Có ${gaps.length} khoảng khựng: ` + gaps.map((g) => `${g.seconds}s (${g.where})`).join(", ") + " — nên chạy lại.");
console.log(`Cuối: app còn sống ${appAlive}, IPC trả lời ${healthy}, máy chủ hook trả lời ${hookUp}, ngoại lệ JS ${exceptions}, thoát êm ${closeInfo.graceful} (mã ${closeInfo.exitCode}), tiến trình mồ côi sau thoát ${orphan.length}${orphan.length ? " " + orphan.join(",") : ""}.`);
const last = rawSamples.at(-1);
if (last) console.log("Phân rã cuối: " + Object.entries(last.byType).map(([t, e]) => `${t}×${e.count} ${f(e.wsPrivMB, 0)}MB`).join(", "));

const healthOk = appAlive && healthy && hookUp && exceptions === 0 && closeInfo.graceful && orphan.length === 0 && stats.errors === 0;
const pass = ev.enough && ev.pass && healthOk && hp.ok && hp.clean && (!ld.enough || ld.verdict !== "drift");
console.log(`\nKẾT LUẬN: ${pass ? "ĐẠT — drift ≤ 10% ở mọi chỉ số, app khỏe" : "KHÔNG ĐẠT: " + [!ev.enough && "thiếu mẫu", ev.enough && !ev.pass && "có chỉ số drift > 10%", !healthOk && "kiểm tra sức khỏe cuối hỏng", !hp.ok && "họ PowerShell phụ bất thường", !hp.clean && "NHIỄU từ ngoài (chạy lại)", ld.enough && ld.verdict === "drift" && "độ trễ drift"].filter(Boolean).join("; ")}`);

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify({
  when: new Date().toISOString(), node: process.version, platform: process.platform, arch: process.arch, profile, seed,
  config: { totalMs: total, warmMs: warm, intervalS, rate, nSessions, permEveryS, settingsEveryMin, hookEvery, churn },
  stats, evaluation: ev, helpers: hp, latency: ld, idleTailMin, gaps, health: { appAlive, healthy, hookUp, exceptions, closeInfo, orphan }, pass,
  samples: rows.map((r) => ({ t: r.t - rows[0].t, procs: r.procs, wsPrivMB: +r.wsPrivMB.toFixed(2), privMB: +r.privMB.toFixed(2), wsMB: +r.wsMB.toFixed(2), handles: r.handles, cpuPct: +r.cpuPct.toFixed(3), sessions: r.sessions, perms: r.perms, snapBytes: r.snapBytes, kids: r.kids })),
}, null, 1));
console.log("Số liệu thô: " + outFile);
process.exit(pass ? 0 : ev.enough && hp.clean ? 1 : 2);
