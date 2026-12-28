import { execFile, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import { DATA_DIR } from "../paths";
import { sha256File } from "./voice";
import { seedVcrt } from "./vcrt";
import { downloadName, type Lang } from "../../core/labels";
import { prepareForSpeech, ttsRawFromEnv } from "../../core/tts-normalize-vi";

/**
 * Giọng đọc tiếng Việt chạy HOÀN TOÀN trên máy bằng Piper (không gửi chữ đi đâu).
 * Model Claude chỉ trả về chữ; Windows không có giọng tiếng Việt cho trình duyệt, nên cần tải một lần:
 *   - piper_windows_amd64.zip (~21 MB) từ github.com/rhasspy/piper (bản 2023.11.14-2), SHA-256 ghim cứng bên dưới
 *   - vi_VN-vais1000-medium.onnx (~60 MB) từ huggingface.co/rhasspy/piper-voices, SHA-256 ghim cứng bên dưới
 * Tất cả nằm trong ~/.agent-island/tts (xoá thư mục này là gỡ sạch).
 */
export const TTS_DIR = join(DATA_DIR, "tts");
const PIPER_URL = "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip";
const PIPER_SHA = "f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea";
const VOICE = "vi_VN-vais1000-medium";
// Ghim thẻ v1.0.0: bản trên nhánh main đã huấn luyện lại cho Piper 1.5 (âm vị nhiều ký tự, "vowel_clusters"),
// piper.exe 2023.11.14-2 đọc vào là thoát với lỗi '"aɪ" is not a single codepoint'.
const VOICE_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/vi/vi_VN/vais1000/medium/";
const VOICE_SHA = "ec7c89e2c85f4d1edc24b6120c18aaf1bda614f06b511567eb9c7c0de15e2dab";
const VOICE_JSON_SHA = "fafb9da1354ed4b77c31af228ed41fb41cd825c14cffa105454b25e6ae751ee0";
const BIN_DIR = join(TTS_DIR, "piper");
const MODEL = join(TTS_DIR, `${VOICE}.onnx`);
const OUT_DIR = join(TTS_DIR, "out");

export const TTS_DOWNLOAD_INFO = {
  items: [
    { name: "Piper (piper_windows_amd64.zip)", size: "≈ 21 MB", from: "github.com/rhasspy/piper (releases)" },
    { name: downloadName("vi", "voice", VOICE), size: "≈ 60 MB", from: "huggingface.co/rhasspy/piper-voices" },
  ],
  dir: TTS_DIR,
};

export interface TtsStatus { ready: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string }

const exePath = () => { const p = join(BIN_DIR, "piper.exe"); return existsSync(p) ? p : null; };
/** Có mô hình và đúng tệp cấu hình đã ghim (máy cài bản main cũ không đọc được sẽ bị coi là chưa cài và tải lại). */
const hasModel = () => existsSync(MODEL) && statSync(MODEL).size > 50_000_000 && existsSync(MODEL + ".json")
  && createHash("sha256").update(readFileSync(MODEL + ".json")).digest("hex") === VOICE_JSON_SHA;

async function download(url: string, dest: string, onProgress: (pct: number) => void): Promise<void> {
  const r = await fetch(url, { redirect: "follow", headers: { "user-agent": "agent-island" } });
  if (!r.ok || !r.body) throw new Error(`Tải thất bại (${r.status}) ${new URL(url).host}`);
  const total = Number(r.headers.get("content-length") ?? 0);
  let done = 0;
  const src = Readable.fromWeb(r.body as never);
  src.on("data", (c: Buffer) => { done += c.length; if (total) onProgress(Math.round((done / total) * 100)); });
  await pipeline(src, createWriteStream(dest));
}

export function createTts(emit: (ev: unknown) => void, deps: { vcrtDir?: string } = {}) {
  let installing = false;
  let progress: TtsStatus["progress"];
  let lastError: string | undefined;
  // Kết quả quét đĩa lưu đệm: snapshot gọi status() rất thường xuyên.
  let readyCache: boolean | undefined;
  const isReady = () => (readyCache ??= process.platform === "win32" && !!exePath() && hasModel());
  const status = (): TtsStatus => ({ ready: isReady(), installing, progress, error: lastError });
  const push = () => emit({ type: "tts", status: status() });
  let lastPush = 0;
  const setProgress = (step: string, pct: number) => { progress = { step, pct }; const n = Date.now(); if (n - lastPush > 250 || pct >= 100) { lastPush = n; push(); } };

  async function install(): Promise<TtsStatus> {
    if (installing || process.platform !== "win32") return status();
    installing = true; lastError = undefined; setProgress("Chuẩn bị", 0);
    try {
      mkdirSync(TTS_DIR, { recursive: true });
      if (!exePath()) {
        const zip = join(TTS_DIR, "piper.zip");
        await download(PIPER_URL, zip, (p) => setProgress("Tải Piper", p));
        if ((await sha256File(zip)) !== PIPER_SHA) { rmSync(zip, { force: true }); throw new Error("SHA-256 của Piper không khớp; đã huỷ"); }
        const tmp = join(TTS_DIR, "x");
        rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
        await new Promise<void>((res, rej) => execFile(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", tmp], { windowsHide: true, timeout: 60_000 }, (e) => (e ? rej(e) : res())));
        rmSync(zip, { force: true });
        rmSync(BIN_DIR, { recursive: true, force: true });
        renameSync(join(tmp, "piper"), BIN_DIR);
        rmSync(tmp, { recursive: true, force: true });
        if (!exePath()) throw new Error("Giải nén xong nhưng không thấy piper.exe");
      }
      if (!hasModel()) {
        const part = MODEL + ".part";
        await download(VOICE_BASE + `${VOICE}.onnx`, part, (p) => setProgress("Tải giọng tiếng Việt", p));
        setProgress("Kiểm tra toàn vẹn", 100);
        if ((await sha256File(part)) !== VOICE_SHA) { rmSync(part, { force: true }); throw new Error("SHA-256 của giọng đọc không khớp; đã huỷ"); }
        const js = MODEL + ".json.part";
        await download(VOICE_BASE + `${VOICE}.onnx.json`, js, () => {});
        if (statSync(js).size > 65_536 || (await sha256File(js)) !== VOICE_JSON_SHA) { rmSync(js, { force: true }); throw new Error("SHA-256 của cấu hình giọng không khớp; đã huỷ"); }
        rmSync(MODEL, { force: true }); renameSync(part, MODEL);
        rmSync(MODEL + ".json", { force: true }); renameSync(js, MODEL + ".json");
      }
    } catch (e) { lastError = (e as Error).message; }
    installing = false; progress = undefined; readyCache = undefined; push();
    return status();
  }

  // Một tiến trình Piper sống lâu (mô hình chỉ nạp một lần): mỗi dòng chữ vào → một file WAV, Piper in đường dẫn ra stdout.
  let proc: ChildProcessWithoutNullStreams | null = null;
  let buf = "";
  let warmed = false;
  // Hết hạn thì gỡ khỏi hàng đợi và giết Piper (dòng đến muộn sẽ không bị giao nhầm cho yêu cầu sau).
  const waiters = createLineWaiters(() => { proc?.kill(); });
  function ensure(): ChildProcessWithoutNullStreams {
    if (proc && proc.exitCode === null && !proc.stdin.destroyed) return proc;
    const exe = exePath();
    if (!exe || !hasModel()) throw new Error("Chưa cài giọng đọc tiếng Việt. Vào Cài đặt › Trợ lý & Agent › Giọng nói để tải.");
    seedVcrt(deps.vcrtDir, BIN_DIR); // Piper cũng cần thư viện Visual C++
    rmSync(OUT_DIR, { recursive: true, force: true }); mkdirSync(OUT_DIR, { recursive: true });
    const p = spawn(exe, ["-m", MODEL, "--output_dir", OUT_DIR, "--sentence_silence", "0.15", "-q"], { cwd: BIN_DIR, windowsHide: true });
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) waiters.feed(line); }
    });
    p.stderr.on("data", () => {});
    p.on("error", () => {});
    p.stdin.on("error", () => {});
    p.on("close", () => { proc = null; buf = ""; warmed = false; waiters.flush(); });
    proc = p;
    return p;
  }

  /** Đọc một đoạn chữ thành WAV (bytes). Chuỗi ngắn gọn từng câu để có tiếng sớm. */
  async function speak(text: string): Promise<Buffer> {
    // Viết lại số, ngày giờ, tiền, đơn vị, viết tắt, từ mượn, đường dẫn, emoji… thành cách đọc tiếng Việt (core/tts-normalize-vi.ts).
    // AGENT_ISLAND_TTS_RAW=1 = công tắc khẩn: đọc nguyên văn. Piper đọc MỘT dòng cho một yêu cầu nên luôn gộp xuống dòng.
    const clean = prepareForSpeech(text, "vi", { raw: ttsRawFromEnv(process.env) }).replace(/[\r\n]+/g, " ").slice(0, 1200);
    if (!clean) throw new Error("Không có chữ để đọc");
    const p = ensure();
    const pending = waiters.wait(30_000);
    p.stdin.write(clean + "\n");
    const path = await pending;
    if (!path || !existsSync(path)) throw new Error("Piper không tạo được âm thanh");
    try { return readFileSync(path); } finally { rmSync(path, { force: true }); }
  }

  /**
   * Khởi động trước khi bắt đầu nói trực tiếp: nạp mô hình + chạy suy luận thử MỘT lần (nhiều trăm ms lần đầu) để câu đầu tiên không phải gánh.
   * Chỉ chạy trên máy này, không mạng, không tốn token; chữ thử bị bỏ. Gọi nhiều lần an toàn.
   */
  async function warm(): Promise<void> {
    if (warmed || !isReady()) return;
    warmed = true;
    try { await speak("Xin chào."); } catch { warmed = false; }
  }

  return {
    status, install, speak, warm, info: TTS_DOWNLOAD_INFO,
    infoFor: (lang: Lang) => ({ ...TTS_DOWNLOAD_INFO, items: TTS_DOWNLOAD_INFO.items.map((i, n) => (n === 1 ? { ...i, name: downloadName(lang, "voice", VOICE) } : i)) }),
    stop() { proc?.kill(); proc = null; },
    uninstall() { proc?.kill(); proc = null; rmSync(TTS_DIR, { recursive: true, force: true }); readyCache = undefined; push(); },
  };
}

/** Hàng đợi người chờ dòng kết quả của Piper (FIFO). Quá hạn: tự gỡ khỏi hàng, báo `onTimeout` (để giết tiến trình lệch nhịp). */
export function createLineWaiters(onTimeout?: () => void) {
  const q: Array<{ res: (v: string | null) => void; t: ReturnType<typeof setTimeout> }> = [];
  return {
    wait(ms: number): Promise<string | null> {
      return new Promise((res) => {
        const w = { res, t: setTimeout(() => { const i = q.indexOf(w); if (i >= 0) q.splice(i, 1); res(null); onTimeout?.(); }, ms) };
        q.push(w);
      });
    },
    feed(line: string) { const w = q.shift(); if (w) { clearTimeout(w.t); w.res(line); } },
    flush() { for (const w of q.splice(0)) { clearTimeout(w.t); w.res(null); } },
    size: () => q.length,
  };
}

/** Dọn file WAV sót lại (nếu app bị tắt giữa chừng). */
export function cleanTtsOut() { try { for (const f of readdirSync(OUT_DIR)) rmSync(join(OUT_DIR, f), { force: true }); } catch { /* chưa có */ } }
