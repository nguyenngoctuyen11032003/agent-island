// Thư mục giọng nói CÔ LẬP cho bench/e2e: chỉ chứa liên kết (junction/hard link) tới whisper + mô hình đã tải sẵn trong
// ~/.agent-island/voice (CHỈ ĐỌC — mọi tệp tạm do whisper/app ghi nằm trong thư mục tạm này, không đụng thư mục thật).
// Bỏ qua `debug/` (ghi âm thật của người dùng).
import { copyFileSync, linkSync, mkdirSync, mkdtempSync, readdirSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export const REAL_AGENT_ISLAND = join(homedir(), ".agent-island");

export function isolatedVoiceDir(real = process.env.STT_BENCH_REAL_VOICE || join(REAL_AGENT_ISLAND, "voice")) {
  const tmp = mkdtempSync(join(tmpdir(), "stt-voice-"));
  const vdir = join(tmp, "voice");
  mkdirSync(vdir);
  for (const e of readdirSync(real, { withFileTypes: true })) {
    if (e.name === "debug") continue;
    const src = join(real, e.name), dst = join(vdir, e.name);
    if (e.isDirectory()) symlinkSync(src, dst, "junction");
    else { try { linkSync(src, dst); } catch { copyFileSync(src, dst); } }
  }
  return { tmp, vdir };
}
