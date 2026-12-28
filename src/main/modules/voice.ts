import { fetchJsonOk } from "../../core/net-timeout";
import { downloadName, type Lang } from "../../core/labels";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { encodeWav16, parseWav16, prepareSpeech } from "../../core/audio";
import { EchoMemory } from "../../core/stt-echo";
import { polishTranscript } from "../../core/stt-post";
import { isLongOnly, isLowTrust, nextUserPeak } from "../../core/stt-trust";
import type { AppCandidate } from "../../core/app-match";
import { otherLang, preferOther, shouldTryOtherLang } from "../../core/stt-lang";
import { BASE_PROMPT, buildPrompt, isPromptEcho, type VocabItem } from "../../core/stt-vocab";
import { formatExit, isMissingRuntimeExit, runtimeBroken, STT_DEADLINE_MS, type RuntimeState, type RuntimeStatus, type SttErrorCode } from "../../core/voice-runtime";
import { seedVcrt } from "./vcrt";
import { installVcRedist } from "./vcredist";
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
/**
 * AGENT_ISLAND_STT_LEGACY=1: tắt toàn bộ cải tiến độ chính xác của đợt h-stt (gợi ý động, lọc theo độ tin cậy, hậu xử lý chữ)
 * và chạy đúng như trước — công tắc lùi nếu có ca nhận dạng tệ đi trên máy thật.
 */
const LEGACY = () => process.env.AGENT_ISLAND_STT_LEGACY === "1";
/** Nguồn tên riêng động (dự án/agent/ứng dụng/lịch) — chỉ truyền cục bộ vào whisper-server, xem core/stt-vocab.ts. */
export type VocabProvider = () => ReadonlyArray<VocabItem | string>;
/** Danh sách ứng dụng thật của máy (bảng dựng sẵn + chỉ mục launcher); `weight` cao thì được ưu tiên vào gợi ý. Rỗng = không dùng. */
export type AppProvider = () => ReadonlyArray<AppCandidate & { weight?: number }>;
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
  "^cảm ơn( các bạn| mọi người)?( đã (theo dõi|xem|lắng nghe)( video( này)?)?)?,? và hẹn gặp lại( các bạn| mọi người)?( (trong|ở) (những|các) (video|tập) (sau|tiếp theo))?$",
  "^hẹn gặp lại( các bạn| mọi người)?( (trong|ở) (những|các) (video|tập) (sau|tiếp theo))?$",
  "subscribe|đăng k[ýí] (cho )?kênh|ghiền mì gõ|bỏ lỡ (những|các) video|video hấp dẫn|like,? share|bấm chuông|nhấn chuông|la la school",
  "subtitles? by|phụ đề (bởi|được)|amara[._]org",
  // Ảo giác tiếng Anh quen thuộc trên câu ngắn/âm yếu (lời kết video).
  "^(see you (in the next (video|one)|next time|soon|later)|i'?ll see you (in the next (video|one)|next time|soon))$",
  "^please (like|subscribe)( and (share|subscribe))?( to (my|the|our) channel)?$|^don'?t forget to (like|subscribe|hit)|^(that'?s|this is) (all|it) for (today|this video)$",
  "^(thanks|thank you) (so much |very much )?for (watching|listening|joining)( this video| us)?$",
].join("|"), "i");
/**
 * Câu có thể là lời nói THẬT của người đang trò chuyện với trợ lý ("cảm ơn", "cảm ơn bạn", "tạm biệt", "thank you"), nhưng cũng là
 * câu whisper hay bịa trên tiếng ồn. Chỉ bỏ khi KHÔNG có bằng chứng chắc là có tiếng nói (xem `confident` ở dưới).
 */
const WEAK_JUNK = /^(thank(s| you)( (so much|very much))?|you|bye|cảm ơn( rất nhiều)?|hẹn gặp lại)$/i;

export interface CleanOptions {
  /** Có bằng chứng chắc là lời nói thật (đủ dài, whisper tin chắc) → giữ "cảm ơn", "tạm biệt"… thay vì coi là ảo giác. */
  confident?: boolean;
}

export function cleanTranscript(raw: string, o: CleanOptions = {}): string {
  // Whisper khi gặp tiếng ồn/đứt quãng hay lặp một từ vô hạn ("à à à à à…"): từ lặp ≥ 4 lần liên tiếp gộp lại một lần.
  // "Amara.org" có dấu chấm làm bộ tách câu cắt đôi dòng phụ đề: nối lại trước khi tách.
  const t = raw.replace(/amara\.org/gi, "amara_org").replace(/\[[^\]]*\]|\([^)]*\)|♪+/g, " ").replace(/\s+/g, " ").replace(/(^|\s)([\p{L}\p{M}]+)(?:[,.]?\s+\2(?![\p{L}\p{M}])){3,}/giu, "$1$2").trim();
  const sentences = t.match(/[^.!?。]+[.!?。]*/g) ?? [];
  const kept: string[] = [];
  const onlySentence = sentences.length === 1;
  for (const s0 of sentences) {
    const s = s0.trim();
    const core = s.replace(/[.!?。,\s-]+$/g, "").trim();
    if (!core || JUNK_SENTENCE.test(core)) {
      // Câu duy nhất, ngắn, kiểu lời cảm ơn/chào: giữ khi chắc là người nói thật.
      if (core && o.confident && onlySentence && WEAK_JUNK.test(core)) { kept.push(s); continue; }
      continue;
    }
    if (kept.length && kept[kept.length - 1]!.replace(/[.!?。\s]+$/, "").toLowerCase() === core.toLowerCase()) continue;
    kept.push(s);
  }
  return kept.join(" ").trim();
}

export interface VoiceStatus {
  /** Đủ tệp VÀ chạy được (runtime không "missing"/"broken"; chưa thử xong thì chưa chặn). */
  ready: boolean; runtime: RuntimeStatus; hasBinary: boolean; hasModel: boolean; installing: boolean;
  progress?: { step: string; pct: number }; error?: string;
  models: Record<ModelKey, boolean>; vad: boolean;
  gpu: { nvidia: boolean; installed: boolean; failed: boolean };
}
export interface VoicePrefs { lang: "vi" | "en"; quality: VoiceQuality; gpu: boolean }
export interface TranscribeResult { text: string; ms: number; model: string; gpu: boolean; speechMs: number; /** Nghe không chắc (nhỏ/xa/đoán/dài bất thường): nên hỏi lại, đừng tự làm (core/stt-trust.ts). Chữ vẫn giữ. */ lowTrust: boolean; /** lowTrust chỉ vì câu dài (rõ tiếng): lượt người dùng tự mở thì bỏ qua được. */ longOnly?: boolean; /** Đã chạy lại (không gợi ý / ngôn ngữ thứ hai) — đo tần suất. */ retried?: boolean; /** Ngôn ngữ của kết quả (khác ngôn ngữ chọn nếu đã chuyển sang ngôn ngữ thứ hai). */ lang?: "vi" | "en" }
export interface DownloadItem { key: string; name: string; size: string; from: string }

/**
 * Nguồn tên mặc định, lấy từ trạng thái app đã có (không đọc đĩa, không gọi mạng): tên dự án của các phiên agent gần đây.
 * Cố ý KHÔNG đưa cả danh sách ứng dụng của Launcher vào: chưa có thứ hạng theo mức dùng thì chỉ là nhiễu trong khoảng prompt rất ngắn
 * (nguồn có xếp hạng — ứng dụng hay mở, xem app/voice-apps.ts — gắn qua `setVocabProvider`). Nạp lười để module này vẫn chạy được ngoài Electron (test, bench).
 */
export function defaultVocab(): VocabItem[] {
  const out: VocabItem[] = [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const c = require("../app/context") as { store?: { all(): Array<{ cwd?: string; projectName?: string; lastEventAt?: number }> } };
    const sessions = (c.store?.all() ?? []).slice().sort((a, b) => (b.lastEventAt ?? 0) - (a.lastEventAt ?? 0)).slice(0, 8);
    for (const x of sessions) { const n = x.projectName || (x.cwd ? x.cwd.split(/[\\/]/).filter(Boolean).pop() : ""); if (n) out.push({ text: n, weight: 3 }); }
  } catch { /* không có context (chạy ngoài app) */ }
  return out;
}

/** Lỗi nhận dạng có kiểu: `code` đi qua IPC để giao diện báo đúng; `exit` chỉ để ghi log. */
export class VoiceError extends Error {
  constructor(readonly code: SttErrorCode, message: string, readonly exit?: string) { super(message); this.name = "VoiceError"; }
}
/** Một lần chạy whisper-cli không thành. */
interface RunError extends Error { exit?: number | null; spawnCode?: string; timedOut?: boolean }

export interface ProbeResult { state: RuntimeState; code?: string }
const PROBE_TIMEOUT_MS = 20_000;
/** Đang hỏng / chưa rõ thì thử lại sau ngần này (người dùng có thể vừa tự cài thư viện). */
const REPROBE_MS = 10_000;

/** Chạy thử `whisper-cli --help` (không đồng bộ, không nạp mô hình): tệp có đó chưa chắc Windows chạy được. */
export function probeExe(exe: string, ms = PROBE_TIMEOUT_MS): Promise<ProbeResult> {
  return new Promise((res) => {
    let c: ChildProcess | undefined;
    const end = (r: ProbeResult) => { clearTimeout(t); res(r); };
    // Quá hạn (máy bận, phần mềm diệt virus đang quét): chưa kết luận, không chặn.
    const t = setTimeout(() => { end({ state: "unknown" }); try { c?.kill(); } catch { /* đã thoát */ } }, ms);
    t.unref?.();
    try { c = spawn(exe, ["--help"], { cwd: dirname(exe), windowsHide: true, stdio: "ignore" }); }
    catch (e) { end({ state: "broken", code: (e as NodeJS.ErrnoException).code ?? "spawn" }); return; }
    c.on("error", (e: NodeJS.ErrnoException) => end({ state: "broken", code: e.code ?? "spawn" }));
    c.on("close", (code, signal) => end(code === 0 ? { state: "ok" } : { state: isMissingRuntimeExit(code) ? "missing" : "broken", code: formatExit(code ?? signal) }));
  });
}

function runtimeError(state: RuntimeState, code?: string): VoiceError {
  return state === "missing"
    ? new VoiceError("runtime-missing", "Không chạy được nhận dạng giọng nói: máy thiếu Microsoft Visual C++ 2015–2022 (x64). Mở Cài đặt › Trợ lý & Agent › Giọng nói rồi bấm “Sửa ngay”.", code)
    : new VoiceError("runtime-broken", `Không chạy được bộ nhận dạng giọng nói trên máy này (mã ${code ?? "?"}).`, code);
}

const tooSlow = (exit?: string) => new VoiceError("timeout", "Nhận dạng giọng nói quá lâu, đã dừng.", exit);

export interface VoiceDeps {
  probe?: (exe: string) => Promise<ProbeResult>;
  repairRuntime?: typeof installVcRedist;
  /** Thư mục DLL Visual C++ đi kèm app (resources/vcrt). */
  vcrtDir?: string;
  /** Hạn tổng của một lượt nhận dạng (mặc định STT_DEADLINE_MS). */
  sttDeadlineMs?: number;
  /** Nhật ký main: chỉ mã lỗi và mã thoát, không bao giờ có nội dung lời nói. */
  log?: (message: string) => void;
}

export function createVoice(emit: (ev: unknown) => void, deps: VoiceDeps = {}) {
  let installing = false;
  let progress: VoiceStatus["progress"];
  let lastError: string | undefined;
  /** Bản CUDA từng lỗi trên máy này (driver cũ…) → dùng CPU cho tới khi khởi động lại. */
  let gpuFailed = false;
  const nvidia = hasNvidia();
  const log = (m: string) => { try { deps.log?.(m); } catch { /* log hỏng không chặn nhận dạng */ } };

  /* ---- bộ nhận dạng có chạy được không (thiếu Visual C++…): thử một lần, nhớ kết quả ---- */
  let rt: (ProbeResult & { exe: string; at: number }) | null = null;
  let probing: { exe: string; p: Promise<void> } | null = null;
  let repairing: RuntimeStatus["repairing"];
  let repairProblem: RuntimeStatus["problem"];

  function setRuntime(exe: string, r: ProbeResult): void {
    const was = rt?.exe === exe ? rt : null;
    rt = { ...r, exe, at: Date.now() };
    // Chỉ báo giao diện khi điều người dùng thấy đổi: từ chạy được sang hỏng và ngược lại.
    if ((runtimeBroken(rt) || runtimeBroken(was ?? undefined)) && (was?.state !== rt.state || was.code !== rt.code)) push();
  }
  /** Chép DLL Visual C++ còn thiếu vào cạnh whisper (cả bản CPU lẫn GPU); cũng sửa luôn bản đã cài từ trước. */
  function seedRuntime(...exes: Array<string | null>): void {
    let added = false;
    for (const exe of exes) if (exe && seedVcrt(deps.vcrtDir, dirname(exe))) added = true;
    if (!added) return;
    // Kết quả thử và lỗi GPU trước đó có thể chỉ do thiếu DLL: bỏ đi để thử lại.
    gpuFailed = false; probing = null; if (rt) rt.at = 0;
  }
  function probeRuntime(exe: string): Promise<void> {
    seedRuntime(exe, findExe(GPU_DIR));
    if (probing?.exe === exe) return probing.p;
    const p: Promise<void> = (deps.probe ?? probeExe)(exe).catch((): ProbeResult => ({ state: "broken" })).then((r) => {
      if (probing?.p !== p) return probing?.p; // đã bị lượt mới hơn thay thế: ai đang chờ thì chờ luôn lượt đó
      probing = null;
      setRuntime(exe, r);
    });
    probing = { exe, p };
    return p;
  }
  /** Thử lại ngay, bỏ kết quả cũ (sau khi cài/sửa hoặc khi một lượt nhận dạng vừa hỏng). */
  const probeFresh = (exe: string) => { probing = null; return probeRuntime(exe); };
  const stateNow = (exe: string): ProbeResult | null => (rt?.exe === exe ? rt : null);
  function runtimeStatus(exe: string | null): RuntimeStatus {
    if (exe && !installing && !repairing && (rt?.exe !== exe || (rt.state !== "ok" && Date.now() - rt.at >= REPROBE_MS))) void probeRuntime(exe);
    const cur = exe ? stateNow(exe) : null;
    return { state: cur?.state ?? "unknown", ...(cur?.code ? { code: cur.code } : {}), ...(repairing ? { repairing } : {}), ...(repairProblem && cur?.state !== "ok" ? { problem: repairProblem } : {}) };
  }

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
    const runtime = runtimeStatus(d.cpuExe);
    return {
      ready: !!d.cpuExe && hasModel && !runtimeBroken(runtime), runtime, hasBinary: !!d.cpuExe, hasModel, installing, progress, error: lastError,
      models: d.models, vad: d.vad, gpu: { nvidia, installed: !!d.gpuExe, failed: gpuFailed },
    };
  };
  const push = () => emit({ type: "voice", status: status() });
  let lastPush = 0;
  let lastShown = "";
  /** Chỉ gửi khi con số hiện ra thật sự đổi: tải 190 MB có hàng nghìn khúc nhưng giao diện chỉ hiện phần trăm. */
  const pushProgress = () => {
    const n = Date.now(), k = `${progress?.step}|${progress?.pct}`;
    if (k === lastShown || n - lastPush < 250) return;
    lastShown = k; lastPush = n; push();
  };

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

  /** `o.repair`: người dùng tự bấm tải → thiếu thư viện thì cài luôn (Windows hỏi quyền). Việc tự tải nền KHÔNG truyền cờ này. */
  async function install(q: VoiceQuality = "auto", gpu = true, o: { repair?: boolean } = {}): Promise<VoiceStatus> {
    if (installing || repairing) return status();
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
    // Thử chạy bản vừa cài TRƯỚC khi báo xong, để giao diện không kịp thấy "sẵn sàng" giả.
    disk = undefined;
    const exe = findExe(CPU_DIR);
    if (exe) await probeFresh(exe);
    installing = false; progress = undefined; push();
    if (o.repair && !lastError && exe && stateNow(exe)?.state === "missing") return repair();
    return status();
  }

  /** Sửa bộ nhận dạng không chạy được. CHỈ gọi từ cú bấm của người dùng: có thể tải và chạy trình cài Visual C++ (hộp UAC = đồng ý). */
  async function repair(): Promise<VoiceStatus> {
    const exe = findExe(CPU_DIR);
    // Đang tải mô hình vẫn sửa được: trình cài không đụng tới thư mục giọng nói, và trên máy mới việc tải kéo dài rất lâu.
    if (repairing || !exe) return status();
    repairing = { step: "download", pct: 0 }; repairProblem = undefined;
    try {
      push();
      await probeFresh(exe);
      // Đã chạy được (người dùng tự cài), hoặc hỏng vì lý do mà Visual C++ không sửa được: chỉ thử lại.
      if (stateNow(exe)?.state !== "missing") { if (stateNow(exe)?.state === "ok") gpuFailed = false; return status(); }
      const r = await (deps.repairRuntime ?? installVcRedist)((step, pct) => {
        const changed = repairing?.step !== step || pct - (repairing?.pct ?? 0) >= 5;
        if (changed) { repairing = { step, pct }; push(); }
      });
      if (!r.ok) { repairProblem = { kind: r.problem, ...(r.code ? { code: r.code } : {}) }; log(`voice: sửa thư viện không thành: ${r.problem}${r.code ? ` exit=${r.code}` : ""}`); }
      else {
        await probeFresh(exe);
        const s = stateNow(exe);
        if (s?.state === "ok") { gpuFailed = false; stopServer(); }
        else repairProblem = { kind: r.reboot ? "reboot" : "still-broken", ...(s?.code ? { code: s.code } : {}) };
      }
    } catch (e) {
      repairProblem = { kind: "install" };
      log(`voice: sửa thư viện lỗi: ${(e as NodeJS.ErrnoException).code ?? (e as Error).name}`);
    } finally { repairing = undefined; disk = undefined; push(); }
    return status();
  }

  /** Chọn mô hình + bản chạy theo thứ đã cài. "Tự động": có GPU dùng được → Chính xác; không → Nhanh (nếu có). */
  function pick(p: VoicePrefs) {
    const d = scan();
    seedRuntime(d.cpuExe, d.gpuExe); // có thể được gọi trước lần thử đầu tiên
    const gpuOk = p.gpu && !!d.gpuExe && !gpuFailed;
    let m: ModelKey;
    if (p.quality === "fast") m = d.models.fast ? "fast" : "accurate";
    else if (p.quality === "accurate") m = d.models.accurate ? "accurate" : "fast";
    else m = d.models.accurate && (gpuOk || !d.models.fast) ? "accurate" : d.models.fast ? "fast" : "accurate";
    return { model: m, exe: gpuOk ? d.gpuExe! : d.cpuExe, gpu: gpuOk, vad: d.vad, hasModel: d.models[m] };
  }

  function run(exe: string, args: string[], gpu: boolean, signal: AbortSignal): Promise<string> {
    return new Promise<string>((res, rej) => {
      if (signal.aborted) { rej(Object.assign(new Error("quá hạn"), { timedOut: true })); return; }
      const spawnFail = (e: NodeJS.ErrnoException) => rej(Object.assign(new Error(`whisper không khởi chạy được (${e.code ?? "spawn"})`), { spawnCode: e.code ?? "spawn" }));
      let c: ReturnType<typeof spawn>;
      try { c = spawn(exe, args, { cwd: join(exe, ".."), windowsHide: true }); } catch (e) { spawnFail(e as NodeJS.ErrnoException); return; }
      let out = "", err = "", timedOut = false;
      const stop = () => { timedOut = true; c.kill(); };
      const kill = setTimeout(stop, 120_000);
      signal.addEventListener("abort", stop, { once: true });
      const done = () => { clearTimeout(kill); signal.removeEventListener("abort", stop); };
      c.stdout!.on("data", (d: Buffer) => (out += d.toString("utf8")));
      c.stderr!.on("data", (d: Buffer) => (err += d.toString("utf8")));
      c.on("error", (e) => { done(); spawnFail(e); });
      c.on("close", (code) => { done(); code === 0 ? res(out) : rej(Object.assign(new Error(`whisper${gpu ? " (GPU)" : ""} lỗi (${formatExit(code)}): ${err.slice(-160)}`), { exit: code, timedOut })); });
    });
  }

  /** Lỗi của whisper-cli → lỗi có kiểu. Không phải mã "thiếu thư viện" thì chạy thử lại để biết exe hỏng hay chỉ lượt này hỏng. */
  async function classify(e: unknown): Promise<VoiceError> {
    const x = e as RunError;
    const exit = x.spawnCode ?? (x.exit === undefined ? undefined : formatExit(x.exit));
    if (x.timedOut) return tooSlow(exit);
    const exe = findExe(CPU_DIR);
    if (exe && (isMissingRuntimeExit(x.exit) || x.spawnCode)) {
      const state: RuntimeState = isMissingRuntimeExit(x.exit) ? "missing" : "broken";
      probing = null;
      setRuntime(exe, { state, code: exit });
      return runtimeError(state, exit);
    }
    if (exe) {
      await probeFresh(exe);
      const s = stateNow(exe);
      if (s && runtimeBroken(s)) return runtimeError(s.state, s.code);
    }
    return new VoiceError("stt-failed", (e as Error).message, exit);
  }

  type Sel = ReturnType<typeof pick>;
  /** Tham số nhận dạng chung cho whisper-cli và whisper-server (server mặc định greedy → đặt beam 5 như cli). */
  const flags = (s: Sel, lang: string) => [
    "-m", join(VOICE_DIR, MODELS[s.model].file), "-l", lang, "-nt", "-nth", "0.6", "-bs", "5", "-bo", "5",
    // VAD (Silero) giữ lại vì nó chặn whisper bịa chữ trên tiếng ồn (bỏ VAD: 6/6 bản ghi chỉ có ồn ra "Hãy subscribe…").
    // Nhưng tham số cũ (ngưỡng 0,5, đệm 300 ms, lặng 600 ms) cắt âm đầu yếu và chẻ câu: đo trên 24 câu lệnh tiếng Việt,
    // large-v3-turbo, WER 19,7% → 6,2% với ngưỡng 0,35 + đệm 500 ms + chỉ tách khi lặng ≥ 1 s; tiếng ồn vẫn 0/6 ra chữ.
    ...(s.vad ? ["--vad", "-vm", join(VOICE_DIR, VAD.file), "-vt", "0.35", "-vp", "500", "-vsd", "1000"] : []),
    "-t", String(s.gpu ? 4 : Math.max(2, Math.min(8, availableParallelism() - 2))),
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
      // -nlp: verbose_json (để lấy độ tin cậy từng đoạn) mặc định tính thêm xác suất ngôn ngữ = thêm một lượt encoder, +≈500 ms/câu (đo trên máy này).
      const proc = spawn(exe, [...flags(sel, lang), ...(LEGACY() ? [] : ["-nlp"]), "--host", "127.0.0.1", "--port", String(s.port)], { cwd: join(exe, ".."), windowsHide: true, stdio: "ignore" });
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

  /** Độ tin cậy do whisper-server báo (verbose_json); null nếu không có (whisper-cli). */
  interface Conf { avgLogprob: number; noSpeech: number; segments: number }
  interface Heard { text: string; conf: Conf | null }
  async function inferServer(s: Server, wav: Uint8Array, lang: string, prompt: string, signal: AbortSignal): Promise<Heard> {
    await s.ready;
    const legacy = LEGACY();
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "utt.wav");
    fd.append("language", lang);
    if (prompt) fd.append("prompt", prompt);
    fd.append("response_format", legacy ? "json" : "verbose_json");
    const r = await fetch(`http://127.0.0.1:${s.port}/inference`, { method: "POST", body: fd, signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) });
    const j = (await r.json().catch(() => ({}))) as { text?: string; error?: string; segments?: Array<{ text?: string; avg_logprob?: number; no_speech_prob?: number }> };
    if (!r.ok || j.error || typeof j.text !== "string") throw new Error(`whisper-server lỗi (${r.status}): ${j.error ?? ""}`.slice(0, 200));
    touch(s);
    const segs = Array.isArray(j.segments) ? j.segments : [];
    if (legacy || !segs.length) return { text: j.text, conf: null };
    // Đoạn mà whisper vừa cho xác suất "không có tiếng nói" cao vừa tự chấm thấp = ảo giác trên tiếng ồn (quy tắc của chính whisper.cpp), bỏ đoạn đó.
    const live = segs.filter((g) => !((g.no_speech_prob ?? 0) > 0.6 && (g.avg_logprob ?? 0) < -1.0));
    const nz = (f: (g: (typeof segs)[number]) => number) => (live.length ? live.reduce((a, g) => a + f(g), 0) / live.length : 0);
    return { text: live.map((g) => g.text ?? "").join(""), conf: { avgLogprob: nz((g) => g.avg_logprob ?? 0), noSpeech: nz((g) => g.no_speech_prob ?? 0), segments: live.length } };
  }

  /** Nguồn tên riêng động. Mặc định: lấy lười từ trạng thái app (phiên/dự án, chỉ mục ứng dụng) — lỗi hoặc ngoài Electron thì rỗng. */
  let vocabProvider: VocabProvider = defaultVocab;
  let appProvider: AppProvider = () => [];
  const appsNow = (): ReadonlyArray<AppCandidate & { weight?: number }> => { try { return appProvider(); } catch { return []; } };
  let vocabCache: { at: number; lang: string; prompt: string } | null = null;
  /** Prompt cho `lang`: bản cũ khi LEGACY; còn lại = phần cố định + tên động (nhớ 20 s: không quét lại mỗi câu). */
  function promptFor(lang: VoicePrefs["lang"]): string {
    if (LEGACY()) return VOCAB_PROMPT[lang] ?? "";
    const now = Date.now();
    if (vocabCache && vocabCache.lang === lang && now - vocabCache.at < 20_000) return vocabCache.prompt;
    let items: ReadonlyArray<VocabItem | string> = [];
    try { items = vocabProvider(); } catch { /* không có nguồn: chỉ dùng phần cố định */ }
    const prompt = buildPrompt(lang, items, undefined, appsNow()) || BASE_PROMPT[lang] || "";
    vocabCache = { at: now, lang, prompt };
    return prompt;
  }

  /** Chữ trợ lý vừa đọc to: để bỏ tiếng của chính nó lọt vào mic (core/stt-echo.ts). */
  const echo = new EchoMemory();
  /** Mức giọng quen thuộc của người dùng (đỉnh thô), chỉ giữ trong RAM. */
  let userPeak = 0;
  /** Gửi mô hình dò tiếng nói cho cửa sổ (nó không đọc được đĩa); cửa sổ nào đã có thì bỏ qua. */
  let vadBytes: Uint8Array | null = null;
  function sendVad(): void {
    try { vadBytes ??= new Uint8Array(readFileSync(join(VOICE_DIR, VAD.file))); } catch { return; /* chưa tải: cửa sổ đo mức âm như cũ */ }
    emit({ type: "vad-model", bytes: vadBytes });
  }

  /** Bắt đầu nạp mô hình sẵn (gọi khi bấm mic) để lúc nói xong chỉ còn bước nhận dạng. */
  function warm(p: VoicePrefs): void {
    if (!LEGACY()) sendVad();
    if (rt && runtimeBroken(rt)) return; // biết chắc không chạy được: khỏi dựng server để nó chết ngay
    try { ensureServer(pick(p), p.lang)?.ready.catch(() => { /* transcribe sẽ quay về whisper-cli */ }); } catch { /* bỏ qua */ }
  }

  /** Nhận WAV 16 kHz mono; cắt im lặng + chuẩn hoá âm lượng; nhận dạng. Qua server: không ghi ra đĩa; qua cli: file tạm xoá ngay. */
  async function transcribe(wav: Buffer, p: VoicePrefs): Promise<TranscribeResult> {
    // Quá hạn: tắt đúng thứ đang chạy (cli qua signal, server thì tắt hẳn) để lượt nói sau không phải xếp hàng sau lượt này.
    const limit = new AbortController();
    const timer = setTimeout(() => { limit.abort(); stopServer(); }, deps.sttDeadlineMs ?? STT_DEADLINE_MS);
    try { return await recognize(wav, p, limit.signal); }
    catch (e) {
      const err = limit.signal.aborted ? tooSlow() : e instanceof VoiceError ? e : new VoiceError("stt-failed", (e as Error).message, (e as NodeJS.ErrnoException).code);
      log(`stt: ${err.code}${err.exit ? ` exit=${err.exit}` : ""}`);
      throw err;
    } finally { clearTimeout(timer); }
  }

  async function recognize(wav: Buffer, p: VoicePrefs, signal: AbortSignal): Promise<TranscribeResult> {
    const t0 = Date.now();
    let sel = pick(p);
    if (!sel.exe || !sel.hasModel) throw new VoiceError("not-installed", "Chưa cài giọng nói. Vào Cài đặt › Trợ lý & Agent › Giọng nói để tải.");
    // Đã biết là không chạy được: thử lại một lần (rất nhanh) rồi báo đúng lỗi, khỏi dựng server và chạy cli vô ích.
    const cpu = findExe(CPU_DIR);
    if (cpu && runtimeBroken(stateNow(cpu) ?? undefined)) {
      await probeFresh(cpu);
      const s = stateNow(cpu);
      if (s && runtimeBroken(s)) throw runtimeError(s.state, s.code);
    }
    const pcm = parseWav16(new Uint8Array(wav.buffer, wav.byteOffset, wav.byteLength));
    if (!pcm) throw new VoiceError("bad-audio", "Âm thanh không đúng định dạng");
    const prep = prepareSpeech(pcm);
    const base = { model: MODELS[sel.model].label, gpu: sel.gpu, speechMs: prep.speechMs };
    /** Lúc người nói cất tiếng (bản ghi vừa kết thúc khi tới đây): để lọc vọng không nuốt câu nói sau khi loa đã im. */
    const heardAt = t0 - (pcm.samples.length / pcm.rate) * 1000 + prep.onsetMs;
    /** Chữ cuối + cờ tin cậy (và học mức giọng từ câu tin được). */
    const said = (text: string, conf: Conf | null): { text: string; lowTrust: boolean; longOnly?: true } => {
      if (!text) return { text, lowTrust: false };
      const heard = { peak: prep.peak, speechMs: prep.speechMs };
      const judged = { ...heard, avgLogprob: conf?.avgLogprob ?? null, noSpeech: conf?.noSpeech ?? null, userPeak };
      const lowTrust = isLowTrust(judged);
      userPeak = nextUserPeak(userPeak, heard, lowTrust);
      return { text, lowTrust, ...(isLongOnly(judged) ? { longOnly: true as const } : {}) };
    };
    // Dưới 0,25 s có tiếng: chỉ là tiếng động, không đưa vào whisper (tránh câu bịa).
    if (prep.speechMs < 250) return { text: "", lowTrust: false, ms: Date.now() - t0, ...base };
    const bytes = encodeWav16(prep.pcm);
    const prompt = promptFor(p.lang);
    const legacy = LEGACY();
    /** Dọn chữ thô → chữ cuối. `conf` (chỉ có từ server) cho phép giữ "cảm ơn"/"tạm biệt" khi chắc là người nói thật. */
    const finish = (raw: string, conf: Conf | null, lang: VoicePrefs["lang"] = p.lang) => {
      const confident = !legacy && !!conf && prep.speechMs >= 500 && conf.noSpeech < 0.3 && conf.avgLogprob > -0.8;
      const t = cleanTranscript(raw, { confident });
      return legacy ? t : polishTranscript(t, { vi: lang === "vi", apps: appsNow() });
    };
    const srv = ensureServer(sel, p.lang);
    if (srv) {
      try {
        let h = await inferServer(srv, bytes, p.lang, prompt, signal);
        let text = finish(h.text, h.conf), retried = false, lang: VoicePrefs["lang"] = p.lang;
        // Chữ nằm gọn trong gợi ý: có thể whisper chép lại gợi ý (câu ngắn/âm yếu), cũng có thể người dùng nói thật ("hẹn giờ", "cuộc họp").
        // Nghe lại không gợi ý để phân xử; câu ngắn cũng vậy, nếu không thì lời thật bị bỏ luôn.
        if (!legacy && text && isPromptEcho(text, prompt)) { retried = true; h = await inferServer(srv, bytes, p.lang, "", signal); text = finish(h.text, h.conf); }
        // Chỉ nghe thấy tiếng của chính trợ lý → trả rỗng ngay, KHÔNG thử lại (bản dịch sang ngôn ngữ kia sẽ lọt qua bộ lọc).
        if (text && !echo.strip(text, Date.now(), heardAt)) return { text: "", lowTrust: false, ms: Date.now() - t0, ...base };
        // Ngôn ngữ thứ hai (core/stt-lang.ts): rỗng hoặc whisper tự thấy đoán → thử ngôn ngữ kia, chọn bản tin cậy hơn.
        if (!legacy && shouldTryOtherLang({ text, logprob: h.conf?.avgLogprob ?? null }, prep.speechMs)) {
          const alt = otherLang(p.lang);
          const altPrompt = promptFor(alt);
          try {
            const h2 = await inferServer(srv, bytes, alt, altPrompt, signal);
            let t2 = finish(h2.text, h2.conf, alt);
            if (t2 && isPromptEcho(t2, altPrompt)) t2 = "";
            if (preferOther({ text, logprob: h.conf?.avgLogprob ?? null }, { text: t2, logprob: h2.conf?.avgLogprob ?? null }, alt)) { text = t2; h = h2; lang = alt; retried = true; }
          } catch { /* ngôn ngữ thứ hai lỗi: giữ kết quả chính */ }
        }
        // Gợi ý từ vựng đôi khi làm whisper bỏ trắng cả câu dù rõ ràng có tiếng nói: chạy lại không gợi ý.
        if (!text && !retried && prep.speechMs >= RETRY_NO_HINT_MS) { retried = true; h = await inferServer(srv, bytes, p.lang, "", signal); text = finish(h.text, h.conf); }
        return { ...said(echo.strip(text, Date.now(), heardAt), h.conf), ms: Date.now() - t0, ...base, retried, lang };
      }
      catch {
        if (server === srv) stopServer();
        if (signal.aborted) throw tooSlow(); // hết hạn tổng: không chạy lại bằng cli
        /* còn lại: quay về whisper-cli bên dưới */
      }
    }
    const tmp = join(VOICE_DIR, `utt-${Date.now()}.wav`);
    writeFileSync(tmp, bytes);
    const args = (s: Sel, hint = true) => [...flags(s, p.lang), ...(hint && prompt ? ["--prompt", prompt] : []), "-f", tmp, "-np"];
    try {
      let out: string;
      try { out = await run(sel.exe!, args(sel), sel.gpu, signal); }
      catch (e) {
        if (!sel.gpu || signal.aborted) throw e;
        sel = pick({ ...p, gpu: false });
        if (!sel.exe) throw e;
        out = await run(sel.exe, args(sel), false, signal);
        // Chỉ đổ cho GPU khi CPU chạy được: thiếu thư viện thì cả hai cùng hỏng, không được khoá GPU sau khi sửa.
        gpuFailed = true; push();
      }
      let text = finish(out, null), retried = false;
      if (!text && prep.speechMs >= RETRY_NO_HINT_MS) { retried = true; text = finish(await run(sel.exe!, args(sel, false), sel.gpu, signal), null); }
      return { ...said(echo.strip(text, Date.now(), heardAt), null), ms: Date.now() - t0, model: MODELS[sel.model].label, gpu: sel.gpu, speechMs: prep.speechMs, retried };
    } catch (e) { throw await classify(e); }
    finally { rmSync(tmp, { force: true }); }
  }

  const mod: MainModule & {
    status: typeof status; install: typeof install; repair: typeof repair; transcribe: typeof transcribe; plan: typeof plan; uninstall(): void; cleanTemp(): void; warm: typeof warm; noteSpoken(text: string, playMs?: number): void; setVocabProvider(f: VocabProvider): void; setAppProvider(f: AppProvider): void; active(p: VoicePrefs): { model: string; gpu: boolean } | null;
  } = {
    id: "voice",
    requiredPermissions: ["Micro (chỉ khi bạn bấm nút mic). Âm thanh được nhận dạng trên máy, không gửi đi và không lưu lại"],
    start() {}, stop() { stopServer(); },
    cleanTemp() {
      // Dọn tệp ghi âm tạm còn sót nếu lần trước app bị tắt giữa chừng lúc đang nhận dạng.
      try { for (const f of readdirSync(VOICE_DIR)) if (/^utt-\d+\.wav$/.test(f)) rmSync(join(VOICE_DIR, f), { force: true }); } catch { /* chưa có thư mục */ }
    },
    status, install, repair, transcribe, plan, warm,
    /** Gọi mỗi khi trợ lý bắt đầu đọc to một đoạn; `playMs` = đoạn tiếng dài bao lâu. */
    noteSpoken(text: string, playMs?: number) { echo.said(text, Date.now(), playMs); },
    setVocabProvider(f: VocabProvider) { vocabProvider = f; vocabCache = null; },
    setAppProvider(f: AppProvider) { appProvider = f; vocabCache = null; },
    active(p) { const s = pick(p); return s.exe && s.hasModel ? { model: MODELS[s.model].label, gpu: s.gpu } : null; },
    uninstall() { stopServer(); if (VOICE_DIR === join(DATA_DIR, "voice")) rmSync(VOICE_DIR, { recursive: true, force: true }); disk = undefined; rt = null; probing = null; repairProblem = undefined; push(); },
  };
  return mod;
}
