#!/usr/bin/env node
// Đo CẢ ĐƯỜNG nghe của chế độ nói trực tiếp: luồng mic giả (khối 64 ms) → dò điểm dừng + nhận dạng chạy trước → whisper thật → chữ cuối.
// Khác stt-bench.mjs (đưa sẵn bản ghi trọn câu): ở đây câu bị cắt sớm, dừng muộn, lẫn tiếng trợ lý/tiếng người khác đều hiện vào WER và độ trễ.
//
//   npm run build:main
//   node scripts/stt-bench/live-eval.mjs --cache <thư-mục> [--dist <dist/main cũ>] [--only quiet,echo] [--out r.json] [--show] [--dump <thư-mục>: chỉ ghi WAV]
//
// Mức âm của điều kiện "quiet" lấy theo ghi âm thật của máy phát triển (RMS lời nói ≈ 0,01, nền ≈ 0,004). Không mở mic, không ra mạng,
// whisper-server riêng ở cổng ngẫu nhiên. HẠN CHẾ: giọng tổng hợp Piper dễ nghe hơn người thật; chỉ dùng để SO SÁNH trước/sau.
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isolatedVoiceDir } from "./isolate.mjs";
import { ensureDir, hashSeed, pinkNoise, piperSay, readWavMono16, resample, rng } from "./synth.mjs";

const require = createRequire(import.meta.url);
const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..", "..");
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const SHOW = argv.includes("--show");
const NOW = join(ROOT, "dist", "main"), DIST = resolve(flag("dist", NOW));
const cache = ensureDir(resolve(flag("cache", join(tmpdir(), "stt-live"))));
const C = JSON.parse(readFileSync(join(ROOT, "scripts/stt-bench/corpus.cmd.json"), "utf8"));
const BLOCK = 1024, MS = BLOCK / 16;

/* ---------- âm thanh ---------- */
const tts = join(homedir(), ".agent-island", "tts"), voice = join(tts, "vi_VN-vais1000-medium.onnx");
const jobs = [];
const src = (key, text, len = 1) => { const f = join(cache, `${key}.wav`); jobs.push([f, text, len]); return f; };
const files = C.sentences.map((s) => ({ s, whole: src(s.id, s.say ?? s.text, hashSeed(s.id) % 2 ? 1 : 0.9), a: s.split && src(`${s.id}a`, s.split), b: s.split && src(`${s.id}b`, (s.say ?? s.text).slice(s.split.length).trim()) }));
const asst = C.assistant.map((t, i) => src(`asst${i}`, t)), other = C.other.map((t, i) => src(`other${i}`, t));
{ let k = 0; await Promise.all(Array.from({ length: 4 }, async () => { for (;;) { const j = jobs[k++]; if (!j) return; if (!existsSync(j[0])) await piperSay(join(tts, "piper"), voice, j[1], j[0], { lengthScale: j[2] }); } })); }
/** Người dùng: cao độ 0,9 (khác giọng trợ lý, cùng mô hình Piper); người khác: 1,12. */
const load = (f, pitch) => { const { rate, x } = readWavMono16(readFileSync(f)); const y = resample(x, rate, 16000, pitch); let a = 0, b = y.length; while (a < b && Math.abs(y[a]) < 0.002) a++; while (b > a && Math.abs(y[b - 1]) < 0.002) b--; return y.slice(a, b); };
const p90rms = (x) => { const r = []; for (let o = 0; o + 320 <= x.length; o += 320) { let s = 0; for (let i = o; i < o + 320; i++) s += x[i] * x[i]; r.push(Math.sqrt(s / 320)); } r.sort((a, b) => a - b); return r[Math.floor(r.length * 0.9)] || 1; };
const scaled = (x, level) => { const g = level / p90rms(x); return x.map((v) => v * g); };
const mix = (dst, x, at) => { for (let i = 0; i < x.length && at + i < dst.length; i++) if (at + i >= 0) dst[at + i] += x[i]; };

/** level = RMS p90 lời nói; noise = RMS nền; lead/tail = khoảng lặng (s). */
const CONDS = {
  clean: { level: 0.08, noise: 0.002, lead: 0.4 },
  quiet: { level: 0.011, noise: 0.004, lead: 0.4 },
  noise: { level: 0.05, noise: 0.016, lead: 0.4 },
  silence: { level: 0.03, noise: 0.004, lead: 4 },
  pause: { level: 0.03, noise: 0.004, lead: 0.4, pause: 0.9 },
  echo: { level: 0.04, noise: 0.003, lead: 0.9, echo: 0.008 },       // nói chen: đuôi tiếng trợ lý (đã khử vọng một phần) trước và chồng 0,5 s đầu câu
  tv: { level: 0.05, noise: 0.003, lead: 0.4, tv: 0.007 },            // có người/tivi nói nhỏ phía sau suốt lúc nghe
  // Không có lời người dùng: đúng = không ra chữ. Giả định đã nghe người dùng ở lượt trước (mức giọng đã biết), như giữa cuộc trò chuyện.
  "chỉ-vọng": { neg: true, noise: 0.003, echo: 0.008 },
  "chỉ-ồn": { neg: true, noise: 0.012 },
  "chỉ-tv": { neg: true, noise: 0.003, tv: 0.006 },
};
function build(entry, name, i) {
  const c = CONDS[name], r = rng(hashSeed(`${name}-${entry.s.id}`)), tail = 8;
  let sp = new Float32Array(0);
  if (!c.neg) {
    if (c.pause) {
      if (!entry.a) return null;
      const a = load(entry.a, 0.9), b = load(entry.b, 0.9), gap = Math.round(c.pause * (0.7 + 0.45 * r()) * 16000);
      sp = new Float32Array(a.length + gap + b.length); sp.set(a, 0); sp.set(b, a.length + gap);
    } else sp = load(entry.whole, 0.9);
    sp = scaled(sp, c.level);
  }
  const lead = Math.round((c.lead ?? 0.4) * 16000);
  const x = pinkNoise(lead + sp.length + tail * 16000, r).map((v) => v * c.noise);
  mix(x, sp, lead);
  if (c.echo) { const e = scaled(load(asst[i % asst.length], 1), c.echo); mix(x, e, c.neg ? 0 : lead + 8000 - e.length); }
  if (c.tv) { let at = 0; for (let k = 0; at < x.length; k++) { const t = scaled(load(other[(i + k) % other.length], 1.12), c.tv); mix(x, t, at); at += t.length + 4000; } }
  return { x, endMs: (lead + sp.length) / 16, neg: !!c.neg, known: c.neg || c.echo || c.tv ? 0.03 : 0, said: c.echo ? C.assistant[i % asst.length] : "" };
}

/* ---------- chạy ---------- */
const { tmp, vdir } = isolatedVoiceDir();
const home = mkdtempSync(join(tmpdir(), "stt-home-"));
process.env.AGENT_ISLAND_HOME = home; process.env.AGENT_ISLAND_VOICE_DIR = vdir;
const M = require(join(NOW, "core", "stt-metrics.js"));
const { SpeechEndpointer, SpeculationPlanner } = require(join(DIST, "core", "endpoint.js"));
const { encodeWav16 } = require(join(DIST, "core", "audio.js"));
const turnFile = join(DIST, "core", "stt-turn.js");
const Turn = existsSync(turnFile) ? require(turnFile) : null;
const Vad = Turn ? require(join(DIST, "core", "stt-vad.js")) : null;
const vadModel = Turn ? Vad.parseVadModel(new Uint8Array(readFileSync(join(vdir, "ggml-silero-v6.2.0.bin")))) : null;
const prefs = { lang: "vi", quality: "auto", gpu: true };
const apps = JSON.parse(readFileSync(join(ROOT, "scripts/stt-bench/apps.mock.json"), "utf8"));
const appList = [...apps.builtin.map((label) => ({ label, source: "builtin", weight: 3 })), ...apps.startMenu.map((label) => ({ label, source: "index", weight: 1 }))];
const mod = require(join(DIST, "main", "modules", "voice.js")).createVoice(() => {});
const wavOf = (x, n) => Buffer.from(encodeWav16({ rate: 16000, samples: Int16Array.from(x.subarray(0, n), (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32767)))) }));

async function live({ x, known, said }) {
  if (said && !argv.includes("--no-spoken")) mod.noteSpoken?.(said); // --no-spoken: main chưa báo chữ vừa đọc
  const ep = new SpeechEndpointer({ maxMs: 30_000 });
  const turn = Turn ? new Turn.TurnTracker({ maxMs: 30_000, smart: true, voiceLevel: known, vad: new Vad.SileroVad(vadModel) }) : null;
  const plan = new SpeculationPlanner();
  let spec = null, runs = 0, n = 0;
  for (; n + BLOCK <= x.length; ) {
    const d = x.subarray(n, n + BLOCK); n += BLOCK;
    const now = n / 16;
    let stop, fire;
    if (turn) {
      if (spec && !spec.seen && spec.at + spec.r.ms <= now) { spec.seen = true; turn.onSpec(spec.id, spec.r.text); }
      stop = turn.push(d) === "stop"; fire = !stop && turn.fire();
    } else {
      let s = 0; for (const v of d) s += v * v;
      stop = ep.push(Math.sqrt(s / d.length), now) === "stop"; fire = !stop && plan.shouldFire(ep, now);
    }
    if (stop) break;
    if (fire) { runs++; spec = { id: fire, at: now, r: await mod.transcribe(wavOf(x, n), prefs) }; }
  }
  const stopMs = n / 16, heard = turn ? turn.heard : ep.heard;
  if (!heard) return { text: "", stopMs, readyMs: stopMs, runs, heard };
  if (spec && (turn ? turn.valid : plan.valid(ep))) return { text: spec.r.text, stopMs, readyMs: Math.max(stopMs, spec.at + spec.r.ms), runs, heard };
  const r = await mod.transcribe(wavOf(x, n), prefs);
  return { text: r.text, stopMs, readyMs: stopMs + r.ms, runs, heard };
}
const only = flag("only")?.split(","), limit = Number(flag("limit", 99));
const rows = [];
try {
  mod.setAppProvider?.(() => appList); // như app thật: tên ứng dụng vào gợi ý + sửa tên nghe sai
  mod.warm(prefs);
  await mod.transcribe(wavOf(build(files[0], "clean", 0).x, 48000), prefs);
  for (const name of Object.keys(CONDS)) {
    if (only && !only.includes(name)) continue;
    const list = files.slice(0, CONDS[name].neg ? 6 : limit);
    for (let i = 0; i < list.length; i++) {
      const b = build(list[i], name, i); if (!b) continue;
      if (flag("dump")) { writeFileSync(join(ensureDir(flag("dump")), `${name}-${list[i].s.id}.wav`), wavOf(b.x, Math.round((b.endMs + 500) * 16))); continue; }
      const r = await live(b);
      rows.push({ cond: name, id: list[i].s.id, neg: b.neg, ref: b.neg ? "" : list[i].s.text, ...r, late: r.readyMs - b.endMs, cut: !b.neg && r.stopMs < b.endMs, wer: b.neg ? null : M.werCount(list[i].s.text, r.text) });
      if (SHOW && (b.neg ? r.text : rows.at(-1).wer.edits)) console.log(`  [${name}] ${list[i].s.text} → ${r.text || "∅"}${rows.at(-1).cut ? " (cắt sớm)" : ""}`);
    }
  }
} finally { mod.stop(); rmSync(tmp, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); }
if (flag("out")) writeFileSync(flag("out"), JSON.stringify(rows, null, 1));
const pct = (v) => (v * 100).toFixed(1) + "%";
console.log("| điều kiện | n | WER | đúng nguyên câu | cắt giữa câu | nói xong → có chữ p50 / p95 (ms) | lần nhận dạng/câu |\n|---|---|---|---|---|---|---|");
const line = (name, rs) => { const ok = rs.filter((r) => !r.cut && r.heard); console.log(`| ${name} | ${rs.length} | ${pct(M.rate(M.sumCounts(rs.map((r) => r.wer))))} | ${pct(rs.filter((r) => r.wer.edits === 0).length / rs.length)} | ${rs.filter((r) => r.cut).length} | ${M.percentile(ok.map((r) => r.late), 0.5).toFixed(0)} / ${M.percentile(ok.map((r) => r.late), 0.95).toFixed(0)} | ${(rs.reduce((a, r) => a + r.runs, 0) / rs.length).toFixed(1)} |`); };
const pos = rows.filter((r) => !r.neg);
for (const name of [...new Set(pos.map((r) => r.cond))]) line(name, pos.filter((r) => r.cond === name));
if (pos.length) line("TẤT CẢ", pos);
for (const name of [...new Set(rows.filter((r) => r.neg).map((r) => r.cond))]) { const rs = rows.filter((r) => r.cond === name); console.log(`${name}: ra chữ ${rs.filter((r) => r.text).length}/${rs.length}, tưởng có người nói ${rs.filter((r) => r.heard).length}/${rs.length}`); }
