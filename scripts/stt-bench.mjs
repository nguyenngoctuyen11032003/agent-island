#!/usr/bin/env node
// Bộ đo độ chính xác + độ trễ nhận dạng giọng nói (whisper.cpp cục bộ) — lặp lại được, chạy cô lập.
//
//   node scripts/stt-bench.mjs gen   --cache <thư-mục>                     # tổng hợp âm thanh (Piper) + biến thể nhiễu
//   node scripts/stt-bench.mjs run   --cache <thư-mục> --out r.json \
//        --cfg "before:dist=<đường-dẫn dist/main cũ>,quality=accurate,gpu=1,lang=vi" \
//        --cfg "after:dist=now,quality=accurate,gpu=1,lang=vi"             # chạy từng cấu hình qua createVoice() thật
//   node scripts/stt-bench.mjs report r1.json r2.json                      # bảng gộp
//
// Cô lập: dữ liệu tạm (AGENT_ISLAND_HOME + thư mục giọng nói tạm chỉ chứa liên kết tới mô hình/whisper đã tải sẵn trong
// ~/.agent-island/voice — CHỈ ĐỌC, không ghi gì vào đó). Cần `npm run build:main` trước (dùng dist/main cho thước đo).
// HẠN CHẾ: âm thanh là giọng tổng hợp (Piper vi, 1 giọng + đổi tốc độ/cao độ + nhiễu/vang/nhỏ tiếng) → KHÔNG phải WER giọng người thật.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isolatedVoiceDir } from "./stt-bench/isolate.mjs";
import { CONDITIONS, applyCondition, ensureDir, hashSeed, negativeClips, piperSay, readWavMono16, resample, rng, wavBytes } from "./stt-bench/synth.mjs";

const require = createRequire(import.meta.url);
const ROOT = resolve(fileURLToPath(import.meta.url), "..", "..");
const REAL = join(homedir(), ".agent-island");
const NOW_DIST = join(ROOT, "dist", "main");

const argv = process.argv.slice(2);
const mode = argv[0];
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const flags = (n) => argv.flatMap((a, i) => (a === `--${n}` ? [argv[i + 1]] : []));

const SPLIT = flag("split", "all");
const CORPUS_VI = JSON.parse(readFileSync(join(ROOT, "scripts/stt-bench/corpus.vi.json"), "utf8")).sentences;
const CORPUS_EN = JSON.parse(readFileSync(join(ROOT, "scripts/stt-bench/corpus.en.json"), "utf8")).sentences;
/** --corpus vi (mặc định, bộ 95 câu của Gói H) | en (bộ tiếng Anh + song ngữ + tên ứng dụng của Gói I). Mỗi bộ nên có thư mục --cache riêng. */
const CORPUS = flag("corpus", "vi");
const corpus = CORPUS === "en" ? CORPUS_EN : CORPUS_VI;
const ADVERSE = ["quiet", "noise10", "reverb", "noise5", "quietnoise"];
const SPEEDS = [0.85, 1.0, 1.15], PITCHES = [0.92, 1.0, 1.1];

/* ---------------------------------------------------------------- gen */
async function gen() {
  const cache = ensureDir(resolve(flag("cache", join(tmpdir(), "stt-bench"))));
  const piperDir = join(REAL, "tts", "piper"), model = join(REAL, "tts", "vi_VN-vais1000-medium.onnx");
  const SAPI_VOICES = ["Microsoft David Desktop", "Microsoft Zira Desktop"];
  if (!existsSync(join(piperDir, "piper.exe")) || !existsSync(model)) throw new Error(`Không thấy Piper/giọng Việt trong ${join(REAL, "tts")} (tải qua Cài đặt › Giọng nói › đọc to)`);
  const raw = ensureDir(join(cache, "raw")), out = ensureDir(join(cache, "wav"));
  const manifest = [];
  let todo = [];
  corpus.forEach((s, i) => {
    const r = rng(hashSeed(s.id));
    const speed = SPEEDS[Math.floor(r() * 3)], pitch = PITCHES[Math.floor(r() * 3)];
    const adverse = ADVERSE[i % ADVERSE.length];
    for (const [set, cond] of [["clean", "clean"], ["adverse", adverse]]) {
      todo.push({ s, set, cond, speed, pitch, id: `${set}-${s.id}`, seed: hashSeed(`${set}-${s.id}`) });
    }
  });
  // TTS song song 4 luồng (mỗi câu một lần: set clean/adverse dùng chung giọng).
  const rawKey = (t) => join(raw, `${t.s.id}-${t.speed}.wav`);
  const uniq = [...new Map(todo.map((t) => [rawKey(t), t])).values()];
  const isSapi = (t) => t.s.voice === "en";
  let k = 0;
  const piperTodo = uniq.filter((t) => !isSapi(t));
  await Promise.all(Array.from({ length: 4 }, async () => { for (;;) { const t = piperTodo[k++]; if (!t) return; if (!existsSync(rawKey(t))) await piperSay(piperDir, model, t.s.say ?? t.s.text, rawKey(t), { lengthScale: t.speed }); } }));
  // Giọng Anh bản ngữ: Windows SAPI (David/Zira xen kẽ), tốc độ -2/0/+2 tương ứng 1,15/1/0,85.
  const sapiJobs = uniq.filter((t) => isSapi(t) && !existsSync(rawKey(t))).map((t, i) => ({ file: rawKey(t), text: t.s.say ?? t.s.text, voice: SAPI_VOICES[hashSeed(t.s.id) % 2], rate: t.speed === 0.85 ? -2 : t.speed === 1.15 ? 2 : 0 }));
  if (sapiJobs.length) {
    const jf = join(cache, "sapi-jobs.json");
    writeFileSync(jf, JSON.stringify(sapiJobs));
    await new Promise((res, rej) => { const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(ROOT, "scripts/stt-bench/sapi-say.ps1"), "-Jobs", jf], { windowsHide: true, stdio: "inherit" }); p.on("error", rej); p.on("close", (c) => (c === 0 ? res() : rej(new Error("SAPI lỗi " + c)))); });
  }
  for (const t of todo) {
    const { rate, x } = readWavMono16(readFileSync(rawKey(t)));
    const speech = resample(x, rate, 16000, t.pitch);
    const r = rng(t.seed);
    const { x: y } = applyCondition(speech, t.cond, r);
    writeFileSync(join(out, `${t.id}.wav`), wavBytes(y));
    manifest.push({ id: t.id, set: t.set, cat: t.s.cat, cond: t.cond, text: t.s.text, terms: t.s.terms ?? [], app: t.s.app, lang: t.s.lang, speed: t.speed, pitch: t.pitch, audioMs: Math.round((y.length / 16000) * 1000), file: `wav/${t.id}.wav` });
  }
  const r = rng(12345);
  for (const c of negativeClips(r)) {
    writeFileSync(join(out, `${c.id}.wav`), wavBytes(c.x));
    manifest.push({ id: c.id, set: "neg", cat: "neg", cond: c.id, text: "", terms: [], audioMs: Math.round((c.x.length / 16000) * 1000), file: `wav/${c.id}.wav` });
  }
  writeFileSync(join(cache, "manifest.json"), JSON.stringify(manifest, null, 1));
  console.log(`Đã tạo ${manifest.length} bản ghi trong ${cache} (clean ${manifest.filter((m) => m.set === "clean").length}, adverse ${manifest.filter((m) => m.set === "adverse").length}, neg ${manifest.filter((m) => m.set === "neg").length})`);
}

/** dev = câu thứ lẻ trong bộ, test = câu thứ chẵn (tinh chỉnh trên dev, xác nhận trên test để không học vẹt bộ thử). Âm thanh nhiễu "neg" luôn vào. */
function inSplit(m) {
  if (SPLIT === "all" || m.set === "neg") return true;
  const i = corpus.findIndex((s) => m.id.endsWith(`-${s.id}`));
  return SPLIT === "dev" ? i % 2 === 1 : i % 2 === 0;
}

/* ---------------------------------------------------------------- explore: whisper-server trực tiếp với cờ tuỳ ý */
import { createServer } from "node:net";
const freePort = () => new Promise((res, rej) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); s.on("error", rej); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODEL_FILE = { fast: "ggml-small-q5_1.bin", accurate: "ggml-large-v3-turbo-q5_0.bin" };

/** Cấu hình thăm dò: server chạy trực tiếp (khớp cờ của voice.ts), cho phép đổi mô hình/beam/VAD/gợi ý/tiền xử lý. */
async function exploreEngine(vdir, spec) {
  const A = require(join(NOW_DIST, "core", "audio.js"));
  const V = require(join(NOW_DIST, "main", "modules", "voice.js"));
  const gpu = spec.gpu !== false;
  const exeDir = join(vdir, gpu ? "whisper-cuda" : "whisper");
  const exe = (function find(d) { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { const r = find(p); if (r) return r; } else if (e.name === "whisper-server.exe") return p; } return null; })(exeDir);
  const lang = spec.lang ?? "vi";
  const bs = String(spec.bs ?? 5);
  const args = ["-m", join(vdir, MODEL_FILE[spec.quality === "fast" ? "fast" : "accurate"]), "-l", lang, "-nt", "-nth", String(spec.nth ?? 0.6), "-bs", bs, "-bo", String(spec.bo ?? bs),
    ...(spec.vad === 0 ? [] : ["--vad", "-vm", join(vdir, "ggml-silero-v6.2.0.bin"), "-vt", String(spec.vt ?? 0.35), "-vp", String(spec.vp ?? 500), "-vsd", String(spec.vsd ?? 1000)]),
    "-t", String(gpu ? 4 : spec.threads ?? 6), ...(spec.fa === 0 ? ["-nfa"] : []), ...(spec.conf ? ["-nlp"] : []), ...(spec.ac ? ["-ac", String(spec.ac)] : [])];
  const port = await freePort();
  const proc = spawn(exe, [...args, "--host", "127.0.0.1", "--port", String(port)], { cwd: join(exe, ".."), windowsHide: true, stdio: "ignore" });
  const end = Date.now() + 90_000;
  for (;;) { if (Date.now() > end) throw new Error("server không lên"); try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch { /* chờ */ } await sleep(100); }
  const promptFor = (hint) => {
    if (!hint) return "";
    if (spec.prompt === undefined || spec.prompt === "legacy") return V.VOCAB_PROMPT[lang === "auto" ? "vi" : lang] ?? "";
    if (spec.prompt === "none") return "";
    if (spec.prompt.startsWith("@")) return readFileSync(spec.prompt.slice(1), "utf8").trim();
    return spec.prompt;
  };
  const infer = async (bytes, hint) => {
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: "audio/wav" }), "u.wav");
    fd.append("language", spec.langOf ? spec.langOf : lang); fd.append("response_format", spec.conf ? "verbose_json" : "json");
    const pr = promptFor(hint); if (pr) fd.append("prompt", pr);
    if (spec.temp !== undefined) fd.append("temperature", String(spec.temp));
    const r = await fetch(`http://127.0.0.1:${port}/inference`, { method: "POST", body: fd });
    const j = await r.json();
    if (typeof j.text !== "string") throw new Error(j.error ?? "lỗi server");
    const sg = Array.isArray(j.segments) ? j.segments : [];
    lastConf = sg.length ? { lp: sg.reduce((a, g) => a + (g.avg_logprob ?? 0), 0) / sg.length, ns: sg.reduce((a, g) => a + (g.no_speech_prob ?? 0), 0) / sg.length, n: sg.length } : null;
    return j.text;
  };
  let lastConf = null;
  return {
    async transcribe(wav) {
      const t0 = Date.now();
      const pcm = A.parseWav16(new Uint8Array(wav));
      const pre = spec.pre ?? "default";
      let bytes, speechMs;
      if (pre === "none") { bytes = new Uint8Array(wav); speechMs = 1e9; }
      else {
        const o = { ...(spec.prep ?? {}) };
        for (const k of ["maxGain", "padStartMs", "padEndMs", "minMs"]) if (spec[k] !== undefined) o[k] = spec[k];
        const prep = A.prepareSpeech(pcm, o); speechMs = prep.speechMs; bytes = A.encodeWav16(prep.pcm);
      }
      if (speechMs < 250) return { text: "", raw: "", ms: Date.now() - t0, speechMs };
      let raw = await infer(bytes, true), text = V.cleanTranscript(raw);
      const conf = lastConf;
      if (!text && spec.retry !== 0 && speechMs >= 800) { raw = await infer(bytes, false); text = V.cleanTranscript(raw); }
      return { text, raw, ms: Date.now() - t0, speechMs, conf };
    },
    stop() { try { proc.kill(); } catch { /* đã thoát */ } },
    active: () => ({ model: spec.quality ?? "accurate", gpu }),
  };
}

/* ---------------------------------------------------------------- run */
function parseCfg(s) {
  const [label, rest = ""] = s.split(/:(.*)/s);
  const o = { label, dist: "now", lang: "vi", quality: "accurate", gpu: true };
  for (const kv of rest.split(",").filter(Boolean)) {
    const [k, ...v] = kv.split("="); const val = v.join("=");
    if (k === "gpu") o.gpu = val !== "0" && val !== "false";
    else if (k === "dist") o.dist = val;
    else { try { o[k] = JSON.parse(val); } catch { o[k] = val; } }
  }
  return o;
}

async function run() {
  const cache = resolve(flag("cache", join(tmpdir(), "stt-bench")));
  const manifest = JSON.parse(readFileSync(join(cache, "manifest.json"), "utf8"));
  const limit = Number(flag("limit", 0)) || Infinity;
  const sets = (flag("sets", "clean,adverse,neg")).split(",");
  const sel = manifest.filter((m) => sets.includes(m.set)).filter(inSplit).filter((m, i, a) => (limit === Infinity ? true : a.filter((z) => z.set === m.set).indexOf(m) < limit));
  const M = require(join(NOW_DIST, "core", "stt-metrics.js"));
  const { tmp, vdir } = isolatedVoiceDir();
  const home = mkdtempSync(join(tmpdir(), "stt-home-"));
  process.env.AGENT_ISLAND_HOME = home;
  process.env.AGENT_ISLAND_VOICE_DIR = vdir;
  const results = [];
  try {
    for (const spec of flags("cfg").map(parseCfg)) {
      const dist = spec.dist === "now" ? NOW_DIST : resolve(spec.dist);
      const { dist: _d, label, ...prefs } = spec;
      let mod;
      if (prefs.engine === "explore") mod = await exploreEngine(vdir, prefs);
      else {
        const vm = require(join(dist, "main", "modules", "voice.js")); mod = vm.createVoice(() => {});
        // apps=1: nguồn ứng dụng GIẢ (scripts/stt-bench/apps.mock.json) như launcherIndex thật của máy → gợi ý động + sửa tên nghe sai. Bản dist cũ không có setAppProvider.
        if (prefs.apps && mod.setAppProvider) { const m = JSON.parse(readFileSync(join(ROOT, "scripts/stt-bench/apps.mock.json"), "utf8")); const list = [...m.builtin.map((label) => ({ label, source: "builtin", weight: 3 })), ...m.startMenu.map((label) => ({ label, source: "index", weight: 1 }))]; mod.setAppProvider(() => list); }
        mod.warm(prefs);
      }
      // Chạy nóng: một bản ghi bỏ kết quả (nạp mô hình) — thời gian nạp không tính vào độ trễ từng câu.
      const warmClip = manifest.find((m) => m.set === "clean");
      const t0 = Date.now();
      await mod.transcribe(readFileSync(join(cache, warmClip.file)), prefs);
      const loadMs = Date.now() - t0;
      const rows = [];
      for (const m of sel) {
        const wav = readFileSync(join(cache, m.file));
        let r;
        try { r = await mod.transcribe(wav, prefs); } catch (e) { r = { text: "", ms: 0, error: String(e.message ?? e) }; }
        const row = { id: m.id, set: m.set, cat: m.cat, cond: m.cond, app: m.app, lang: m.lang, ref: m.text, hyp: r.text, raw: r.raw, retried: r.retried, outLang: r.lang, ms: r.ms, audioMs: m.audioMs, speechMs: r.speechMs, conf: r.conf, error: r.error };
        if (m.set !== "neg") {
          row.wer = M.werCount(m.text, r.text); row.werNt = M.werCountNoTone(m.text, r.text); row.cer = M.cerCount(m.text, r.text);
          const tr = M.termRecall(m.terms, r.text); row.termHit = tr.hit; row.termTotal = tr.total; row.missed = tr.missed;
        }
        rows.push(row);
      }
      mod.stop();
      results.push({ label, prefs, dist: spec.dist, loadMs, active: mod.active?.(prefs), rows });
      console.error(`[${label}] xong ${rows.length} bản ghi (nạp+câu đầu ${loadMs} ms)`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true });
  }
  const outFile = flag("out");
  if (outFile) writeFileSync(outFile, JSON.stringify(results, null, 1));
  printReport(results, M);
}

/* ---------------------------------------------------------------- report */
const pct = (x) => (x * 100).toFixed(1).padStart(5) + "%";
function summarize(rows, M) {
  const text = rows.filter((r) => r.set !== "neg");
  const sum = (k) => M.sumCounts(text.map((r) => r[k]));
  const lat = rows.filter((r) => r.set !== "neg" && !r.error).map((r) => r.ms);
  const rtf = rows.filter((r) => r.set !== "neg" && !r.error).map((r) => r.ms / r.audioMs);
  const neg = rows.filter((r) => r.set === "neg");
  const th = text.reduce((a, r) => a + r.termHit, 0), tt = text.reduce((a, r) => a + r.termTotal, 0);
  return {
    n: text.length, wer: M.rate(sum("wer")), werNt: M.rate(sum("werNt")), cer: M.rate(sum("cer")), term: tt ? th / tt : 0,
    exact: text.length ? text.filter((r) => r.wer.edits === 0).length / text.length : 0,
    p50: M.percentile(lat, 0.5), p95: M.percentile(lat, 0.95), rtf: M.percentile(rtf, 0.5),
    negFalse: neg.length ? neg.filter((r) => r.hyp.trim()).length : 0, negN: neg.length,
    empty: text.filter((r) => !r.hyp.trim()).length,
  };
}
function printReport(results, M) {
  const line = (cells) => "| " + cells.join(" | ") + " |";
  console.log("\n" + line(["cấu hình", "tập", "n", "WER có dấu", "WER không dấu", "CER", "đúng nguyên câu", "giữ từ khoá", "rỗng", "p50 ms", "p95 ms", "RTF p50", "ảo giác (ồn→chữ)"]));
  console.log(line(Array(13).fill("---")));
  for (const res of results) {
    for (const set of ["clean", "adverse", "all"]) {
      const rows = res.rows.filter((r) => (set === "all" ? true : r.set === set || r.set === "neg"));
      const s = summarize(set === "all" ? res.rows : rows, M);
      console.log(line([res.label, set, s.n, pct(s.wer), pct(s.werNt), pct(s.cer), pct(s.exact), pct(s.term), s.empty, s.p50.toFixed(0), s.p95.toFixed(0), s.rtf.toFixed(2), `${s.negFalse}/${s.negN}`]));
    }
  }
  const cats = [...new Set(results[0]?.rows.filter((r) => r.set !== "neg").map((r) => r.cat))];
  console.log("\nWER có dấu theo nhóm câu (clean+adverse):\n" + line(["cấu hình", ...cats]));
  console.log(line(Array(cats.length + 1).fill("---")));
  for (const res of results) console.log(line([res.label, ...cats.map((c) => pct(M.rate(M.sumCounts(res.rows.filter((r) => r.cat === c).map((r) => r.wer)))))]));
  const conds = [...new Set(results[0]?.rows.filter((r) => r.set === "adverse").map((r) => r.cond))];
  console.log("\nWER có dấu theo điều kiện thu:\n" + line(["cấu hình", "clean", ...conds]));
  console.log(line(Array(conds.length + 2).fill("---")));
  for (const res of results) console.log(line([res.label, pct(M.rate(M.sumCounts(res.rows.filter((r) => r.set === "clean").map((r) => r.wer)))), ...conds.map((c) => pct(M.rate(M.sumCounts(res.rows.filter((r) => r.cond === c && r.set === "adverse").map((r) => r.wer)))))]));
}

if (mode === "gen") await gen();
else if (mode === "run") await run();
else if (mode === "report") {
  // Tính lại số đo từ chữ đã lưu (đổi cách chuẩn hoá không cần chạy lại whisper). --cache để lấy từ khoá.
  const M = require(join(NOW_DIST, "core", "stt-metrics.js"));
  const cache = flag("cache");
  const terms = cache ? Object.fromEntries(JSON.parse(readFileSync(join(resolve(cache), "manifest.json"), "utf8")).map((m) => [m.id, m.terms])) : {};
  const files = argv.slice(1).filter((a, i, arr) => !a.startsWith("--") && arr[i - 1] !== "--cache");
  const res = files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")));
  for (const r of res) for (const row of r.rows) {
    if (row.set === "neg") continue;
    row.wer = M.werCount(row.ref, row.hyp); row.werNt = M.werCountNoTone(row.ref, row.hyp); row.cer = M.cerCount(row.ref, row.hyp);
    const tr = M.termRecall(terms[row.id] ?? [], row.hyp); row.termHit = tr.hit; row.termTotal = tr.total; row.missed = tr.missed;
  }
  printReport(res, M);
} else console.error("Cách dùng: gen | run | report — xem đầu tệp");
