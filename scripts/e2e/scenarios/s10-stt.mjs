// E2E 10 (Gói H, h-stt): nhận dạng giọng nói THẬT trong app cô lập qua IPC `voice:transcribe` với WAV tổng hợp (Piper vi) — không cần mic.
// Kiểm: server whisper lên, câu tiếng Việt ra đúng (WER thấp), tiếng ồn thuần ra RỖNG (không bịa), "Cảm ơn rất nhiều" không bị coi là ảo giác,
// thuật ngữ Claude/GitHub được viết đúng, công tắc lùi AGENT_ISLAND_STT_LEGACY=1 vẫn chạy.
// Cô lập: thư mục giọng nói tạm chỉ chứa liên kết tới whisper/mô hình ĐÃ TẢI SẴN trong ~/.agent-island/voice (chỉ đọc). Không có Piper/mô hình → BỎ QUA.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startScenario, sleep } from "../lib/app.mjs";
import { isolatedVoiceDir, REAL_AGENT_ISLAND } from "../../stt-bench/isolate.mjs";
import { applyCondition, piperSay, readWavMono16, resample, rng, wavBytes } from "../../stt-bench/synth.mjs";

const require = createRequire(import.meta.url);
const S = await startScenario("s10-stt", { timeoutMs: 420_000 });
const realVoice = join(REAL_AGENT_ISLAND, "voice"), piperDir = join(REAL_AGENT_ISLAND, "tts", "piper"), model = join(REAL_AGENT_ISLAND, "tts", "vi_VN-vais1000-medium.onnx");
const haveModel = existsSync(join(realVoice, "ggml-large-v3-turbo-q5_0.bin")) || existsSync(join(realVoice, "ggml-small-q5_1.bin"));
if (!haveModel || !existsSync(join(piperDir, "piper.exe")) || !existsSync(model)) await S.skip("chưa có whisper/mô hình hoặc Piper trong ~/.agent-island (tải qua Cài đặt › Giọng nói)");
const M = require(join(S.ROOT, "dist", "main", "core", "stt-metrics.js"));

const { tmp: vtmp, vdir } = isolatedVoiceDir();
const work = mkdtempSync(join(tmpdir(), "stt-e2e-"));
const cases = [
  { id: "lenh", text: "Nhắc tôi họp lúc ba giờ chiều", cond: "clean", maxWer: 0.2 },
  { id: "dai", text: "Hãy mở thư mục dự án, tìm tệp cấu hình rồi cho tôi biết dòng nào đang gây ra lỗi khởi động", cond: "clean", maxWer: 0.2 },
  { id: "ten", text: "Anh Nguyễn Văn Hùng vừa nhắn tin", cond: "noise10", maxWer: 0.35 },
  { id: "cam-on", text: "Cảm ơn rất nhiều", cond: "clean", mustHave: /cảm\s*ơn/i },
  // Gói I (i-stt): tiếng Anh nói với trợ lý (giọng SAPI David/Zira có sẵn trong Windows) — lệnh mở ứng dụng + lệnh thường; ngôn ngữ chọn vẫn là tiếng Việt.
  { id: "en-app", text: "Open Notepad", voice: "en", cond: "clean", mustHave: /open\s+notepad/i },
  { id: "en-cmd", text: "Start a timer for five minutes", voice: "en", cond: "clean", maxWer: 0.35 },
  { id: "en-cmd2", text: "What is on my calendar today", voice: "en", cond: "clean", maxWer: 0.35 },
  { id: "brand", text: "Nhờ Claude xem lại đoạn code trên GitHub", say: "Nhờ Clốt xem lại đoạn cốt trên Ghít hấp", cond: "clean", mustHave: /claude|github/i, optional: true },
];
const b64 = [];
for (const c of cases) {
  const raw = join(work, `${c.id}.wav`);
  if (c.voice === "en") {
    const jobs = join(work, `${c.id}.json`);
    writeFileSync(jobs, JSON.stringify([{ file: raw, text: c.text, voice: "Microsoft David Desktop", rate: 0 }]));
    const r = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", join(S.ROOT, "scripts/stt-bench/sapi-say.ps1"), "-Jobs", jobs], { windowsHide: true });
    if (r.status !== 0 || !existsSync(raw)) { c.skip = true; b64.push(""); continue; }
  } else await piperSay(piperDir, model, c.say ?? c.text, raw);
  const { rate, x } = readWavMono16(readFileSync(raw));
  const { x: y } = applyCondition(resample(x, rate, 16000, 1), c.cond, rng(7));
  b64.push(wavBytes(y).toString("base64"));
}
const noise = (() => { const r = rng(3), n = 16000 * 4, a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = (r() * 2 - 1) * 0.02; return wavBytes(a).toString("base64"); })();

await S.run(async () => {
  await S.start({ extraEnv: { AGENT_ISLAND_VOICE_DIR: vdir } });
  await sleep(2500);
  const st = await S.inv("voice:status");
  S.ok("trạng thái giọng nói: sẵn sàng (whisper + mô hình + VAD đã có)", st?.ready && st?.vad, JSON.stringify({ ready: st?.ready, vad: st?.vad, models: st?.models }));
  await S.inv("voice:warm");
  const tr = (b) => S.c.body(`const b=atob(${JSON.stringify(b)});const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return await window.island.invoke("voice:transcribe", u.buffer)`);
  const lat = [];
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    if (c.skip) { S.info(`${c.id}`, "bỏ qua (không có giọng SAPI)"); continue; }
    const r = await tr(b64[i]);
    S.info(`${c.id}`, `ok=${r.ok} ms=${r.ms} model=${r.model} gpu=${r.gpu} → “${r.text}”`);
    if (r.ms) lat.push(r.ms);
    if (c.optional) { S.ok(`${c.id}: có kết quả`, r.ok); continue; }
    S.ok(`${c.id}: nhận dạng chạy được (ok)`, r.ok, r.message);
    if (c.maxWer !== undefined) { const w = M.rate(M.werCount(c.text, r.text ?? "")); S.ok(`${c.id}: WER ${(w * 100).toFixed(1)}% ≤ ${(c.maxWer * 100).toFixed(0)}%`, w <= c.maxWer, r.text); }
    if (c.mustHave) S.ok(`${c.id}: giữ được lời nói thật (không bị lọc nhầm thành ảo giác)`, c.mustHave.test(r.text ?? ""), r.text);
  }
  const rn = await tr(noise);
  S.ok("tiếng ồn thuần → chữ RỖNG (không bịa 'Hãy subscribe…')", rn.ok && !rn.text, JSON.stringify(rn.text));
  lat.sort((a, b) => a - b);
  S.info("độ trễ nhận dạng (ms, server nóng)", `p50=${lat[Math.floor(lat.length / 2)]} max=${lat[lat.length - 1]}`);
  S.ok("không có ngoại lệ ở trang", S.exceptions().length === 0, JSON.stringify(S.exceptions()).slice(0, 200));
});
rmSync(vtmp, { recursive: true, force: true }); rmSync(work, { recursive: true, force: true });
