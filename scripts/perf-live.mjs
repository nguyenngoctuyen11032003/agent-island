#!/usr/bin/env node
// Đo độ mượt của TRÒ CHUYỆN TRỰC TIẾP trong app đã build, môi trường cô lập: mic giả phát tệp WAV tiếng Việt, whisper chạy CPU + mô hình small
// (như máy không có GPU NVIDIA), giọng Piper thật, Claude CLI giả. Loa tắt tiếng. Cần bộ giọng nói đã cài ở ~/.agent-island (chỉ đọc).
//   npm run build && node scripts/perf-live.mjs [--secs 10] [--throttle 4] [--affinity f] [--only bung,bong,doi] [--profile tệp.cpuprofile] [--out tệp.json] [--exe "…/Agent Island.exe"]
// --affinity (hex): giới hạn cả cây tiến trình vào vài luồng CPU để GIẢ LẬP máy yếu. --throttle: giảm tốc luồng chính của giao diện (CDP).
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT, launchApp, sleep } from "./e2e/lib/app.mjs";
import { Cdp, getJson } from "./e2e/lib/cdp.mjs";
import { pct } from "./visual/frame-stats.mjs";

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const SECS = Number(opt("secs", "10")), THROTTLE = Number(opt("throttle", "1")), OUT = opt("out", "");
const AFF = opt("affinity", ""), ONLY = opt("only", "");
if (AFF && process.platform === "win32") spawnSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${process.pid}).ProcessorAffinity=0x${AFF}`]); // tiến trình con thừa hưởng

const REAL = join(homedir(), ".agent-island"), piper = join(REAL, "tts", "piper", "piper.exe"), voice = join(REAL, "voice");
if (!existsSync(piper) || !existsSync(join(voice, "ggml-small-q5_1.bin"))) { console.error("Thiếu Piper hoặc mô hình small ở ~/.agent-island."); process.exit(3); }
const W = mkdtempSync(join(tmpdir(), "ai-perf-live-")), V = join(W, "voice");
mkdirSync(V);
for (const f of ["ggml-small-q5_1.bin", ...readdirSync(voice).filter((f) => /silero/.test(f))]) { try { linkSync(join(voice, f), join(V, f)); } catch { cpSync(join(voice, f), join(V, f)); } }
cpSync(join(voice, "whisper"), join(V, "whisper"), { recursive: true });
// Câu nói mẫu + khoảng lặng dài (Chromium phát lặp): mỗi vòng là một lượt nghe → nhận dạng → nghĩ → nói.
const raw = join(W, "say.wav"), wav = join(W, "mic.wav");
spawnSync(piper, ["-m", join(REAL, "tts", "vi_VN-vais1000-medium.onnx"), "-f", raw], { input: "Hôm nay tôi cần làm những việc gì, bạn kể giúp tôi nhé.\n", encoding: "utf8" });
{
  const b = readFileSync(raw), at = b.indexOf("data"), rate = b.readUInt32LE(24), pcm = b.subarray(at + 8);
  const body = Buffer.concat([Buffer.alloc(rate * 2 * 1), pcm, Buffer.alloc(rate * 2 * 13)]), h = Buffer.from(b.subarray(0, at + 8));
  h.writeUInt32LE(body.length, at + 4); h.writeUInt32LE(at + body.length, 4);
  writeFileSync(wav, Buffer.concat([h, body]));
}
const WHO = flag("who");
const HOOK = `(() => {
  // --who (cần bản build --minify false): thành phần nào có state đổi ở mỗi lần commit.
  window.__who = {};
  const who = (f) => { for (; f; f = f.sibling) { const a = f.alternate; if (typeof f.type === "function" && a) { let x = f.memoizedState, y = a.memoizedState, k = 0; for (; x && y && typeof x === "object" && "next" in x; x = x.next, y = y.next, k++) if (x.queue && x.memoizedState !== y.memoizedState) { const n = f.type.name + "#" + k; window.__who[n] = (window.__who[n] || 0) + 1; } } if (f.child && f.child !== a?.child) who(f.child); } };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, renderers: new Map(), isDisabled: false, checkDCE() {}, inject() { return 1; }, onCommitFiberRoot(_i, r) { window.__commits = (window.__commits || 0) + 1; if (${WHO}) who(r.current); }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, on() {}, off() {}, sub() { return () => {}; } };
  window.__long = []; window.__frames = []; window.__ph = {};
  { const W = window.Worker; window.Worker = class extends W { constructor(u, o) { super(u, o); if (/vad-worker/.test(String(u))) this.addEventListener("message", () => { window.__vad = (window.__vad || 0) + 1; }); } }; }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push(e.duration); }).observe({ type: "longtask" }); } catch {}
  let on = false; const loop = (t) => { if (!on) return; window.__frames.push(t); requestAnimationFrame(loop); };
  window.__rec = (v) => { on = v; if (v) { window.__frames = []; window.__long = []; requestAnimationFrame(loop); } };
  setInterval(() => { const p = document.querySelector(".aix-sphere")?.className.replace(/aix-sphere|failed/g, "").trim() || document.querySelector(".aix-sphere-cv")?.dataset.mode; if (p) window.__ph[p] = (window.__ph[p] || 0) + 1; }, 100);
})()`;
const fake = readFileSync(join(ROOT, "tests", "providers", "fake-live-cli.cjs"), "utf8");
const res = { affinity: AFF, throttle: THROTTLE, phases: {} };
let app;
try {
app = await launchApp({
  exe: opt("exe", undefined),
  config: (L) => { cpSync(join(REAL, "tts"), join(L.home, "tts"), { recursive: true, filter: (s) => !/[\\/]out([\\/]|$)/.test(s) }); return { speak: true, motion: "full", features: { assistant: { claudePath: join(L.tmp, "fakebin", "claude.cmd") } } }; },
  files: { "fakebin/claude.cmd": "", "fakebin/node_modules/@anthropic-ai/claude-code/cli.js": fake },
  extraEnv: { AGENT_ISLAND_VOICE_DIR: V, FAKE_DELAY: "45", FAKE_FIRST_TOKEN_MS: "300", FAKE_REPLY: "Chào bạn, hôm nay bạn có ba việc chính cần làm. Buổi sáng họp với nhóm thiết kế lúc chín giờ. Buổi chiều gửi báo cáo tuần cho phòng kế hoạch. Cuối ngày nhớ kiểm tra lại hộp thư nhé." },
  extraArgs: ["--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`],
});
  const c = await app.waitPage(/index\.html/, 20000, "island");
  await c.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
  await c.send("Page.reload"); await sleep(4000);
  if (THROTTLE > 1) await c.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
  await c.send("Performance.enable");
  const b = await Cdp.connect((await getJson(app.cdpPort, "/json/version")).webSocketDebuggerUrl);
  const metrics = async () => Object.fromEntries((await c.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  const cpu = async () => { const o = {}; for (const p of (await b.send("SystemInfo.getProcessInfo")).processInfo) o[p.type] = (o[p.type] ?? 0) + p.cpuTime; return o; };
  const ev = (s) => c.eval(s);
  const orb = (on) => ev(`window.dispatchEvent(new CustomEvent('ai:smart-preview',{detail:{mode:${on ? "'orb',reason:'game'" : "'normal',reason:'none'"}}}))`);
  /** CPU và số commit đo KHÔNG kèm bộ ghi khung (bộ ghi tự ép vẽ); khung hình đo ở lượt thứ hai. */
  const phase = async (name, act) => {
    if (ONLY && !ONLY.split(",").includes(name)) return;
    await ev("window.__ph = {}");
    const c0 = await cpu(), m0 = await metrics(), n0 = await ev("window.__commits||0"), t0 = performance.now();
    await act();
    const s = (performance.now() - t0) / 1000, c1 = await cpu(), m1 = await metrics(), n1 = await ev("window.__commits||0");
    await ev("window.__rec(true)"); await act();
    const r = JSON.parse(await ev("(()=>{window.__rec(false);return JSON.stringify({f:window.__frames,l:window.__long,ph:window.__ph,live:!!document.querySelector('.ai-live')})})()"));
    const d = r.f.slice(1).map((t, i) => t - r.f[i]), f1 = (v) => Math.round(v * 10) / 10, per = (k) => f1(((m1[k] - m0[k]) * 1000) / s);
    res.phases[name] = {
      live: r.live, p50: f1(pct(d, 0.5)), p95: f1(pct(d, 0.95)), p99: f1(pct(d, 0.99)), max: f1(Math.max(...d)), over50: d.filter((x) => x > 50).length, over100: d.filter((x) => x > 100).length,
      longMax: Math.round(Math.max(0, ...r.l)), commitsPerSec: f1((n1 - n0) / s), scriptMs: per("ScriptDuration"), styleMs: per("RecalcStyleDuration"), layoutMs: per("LayoutDuration"),
      cpu: Object.fromEntries(Object.keys(c1).map((k) => [k, f1(((c1[k] - (c0[k] ?? 0)) / s) * 100)])), phaseSamples: r.ph, ...(WHO ? { who: JSON.parse(await ev("(()=>{const w=JSON.stringify(window.__who);window.__who={};return w})()")) } : {}),
    };
    console.log(name, JSON.stringify(res.phases[name]));
  };
  await ev(`window.island.invoke("open:tab","live")`);
  for (let i = 0; i < 60 && !(await ev("!!document.querySelector('.aix-sphere')")); i++) await sleep(250);
  await sleep(2500);
  if (opt("profile", "")) { await c.send("Profiler.enable"); await c.send("Profiler.start"); }
  await phase("bung", () => sleep(SECS * 1000));
  await orb(true); await sleep(1500);
  await phase("bong", () => sleep(SECS * 1000));
  await phase("doi", async () => { for (let i = 0; i < 4; i++) { await orb(i % 2 === 1); await sleep(1300); } });
  if (opt("profile", "")) writeFileSync(opt("profile"), JSON.stringify((await c.send("Profiler.stop")).profile));
  res.vadWorkerReplies = await ev("window.__vad||0"); console.log("trả lời từ luồng dò tiếng nói:", res.vadWorkerReplies);
  if (OUT) writeFileSync(OUT, JSON.stringify(res, null, 1));
} finally { await app?.close(); try { rmSync(W, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* còn bị giữ */ } }
process.exit(0);
