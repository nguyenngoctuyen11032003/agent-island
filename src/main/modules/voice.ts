import { fetchJsonOk } from "../../core/net-timeout";
import { downloadName, type Lang } from "../../core/labels";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { cpus } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { encodeWav16, parseWav16, prepareSpeech } from "../../core/audio";
import { DATA_DIR } from "../paths";
import type { MainModule } from "./host";

/** tar của Windows (bsdtar) theo đường dẫn tuyệt đối: nếu PATH có GNU tar (Git, MSYS) đứng trước, nó hiểu "C:" là máy từ xa và giải nén lỗi. */
const TAR = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";

/**
 * Giọng nói → chữ chạy HOÀN TOÀN trên máy bằng whisper.cpp (không gửi âm thanh đi đâu).
 * Tải một lần (khi bạn bấm), mọi tệp đều kiểm SHA-256 theo GitHub / Hugging Face, nằm trong ~/.agent-island/voice:
 *   - whisper.cpp bản CPU (~9 MB); máy có GPU NVIDIA: thêm bản CUDA (~700 MB) để mô hình lớn chạy ~1–2 s
 *   - mô hình "Nhanh" ggml-small (~181 MB) và/hoặc "Chính xác" ggml-large-v3-turbo (~574 MB)
 *   - Silero VAD (~1 MB): chỉ đưa đoạn có tiếng nói vào whisper → hết "bịa câu" khi im lặng
 * Đo trên máy này (RTX 3050, câu tiếng Việt 3–5 s, mic bị bóp tiếng + ồn): turbo+GPU đúng 5/5 câu trong ~2,5 s;
 * small đúng 1/5; turbo chạy CPU đúng nhưng mất ~20 s.
 *
 * Chạy whisper-cli mỗi câu phải nạp lại mô hình (turbo+GPU: ~2,1 s nạp + khởi động, chỉ ~0,65 s nhận dạng thật).
 * Nên giữ whisper-server chạy nền với mô hình đã nạp (chỉ nghe 127.0.0.1, cổng ngẫu nhiên): bắt đầu nạp ngay khi
 * bấm mic (warm) để xong trong lúc bạn nói, mỗi câu còn ~0,5–0,7 s; tự tắt sau SERVER_IDLE_MS để trả RAM/VRAM.
 * Server lỗi hoặc không có → quay về whisper-cli như cũ.
 */
export const VOICE_DIR = process.env.AGENT_ISLAND_VOICE_DIR || join(DATA_DIR, "voice");
export type VoiceQuality = "auto" | "fast" | "accurate";
type ModelKey = "fast" | "accurate";

const HF = "https://huggingface.co";
const MODELS: Record<ModelKey, { file: string; url: string; size: string; minBytes: number; label: string }> = {
  fast: { file: "ggml-small-q5_1.bin", url: `${HF}/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin`, size: "≈ 181 MB", minBytes: 100_000_000, label: "small" },
  accurate: { file: "ggml-large-v3-turbo-q5_0.bin", url: `${HF}/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin`, size: "≈ 574 MB", minBytes: 400_000_000, label: "large-v3-turbo" },
};
const VAD = { file: "ggml-silero-v6.2.0.bin", url: `${HF}/ggml-org/whisper-vad/resolve/main/ggml-silero-v6.2.0.bin`, size: "≈ 1 MB" };
const CPU_DIR = join(VOICE_DIR, "whisper");
const GPU_DIR = join(VOICE_DIR, "whisper-cuda");
const CPU_ZIP = /^whisper-bin-x64\.zip$/;
const GPU_ZIP = /^whisper-bin-win-cuda-12\.\d+\.\d+-x64\.zip$/;

/** Máy Windows có driver NVIDIA (nvidia-smi đi kèm driver). Không chạy lệnh nào, chỉ kiểm tệp. */
export function hasNvidia(): boolean {
  if (process.platform !== "win32") return false;
  return existsSync(join(process.env.SystemRoot || "C:\\Windows", "System32", "nvidia-smi.exe"));
}

/** Tắt whisper-server sau ngần này không dùng (trả RAM/VRAM; lần sau bấm mic nạp lại ~2,5 s trong lúc bạn nói). */
const SERVER_IDLE_MS = 5 * 60_000;
/**
 * Gợi ý từ vựng (initial prompt) cho whisper: danh sách từ hay nói với trợ lý, có đủ dấu,
 * để mô hình nghiêng về "nhắc / họp / phiên / agent / CPU" thay vì từ gần âm ("nhất / học / viên").
 * Chỉ là ngữ cảnh, không bị chép ra; giữ ngắn vì càng dài càng dễ làm whisper lặp lại.
 */
export const VOCAB_PROMPT: Record<VoicePrefs["lang"], string> = {
  vi: "Trợ lý Agent Island: nhắc lịch, cuộc họp, hẹn giờ, tập trung, phiên agent, Claude, Codex, kiểm thử, CPU, email, tóm tắt.",
  en: "Agent Island assistant: reminders, meetings, timers, focus, agent sessions, Claude, Codex, tests, CPU, email, summary.",
};
/** Có ít nhất chừng này ms tiếng nói mà kết quả (có gợi ý) rỗng thì nhận dạng lại không gợi ý. */
const RETRY_NO_HINT_MS = 800;
const SERVER_START_MS = 60_000;

/** Cổng trống trên 127.0.0.1 (hệ điều hành cấp). */
function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const s = createServer();
    s.unref();
    s.on("error", rej);
    s.listen(0, "127.0.0.1", () => { const a = s.address(); const port = typeof a === "object" && a ? a.port : 0; s.close(() => (port ? res(port) : rej(new Error("Không lấy được cổng trống")))); });
  });
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function findExe(dir: string): string | null {
  if (!existsSync(dir)) return null;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { const r = findExe(p); if (r) return r; }
    else if (/^whisper-cli(\.exe)?$/i.test(e.name)) return p;
  }
  return null;
}

export const sha256File = (file: string) => new Promise<string>((res, rej) => {
  const h = createHash("sha256");
  createReadStream(file).on("data", (d) => h.update(d)).on("end", () => res(h.digest("hex"))).on("error", rej);
});

async function download(url: string, dest: string, onProgress: (done: number, total: number) => void): Promise<void> {
  const r = await fetch(url, { redirect: "follow", headers: { "user-agent": "agent-island" } });
  if (!r.ok || !r.body) throw new Error(`Tải thất bại (${r.status}) ${new URL(url).host}`);
  const total = Number(r.headers.get("content-length") ?? 0);
  let done = 0;
  const src = Readable.fromWeb(r.body as never);
  src.on("data", (c: Buffer) => { done += c.length; onProgress(done, total); });
  await pipeline(src, createWriteStream(dest));
}

/**
 * Whisper hay "bịa" câu quen thuộc (lấy từ phụ đề YouTube) khi chỉ nghe thấy tiếng ồn/im lặng.
 * Bỏ thẻ [..]/(..), bỏ từng CÂU rác, gộp câu lặp lại liên tiếp.
 */
const JUNK_SENTENCE = new RegExp([
  "^(thank(s| you)( (so much|very much))?( for watching)?|you|bye|obrigad[oa]|gracias|merci|danke)$",
  "^cảm ơn( các bạn| mọi người)?( rất nhiều)?( đã (theo dõi|xem|lắng nghe)( video( này)?)?)?$",
  "^hẹn gặp lại( các bạn| mọi người)?( (trong|ở) (những|các) (video|tập) (sau|tiếp theo))?$",
  "subscribe|đăng k[ýí] (cho )?kênh|ghiền mì gõ|bỏ lỡ (những|các) video|video hấp dẫn|like,? share|bấm chuông|nhấn chuông|la la school",
  "subtitles? by|phụ đề (bởi|được)|amara\\.org",
].join("|"), "i");

export function cleanTranscript(raw: string): string {
  // Whisper khi gặp tiếng ồn/đứt quãng hay lặp một từ vô hạn ("à à à à à…"): từ lặp ≥ 4 lần liên tiếp gộp lại một lần.
  const t = raw.replace(/\[[^\]]*\]|\([^)]*\)|♪+/g, " ").replace(/\s+/g, " ").replace(/(^|\s)([\p{L}\p{M}]+)(?:[,.]?\s+\2(?![\p{L}\p{M}])){3,}/giu, "$1$2").trim();
  const sentences = t.match(/[^.!?。]+[.!?。]*/g) ?? [];
  const kept: string[] = [];
  for (const s0 of sentences) {
    const s = s0.trim();
    const core = s.replace(/[.!?。,\s-]+$/g, "").trim();
    if (!core || JUNK_SENTENCE.test(core)) continue;
    if (kept.length && kept[kept.length - 1]!.replace(/[.!?。\s]+$/, "").toLowerCase() === core.toLowerCase()) continue;
    kept.push(s);
  }
  return kept.join(" ").trim();
}

export interface VoiceStatus {
  ready: boolean; hasBinary: boolean; hasModel: boolean; installing: boolean;
  progress?: { step: string; pct: number }; error?: string;
  models: Record<ModelKey, boolean>; vad: boolean;
  gpu: { nvidia: boolean; installed: boolean; failed: boolean };
}
export interface VoicePrefs { lang: "vi" | "en"; quality: VoiceQuality; gpu: boolean }
export interface TranscribeResult { text: string; ms: number; model: string; gpu: boolean; speechMs: number }
export interface DownloadItem { key: string; name: string; size: string; from: string }

export function createVoice(emit: (ev: unknown) => void) {
  let installing = false;
  let progress: VoiceStatus["progress"];
  let lastError: string | undefined;
  /** Bản CUDA từng lỗi trên máy này (driver cũ…) → dùng CPU cho tới khi khởi động lại. */
  let gpuFailed = false;
  const nvidia = hasNvidia();

  const scan = () => {
    const m = (k: ModelKey) => { const f = join(VOICE_DIR, MODELS[k].file); return existsSync(f) && statSync(f).size > MODELS[k].minBytes; };
    return {
      cpuExe: findExe(CPU_DIR), gpuExe: findExe(GPU_DIR),
      models: { fast: m("fast"), accurate: m("accurate") },
      vad: existsSync(join(VOICE_DIR, VAD.file)),
    };
  };
  // Đang cài: dùng kết quả quét đĩa đã lưu, tránh readdir/stat đệ quy theo từng chunk tải.
  let disk: ReturnType<typeof scan> | undefined;
  const status = (): VoiceStatus => {
    const d = installing && disk ? disk : (disk = scan());
    const hasModel = d.models.fast || d.models.accurate;
    return {
      ready: !!d.cpuExe && hasModel, hasBinary: !!d.cpuExe, hasModel, installing, progress, error: lastError,
      models: d.models, vad: d.vad, gpu: { nvidia, installed: !!d.gpuExe, failed: gpuFailed },
    };
  };
  const push = () => emit({ type: "voice", status: status() });
  let lastPush = 0;
  const pushProgress = () => { const n = Date.now(); if (n - lastPush < 250) return; lastPush = n; push(); };

  /** Mô hình nên dùng cho mức chất lượng đã chọn (khi cài). "Tự động": máy có GPU NVIDIA → Chính xác. */
  const wantModel = (q: VoiceQuality): ModelKey => (q === "auto" ? (nvidia ? "accurate" : "fast") : q);

  /** Những gì còn thiếu cho mức chất lượng `q` (để hiện trước khi tải). */
  function plan(q: VoiceQuality, gpu = true, lang: Lang = "vi"): DownloadItem[] {
    const d = scan();
    const items: DownloadItem[] = [];
    if (!d.cpuExe) items.push({ key: "cpu", name: "whisper.cpp (CPU)", size: "≈ 9 MB", from: "github.com/ggml-org/whisper.cpp" });
    const m = wantModel(q);
    if (m === "accurate" && gpu && nvidia && !d.gpuExe) items.push({ key: "gpu", name: "whisper.cpp (GPU NVIDIA, CUDA 12)", size: "≈ 700 MB", from: "github.com/ggml-org/whisper.cpp" });
    if (!d.models[m]) items.push({ key: m, name: downloadName(lang, "model", MODELS[m].label), size: MODELS[m].size, from: "huggingface.co/ggerganov/whisper.cpp" });
    if (!d.vad) items.push({ key: "vad", name: downloadName(lang, "vad"), size: VAD.size, from: "huggingface.co/ggml-org/whisper-vad" });
    return items;
  }

  async function installZip(re: RegExp, dir: string, label: string) {
    progress = { step: `Tìm bản ${label}`, pct: 0 }; push();
    const rel = await fetchJsonOk<Array<{ assets: Array<{ name: string; browser_download_url: string; digest?: string }> }>>("https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10", { headers: { "user-agent": "agent-island", accept: "application/vnd.github+json" } }, 20_000);
    if (!Array.isArray(rel)) throw new Error("GitHub trả dữ liệu bản phát hành không hợp lệ");
    const asset = rel.flatMap((r) => r.assets ?? []).find((a) => re.test(a.name));
    if (!asset) throw new Error(`Không thấy bản ${label} trong các bản phát hành gần đây`);
    const want = asset.digest?.replace(/^sha256:/, "");
    if (!want) throw new Error("GitHub không cung cấp SHA-256 cho tệp này; dừng để an toàn");
    const zip = join(VOICE_DIR, `${asset.name}.part`);
    await download(asset.browser_download_url, zip, (d, t) => { progress = { step: `Tải ${label}`, pct: t ? Math.round((d / t) * 100) : 0 }; pushProgress(); });
    progress = { step: "Kiểm tra toàn vẹn", pct: 100 }; push();
    if ((await sha256File(zip)) !== want) { rmSync(zip, { force: true }); throw new Error(`SHA-256 của ${label} không khớp với GitHub; đã huỷ`); }
    const tmp = dir + ".tmp";
    rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
    await new Promise<void>((res, rej) => execFile(TAR, ["-xf", zip, "-C", tmp], { windowsHide: true, timeout: 180_000 }, (e) => (e ? rej(e) : res())));
    rmSync(zip, { force: true });
    if (!findExe(tmp)) { rmSync(tmp, { recursive: true, force: true }); throw new Error(`Giải nén ${label} xong nhưng không thấy whisper-cli`); }
    rmSync(dir, { recursive: true, force: true });
    renameSync(tmp, dir);
  }

  async function installHf(url: string, file: string, label: string) {
    progress = { step: `Lấy mã kiểm tra ${label}`, pct: 0 }; push();
    const head = await fetch(url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { "user-agent": "agent-island" } });
    const want = (head.headers.get("x-linked-etag") ?? "").replace(/"/g, "");
    if (!/^[0-9a-f]{64}$/.test(want)) throw new Error(`Hugging Face không cung cấp SHA-256 cho ${label}; dừng để an toàn`);
    const dest = join(VOICE_DIR, file), part = dest + ".part";
    await download(url, part, (d, t) => { progress = { step: `Tải ${label}`, pct: t ? Math.round((d / t) * 100) : 0 }; pushProgress(); });
    progress = { step: "Kiểm tra toàn vẹn", pct: 100 }; push();
    if ((await sha256File(part)) !== want) { rmSync(part, { force: true }); throw new Error(`SHA-256 của ${label} không khớp; đã huỷ`); }
    rmSync(dest, { force: true });
    renameSync(part, dest);
  }

  async function install(q: VoiceQuality = "auto", gpu = true): Promise<VoiceStatus> {
    if (installing) return status();
    const items = plan(q, gpu);
    stopServer(); // Windows khoá tệp đang chạy: không ghi đè được whisper/mô hình khi server còn mở
    installing = true; lastError = undefined; progress = { step: "Chuẩn bị", pct: 0 }; push();
    try {
      mkdirSync(VOICE_DIR, { recursive: true });
      for (const it of items) {
        if (it.key === "cpu") await installZip(CPU_ZIP, CPU_DIR, "whisper.cpp");
        else if (it.key === "gpu") await installZip(GPU_ZIP, GPU_DIR, "whisper.cpp GPU");
        else if (it.key === "vad") await installHf(VAD.url, VAD.file, "VAD");
        else { const m = MODELS[it.key as ModelKey]; await installHf(m.url, m.file, `mô hình ${m.label}`); }
      }
      gpuFailed = false;
    } catch (e) { lastError = (e as Error).message; }
    installing = false; progress = undefined; disk = undefined; push();
    return status();
  }

  /** Chọn mô hình + bản chạy theo thứ đã cài. "Tự động": có GPU dùng được → Chính xác; không → Nhanh (nếu có). */
  function pick(p: VoicePrefs) {
    const d = scan();
    const gpuOk = p.gpu && !!d.gpuExe && !gpuFailed;
    let m: ModelKey;
    if (p.quality === "fast") m = d.models.fast ? "fast" : "accurate";
    else if (p.quality === "accurate") m = d.models.accurate ? "accurate" : "fast";
    else m = d.models.accurate && (gpuOk || !d.models.fast) ? "accurate" : d.models.fast ? "fast" : "accurate";
    return { model: m, exe: gpuOk ? d.gpuExe! : d.cpuExe, gpu: gpuOk, vad: d.vad, hasModel: d.models[m] };
  }

  function run(exe: string, args: string[], gpu: boolean): Promise<string> {
    return new Promise<string>((res, rej) => {
      const c = spawn(exe, args, { cwd: join(exe, ".."), windowsHide: true });
      let out = "", err = "";
      const kill = setTimeout(() => c.kill(), 120_000);
      c.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
      c.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
      c.on("error", rej);
      c.on("close", (code) => { clearTimeout(kill); code === 0 ? res(out) : rej(new Error(`whisper${gpu ? " (GPU)" : ""} lỗi (${code}): ${err.slice(-160)}`)); });
    });
  }

  type Sel = ReturnType<typeof pick>;
  /** Tham số nhận dạng chung cho whisper-cli và whisper-server (server mặc định greedy → đặt beam 5 như cli). */
  const flags = (s: Sel, lang: string) => [
    "-m", join(VOICE_DIR, MODELS[s.model].file), "-l", lang, "-nt", "-nth", "0.6", "-bs", "5", "-bo", "5",
    // VAD (Silero) giữ lại vì nó chặn whisper bịa chữ trên tiếng ồn (bỏ VAD: 6/6 bản ghi chỉ có ồn ra "Hãy subscribe…").
    // Nhưng tham số cũ (ngưỡng 0,5, đệm 300 ms, lặng 600 ms) cắt âm đầu yếu và chẻ câu: đo trên 24 câu lệnh tiếng Việt,
    // large-v3-turbo, WER 19,7% → 6,2% với ngưỡng 0,35 + đệm 500 ms + chỉ tách khi lặng ≥ 1 s; tiếng ồn vẫn 0/6 ra chữ.
    ...(s.vad ? ["--vad", "-vm", join(VOICE_DIR, VAD.file), "-vt", "0.35", "-vp", "500", "-vsd", "1000"] : []),
    "-t", String(s.gpu ? 4 : Math.max(2, Math.min(8, cpus().length - 2))),
  ];

  /* ---- whisper-server chạy nền: mô hình nạp một lần, dùng lại cho mọi câu ---- */
  interface Server { key: string; gpu: boolean; port: number; proc: ChildProcess | null; ready: Promise<void>; idle?: ReturnType<typeof setTimeout> }
  let server: Server | null = null;
  const serverKey = (s: Sel, lang: string) => `${s.exe}|${s.model}|${lang}|${s.vad}`;
  const serverExe = (cli: string) => { const p = join(cli, "..", process.platform === "win32" ? "whisper-server.exe" : "whisper-server"); return existsSync(p) ? p : null; };

  function stopServer() {
    const s = server;
    server = null;
    if (!s) return;
    if (s.idle) clearTimeout(s.idle);
    try { s.proc?.kill(); } catch { /* đã thoát */ }
  }
  const touch = (s: Server) => { if (s.idle) clearTimeout(s.idle); s.idle = setTimeout(() => { if (server === s) stopServer(); }, SERVER_IDLE_MS); s.idle.unref?.(); };

  /** Server cho lựa chọn hiện tại (khởi động nếu chưa có / đổi mô hình, GPU hay ngôn ngữ). null nếu bản cài không có whisper-server. */
  function ensureServer(sel: Sel, lang: string): Server | null {
    if (!sel.exe || !sel.hasModel) return null;
    const key = serverKey(sel, lang);
    if (server?.key === key) { touch(server); return server; }
    stopServer();
    const exe = serverExe(sel.exe);
    if (!exe) return null;
    const s: Server = { key, gpu: sel.gpu, port: 0, proc: null, ready: Promise.resolve() };
    s.ready = (async () => {
      s.port = await freePort();
      if (server !== s) throw new Error("đã huỷ");
      const proc = spawn(exe, [...flags(sel, lang), "--host", "127.0.0.1", "--port", String(s.port)], { cwd: join(exe, ".."), windowsHide: true, stdio: "ignore" });
      s.proc = proc;
      let exited = false;
      proc.on("error", () => { exited = true; });
      proc.on("exit", () => { exited = true; if (server === s) { if (s.idle) clearTimeout(s.idle); server = null; } });
      const end = Date.now() + SERVER_START_MS;
      while (Date.now() < end) {
        if (exited || server !== s) throw new Error("whisper-server đã thoát");
        try { if ((await fetch(`http://127.0.0.1:${s.port}/health`, { signal: AbortSignal.timeout(1000) })).ok) return; } catch { /* còn đang nạp */ }
        await sleep(100);
      }
      throw new Error("whisper-server khởi động quá lâu");
    })();
    s.ready.catch(() => { if (server === s) stopServer(); });
    server = s;
    touch(s);
    return s;
  }

  async function inferServer(s: Server, wav: Uint8Array, lang: string, hint = true): Promise<string> {
    await s.ready;
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "utt.wav");
    fd.append("language", lang);
    if (hint) fd.append("prompt", VOCAB_PROMPT[lang as VoicePrefs["lang"]] ?? "");
    fd.append("response_format", "json");
    const r = await fetch(`http://127.0.0.1:${s.port}/inference`, { method: "POST", body: fd, signal: AbortSignal.timeout(120_000) });
    const j = (await r.json().catch(() => ({}))) as { text?: string; error?: string };
    if (!r.ok || j.error || typeof j.text !== "string") throw new Error(`whisper-server lỗi (${r.status}): ${j.error ?? ""}`.slice(0, 200));
    touch(s);
    return j.text;
  }

  /** Bắt đầu nạp mô hình sẵn (gọi khi bấm mic) để lúc nói xong chỉ còn bước nhận dạng. */
  function warm(p: VoicePrefs): void {
    try { ensureServer(pick(p), p.lang)?.ready.catch(() => { /* transcribe sẽ quay về whisper-cli */ }); } catch { /* bỏ qua */ }
  }

  /** Nhận WAV 16 kHz mono; cắt im lặng + chuẩn hoá âm lượng; nhận dạng. Qua server: không ghi ra đĩa; qua cli: file tạm xoá ngay. */
  async function transcribe(wav: Buffer, p: VoicePrefs): Promise<TranscribeResult> {
    const t0 = Date.now();
    let sel = pick(p);
    if (!sel.exe || !sel.hasModel) throw new Error("Chưa cài giọng nói. Vào Cài đặt › Giọng nói để tải.");
    const pcm = parseWav16(new Uint8Array(wav.buffer, wav.byteOffset, wav.byteLength));
    if (!pcm) throw new Error("Âm thanh không đúng định dạng");
    const prep = prepareSpeech(pcm);
    const base = { model: MODELS[sel.model].label, gpu: sel.gpu, speechMs: prep.speechMs };
    // Dưới 0,25 s có tiếng: chỉ là tiếng động, không đưa vào whisper (tránh câu bịa).
    if (prep.speechMs < 250) return { text: "", ms: Date.now() - t0, ...base };
    const bytes = encodeWav16(prep.pcm);
    const srv = ensureServer(sel, p.lang);
    if (srv) {
      try {
        let text = cleanTranscript(await inferServer(srv, bytes, p.lang));
        // Gợi ý từ vựng đôi khi làm whisper bỏ trắng cả câu dù rõ ràng có tiếng nói: chạy lại không gợi ý.
        if (!text && prep.speechMs >= RETRY_NO_HINT_MS) text = cleanTranscript(await inferServer(srv, bytes, p.lang, false));
        return { text, ms: Date.now() - t0, ...base };
      }
      catch { if (server === srv) stopServer(); /* quay về whisper-cli bên dưới */ }
    }
    const tmp = join(VOICE_DIR, `utt-${Date.now()}.wav`);
    writeFileSync(tmp, bytes);
    const args = (s: Sel, hint = true) => [...flags(s, p.lang), ...(hint ? ["--prompt", VOCAB_PROMPT[p.lang]] : []), "-f", tmp, "-np"];
    try {
      let out: string;
      try { out = await run(sel.exe!, args(sel), sel.gpu); }
      catch (e) {
        if (!sel.gpu) throw e;
        gpuFailed = true; push(); // GPU lỗi (driver/VRAM): chạy lại bằng CPU
        sel = pick(p);
        if (!sel.exe) throw e;
        out = await run(sel.exe, args(sel), false);
      }
      let text = cleanTranscript(out);
      if (!text && prep.speechMs >= RETRY_NO_HINT_MS) text = cleanTranscript(await run(sel.exe!, args(sel, false), sel.gpu));
      return { text, ms: Date.now() - t0, model: MODELS[sel.model].label, gpu: sel.gpu, speechMs: prep.speechMs };
    } finally { rmSync(tmp, { force: true }); }
  }

  const mod: MainModule & {
    status: typeof status; install: typeof install; transcribe: typeof transcribe; plan: typeof plan; uninstall(): void; cleanTemp(): void; warm: typeof warm; active(p: VoicePrefs): { model: string; gpu: boolean } | null;
  } = {
    id: "voice",
    requiredPermissions: ["Micro (chỉ khi bạn bấm nút mic). Âm thanh được nhận dạng trên máy, không gửi đi và không lưu lại"],
    start() {}, stop() { stopServer(); },
    cleanTemp() {
      // Dọn tệp ghi âm tạm còn sót nếu lần trước app bị tắt giữa chừng lúc đang nhận dạng.
      try { for (const f of readdirSync(VOICE_DIR)) if (/^utt-\d+\.wav$/.test(f)) rmSync(join(VOICE_DIR, f), { force: true }); } catch { /* chưa có thư mục */ }
    },
    status, install, transcribe, plan, warm,
    active(p) { const s = pick(p); return s.exe && s.hasModel ? { model: MODELS[s.model].label, gpu: s.gpu } : null; },
    uninstall() { stopServer(); if (VOICE_DIR === join(DATA_DIR, "voice")) rmSync(VOICE_DIR, { recursive: true, force: true }); disk = undefined; push(); },
  };
  return mod;
}
