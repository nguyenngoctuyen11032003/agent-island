import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DATA_DIR } from "../paths";
import type { MainModule } from "./host";

/**
 * Giọng nói → chữ chạy HOÀN TOÀN trên máy bằng whisper.cpp (không gửi âm thanh đi đâu).
 * Windows không có bộ nhận dạng tiếng Việt sẵn, nên cần tải một lần (có xác nhận của bạn):
 *   - whisper-bin-x64.zip (~9 MB) từ GitHub releases của ggml-org/whisper.cpp, kiểm SHA-256 theo GitHub
 *   - ggml-small-q5_1.bin (~181 MB) từ huggingface.co/ggerganov/whisper.cpp, kiểm SHA-256 theo Hugging Face
 * Cả hai nằm trong ~/.agent-island/voice (xoá thư mục này là gỡ sạch).
 */
export const VOICE_DIR = process.env.AGENT_ISLAND_VOICE_DIR || join(DATA_DIR, "voice");
const MODEL_NAME = "ggml-small-q5_1.bin";
const MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL_NAME}`;
const MODEL_FILE = join(VOICE_DIR, MODEL_NAME);
const BIN_DIR = join(VOICE_DIR, "whisper");

export const VOICE_DOWNLOAD_INFO = {
  hosts: ["api.github.com", "github.com", "huggingface.co"],
  items: [
    { name: "whisper.cpp (whisper-bin-x64.zip)", size: "≈ 9 MB", from: "github.com/ggml-org/whisper.cpp (releases)" },
    { name: `Mô hình ${MODEL_NAME}`, size: "≈ 181 MB", from: "huggingface.co/ggerganov/whisper.cpp" },
  ],
  dir: VOICE_DIR,
};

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

/** Whisper hay "bịa" câu quen thuộc khi chỉ có tiếng ồn: loại các câu đó và các thẻ [..] / (..). */
export function cleanTranscript(raw: string): string {
  const t = raw.replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  const junk = /^(thank(s| you)( for watching)?\.?|cảm ơn( các bạn)?( đã (theo dõi|xem)( video)?)?\.?|hẹn gặp lại( các bạn)?( trong những video (sau|tiếp theo))?\.?|đăng ký kênh.*|subtitles? by.*|\.+|you\.?)$/i;
  return junk.test(t) ? "" : t;
}

export interface VoiceStatus { ready: boolean; hasBinary: boolean; hasModel: boolean; installing: boolean; progress?: { step: string; pct: number }; error?: string }

export function createVoice(emit: (ev: unknown) => void) {
  let installing = false;
  let progress: VoiceStatus["progress"];
  let lastError: string | undefined;

  const scan = () => ({
    hasBinary: !!findExe(BIN_DIR),
    hasModel: existsSync(MODEL_FILE) && statSync(MODEL_FILE).size > 100_000_000,
  });
  // Đang cài: dùng kết quả quét đĩa đã lưu, tránh readdir/stat đệ quy theo từng chunk tải.
  let disk: ReturnType<typeof scan> | undefined;
  const status = (): VoiceStatus => {
    const d = installing && disk ? disk : (disk = scan());
    return { ready: d.hasBinary && d.hasModel, ...d, installing, progress, error: lastError };
  };
  const push = () => emit({ type: "voice", status: status() });
  // Tiến độ tải: gửi IPC tối đa mỗi 250 ms.
  let lastPush = 0;
  const pushProgress = () => { const n = Date.now(); if (n - lastPush < 250) return; lastPush = n; push(); };

  async function install(): Promise<VoiceStatus> {
    if (installing) return status();
    installing = true; lastError = undefined; progress = { step: "Chuẩn bị", pct: 0 }; push();
    try {
      mkdirSync(VOICE_DIR, { recursive: true });
      if (!findExe(BIN_DIR)) {
        progress = { step: "Tìm bản whisper.cpp", pct: 0 }; push();
        const rel = (await (await fetch("https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10", { headers: { "user-agent": "agent-island", accept: "application/vnd.github+json" } })).json()) as Array<{ assets: Array<{ name: string; browser_download_url: string; digest?: string }> }>;
        const asset = rel.flatMap((r) => r.assets ?? []).find((a) => a.name === "whisper-bin-x64.zip");
        if (!asset) throw new Error("Không thấy whisper-bin-x64.zip trong các bản phát hành gần đây");
        const zip = join(VOICE_DIR, "whisper-bin-x64.zip");
        await download(asset.browser_download_url, zip, (d, t) => { progress = { step: "Tải whisper.cpp", pct: t ? Math.round((d / t) * 100) : 0 }; pushProgress(); });
        const want = asset.digest?.replace(/^sha256:/, "");
        if (!want) throw new Error("GitHub không cung cấp SHA-256 cho tệp này; dừng để an toàn");
        const got = await sha256File(zip);
        if (got !== want) { rmSync(zip, { force: true }); throw new Error("SHA-256 của whisper.cpp không khớp với GitHub; đã huỷ"); }
        rmSync(BIN_DIR, { recursive: true, force: true }); mkdirSync(BIN_DIR, { recursive: true });
        await new Promise<void>((res, rej) => execFile(process.platform === "win32" ? "tar.exe" : "tar", ["-xf", zip, "-C", BIN_DIR], { windowsHide: true, timeout: 60_000 }, (e) => (e ? rej(e) : res())));
        rmSync(zip, { force: true });
        if (!findExe(BIN_DIR)) throw new Error("Giải nén xong nhưng không thấy whisper-cli");
      }
      if (!scan().hasModel) {
        progress = { step: "Lấy mã kiểm tra mô hình", pct: 0 }; push();
        const head = await fetch(MODEL_URL, { method: "HEAD", redirect: "manual", headers: { "user-agent": "agent-island" } });
        const want = (head.headers.get("x-linked-etag") ?? "").replace(/"/g, "");
        if (!/^[0-9a-f]{64}$/.test(want)) throw new Error("Hugging Face không cung cấp SHA-256 cho mô hình; dừng để an toàn");
        const part = MODEL_FILE + ".part";
        await download(MODEL_URL, part, (d, t) => { progress = { step: "Tải mô hình giọng nói", pct: t ? Math.round((d / t) * 100) : 0 }; pushProgress(); });
        progress = { step: "Kiểm tra toàn vẹn", pct: 100 }; push();
        if ((await sha256File(part)) !== want) { rmSync(part, { force: true }); throw new Error("SHA-256 của mô hình không khớp; đã huỷ"); }
        rmSync(MODEL_FILE, { force: true });
        renameSync(part, MODEL_FILE);
      }
    } catch (e) { lastError = (e as Error).message; }
    installing = false; progress = undefined; push();
    return status();
  }

  /** Nhận WAV 16 kHz mono; trả văn bản. File tạm bị xoá ngay sau khi nhận dạng. */
  async function transcribe(wav: Buffer, lang: "vi" | "en"): Promise<string> {
    const exe = findExe(BIN_DIR);
    if (!exe || !status().hasModel) throw new Error("Chưa cài giọng nói. Vào Cài đặt › Giọng nói để tải.");
    const tmp = join(VOICE_DIR, `utt-${Date.now()}.wav`);
    writeFileSync(tmp, wav);
    try {
      return await new Promise<string>((res, rej) => {
        const c = spawn(exe, ["-m", MODEL_FILE, "-f", tmp, "-l", lang, "-nt", "-np", "-nth", "0.6", ...(lang === "vi" ? ["--prompt", "Xin chào. Nhắc tôi lúc ba giờ chiều mai họp nhóm."] : []), "-t", String(Math.max(2, Math.min(8, cpus().length - 2)))], { cwd: join(exe, ".."), windowsHide: true });
        let out = "", err = "";
        const kill = setTimeout(() => c.kill(), 90_000);
        c.stdout.on("data", (d: Buffer) => (out += d.toString("utf8")));
        c.stderr.on("data", (d: Buffer) => (err += d.toString("utf8")));
        c.on("error", rej);
        c.on("close", (code) => { clearTimeout(kill); code === 0 ? res(cleanTranscript(out)) : rej(new Error(`whisper lỗi (${code}): ${err.slice(-160)}`)); });
      });
    } finally { rmSync(tmp, { force: true }); }
  }

  const mod: MainModule & { status: typeof status; install: typeof install; transcribe: typeof transcribe; uninstall(): void } = {
    id: "voice",
    requiredPermissions: ["Micro (chỉ khi bạn bấm nút mic). Âm thanh được nhận dạng trên máy, không gửi đi và không lưu lại"],
    start() {}, stop() {},
    status, install, transcribe,
    uninstall() { if (VOICE_DIR === join(DATA_DIR, "voice")) rmSync(VOICE_DIR, { recursive: true, force: true }); push(); },
  };
  return mod;
}
