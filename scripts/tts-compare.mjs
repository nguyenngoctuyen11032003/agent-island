#!/usr/bin/env node
// So sánh giọng đọc tiếng Việt TRƯỚC/SAU chuẩn hóa văn bản (src/core/tts-normalize-vi.ts) bằng Piper cục bộ.
//   node scripts/tts-compare.mjs [tệp-câu.txt] [thư-mục-ra]
// - Mỗi dòng của tệp là một câu (mặc định: bộ câu hay đọc sai bên dưới).
// - Chỉ ĐỌC Piper + giọng đã cài ở ~/.agent-island/tts (không ghi vào đó); WAV ghi vào thư mục ra (mặc định: thư mục tạm của hệ điều hành).
// - Ra: raw/NNN.wav (đọc nguyên văn), norm/NNN.wav (đã chuẩn hóa), report.md (câu gốc, câu sau chuẩn hóa, âm vị, thời lượng) để NGHE so sánh.
// Cần esbuild (có sẵn trong node_modules do vite kéo theo) để nạp tệp .ts; không gọi mạng, không tốn token.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [inFile, outArg] = process.argv.slice(2);
const out = resolve(outArg ?? join(tmpdir(), "agent-island-tts-compare"));
const tts = join(homedir(), ".agent-island", "tts");
const exe = join(tts, "piper", "piper.exe"), model = join(tts, "vi_VN-vais1000-medium.onnx");
if (!existsSync(exe) || !existsSync(model)) { console.error("Chưa cài giọng đọc Piper (Cài đặt › Giọng nói › Tải về)."); process.exit(2); }

const { build } = await import("esbuild").catch(() => { console.error("Thiếu esbuild trong node_modules (chạy npm ci)."); process.exit(2); });
mkdirSync(out, { recursive: true });
const bundle = join(out, "normalize.mjs");
await build({ entryPoints: [join(root, "src/core/tts-normalize-vi.ts")], bundle: true, format: "esm", outfile: bundle, logLevel: "silent" });
const { normalizeViTts } = await import(pathToFileURL(bundle).href);

const SAMPLE = [
  "Bạn có 15 tin nhắn mới và 21 thông báo chưa đọc.", "Cuộc họp bắt đầu lúc 14:30 ngày 16/12/2026.", "Giá 50.000đ, tổng cộng 1.250.000 VNĐ, tăng 2.5%.",
  "Ổ đĩa còn 120 GB, tải với 50 Mbps, độ trễ 250ms.", "AI và API chạy trên CPU hoặc GPU qua cổng USB.", "Mở Notepad và Chrome rồi vào GitHub.",
  "Claude và Codex chạy trên Windows với Wi-Fi và Bluetooth.", "Sửa tệp src/core/speech.ts và package.json.", "Gọi 0901234567 hoặc hotline 1900 1234.",
  "Phiên bản v0.1.0 đã phát hành, cần Node 22.5.1.", "Giải pháp A & B, nhấn Ctrl+C để sao chép.", "Tuy nhiên mình nghĩ cách này hơi chậm nhưng ổn định hơn.",
  "Kết quả 3/5 bước, tăng 1000, tổng 1000000 lượt.", "Hạn nộp thứ 4, tháng 4 năm 2025, quý 1.",
];
const lines = (inFile ? readFileSync(resolve(inFile), "utf8").split(/\r?\n/) : SAMPLE).filter((l) => l.trim());

function synth(texts, dir) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const r = spawnSync(exe, ["-m", model, "--output_dir", dir, "--sentence_silence", "0.15", "--debug"], { cwd: join(tts, "piper"), input: texts.map((t) => t.replace(/[\r\n]+/g, " ")).join("\n") + "\n", encoding: "utf8", maxBuffer: 1 << 28 });
  const wavs = r.stdout.split(/\r?\n/).filter(Boolean);
  const groups = []; let cur = null;
  for (const l of r.stderr.split(/\r?\n/)) {
    if (/Phonemizing text:/.test(l)) { cur = []; groups.push(cur); continue; }
    const m = /Converting \d+ phoneme\(s\) to ids: (.*)$/.exec(l); if (m && cur) cur.push(m[1]);
  }
  return texts.map((_, i) => {
    const f = wavs[i]; let secs = 0;
    if (f && existsSync(f)) { secs = (readFileSync(f).length - 44) / 2 / 22050; const to = join(dir, String(i + 1).padStart(3, "0") + ".wav"); renameSync(f, to); }
    return { secs, ph: (groups[i] ?? []).join(" | ") };
  });
}

const norm = lines.map((l) => normalizeViTts(l));
const a = synth(lines, join(out, "raw")), b = synth(norm, join(out, "norm"));
const md = ["# So sánh đọc nguyên văn / đã chuẩn hóa", "", `Giọng: vi_VN-vais1000-medium. WAV: raw/NNN.wav (nguyên văn), norm/NNN.wav (chuẩn hóa).`, ""];
lines.forEach((l, i) => md.push(`## ${String(i + 1).padStart(3, "0")}`, `- gốc: ${l}`, `- chuẩn hóa: ${norm[i]}`, `- thời lượng: ${a[i].secs.toFixed(2)} s → ${b[i].secs.toFixed(2)} s`, `- âm vị (gốc): ${a[i].ph}`, `- âm vị (chuẩn hóa): ${b[i].ph}`, ""));
writeFileSync(join(out, "report.md"), md.join("\n"));
console.log(`${lines.length} câu → ${out}\\report.md (nghe raw\\ và norm\\ để so sánh)`);
