// Tổng hợp bộ âm thanh thử cho stt-bench: Piper (giọng Việt có sẵn trong thư mục dữ liệu, CHỈ ĐỌC) + biến đổi giọng/nhiễu/âm lượng/vang.
// Giọng tổng hợp ≠ giọng người thật: kết quả là cận dưới / so sánh TƯƠNG ĐỐI giữa cấu hình, không phải WER thật.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";

/** PRNG có hạt giống (lặp lại được). */
export function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }
export const hashSeed = (str) => createHash("sha1").update(str).digest().readUInt32LE(0);

export function readWavMono16(buf) {
  let o = 12, rate = 0, ch = 1;
  while (o + 8 <= buf.length) {
    const id = buf.toString("ascii", o, o + 4), size = buf.readUInt32LE(o + 4), b = o + 8;
    if (id === "fmt ") { ch = buf.readUInt16LE(b + 2); rate = buf.readUInt32LE(b + 4); }
    else if (id === "data") {
      const n = Math.floor(Math.min(size, buf.length - b) / 2 / ch);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(b + i * 2 * ch) / 32768;
      return { rate, x: out };
    }
    o = b + size + (size & 1);
  }
  throw new Error("WAV không hợp lệ");
}

export function wavBytes(x, rate = 16000) {
  const buf = Buffer.alloc(44 + x.length * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + x.length * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x[i] * 32767))), 44 + i * 2);
  return buf;
}

/** Lấy mẫu lại bằng Lanczos (a=8): đọc `x` như thể ghi ở tốc độ `rateIn * pitch` rồi xuất 16 kHz (pitch ≠ 1 → đổi cao độ + tốc độ). */
export function resample(x, rateIn, rateOut = 16000, pitch = 1) {
  const ratio = rateOut / (rateIn * pitch); // mẫu ra / mẫu vào
  const n = Math.floor(x.length * ratio);
  const out = new Float32Array(n);
  const A = 8, scale = Math.min(1, ratio);
  const sinc = (t) => (t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t));
  for (let i = 0; i < n; i++) {
    const c = i / ratio;
    const lo = Math.max(0, Math.ceil(c - A / scale)), hi = Math.min(x.length - 1, Math.floor(c + A / scale));
    let s = 0, w = 0;
    for (let j = lo; j <= hi; j++) { const d = (j - c) * scale; const k = sinc(d) * sinc(d / A); s += x[j] * k; w += k; }
    out[i] = w ? s / w : 0;
  }
  return out;
}

const rms = (x) => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / Math.max(1, x.length)); };
const peakOf = (x) => { let p = 0; for (const v of x) { const a = Math.abs(v); if (a > p) p = a; } return p; };

/** Nhiễu hồng (Paul Kellet) mức RMS 1. */
export function pinkNoise(n, r) {
  const out = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    out[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
  }
  const g = 1 / (rms(out) || 1);
  for (let i = 0; i < n; i++) out[i] *= g;
  return out;
}

/** Tiếng "lách cách" ngắn (gõ phím): xung 10–30 ms. */
function clicks(n, r, perSec) {
  const out = new Float32Array(n);
  const cnt = Math.round((n / 16000) * perSec);
  for (let k = 0; k < cnt; k++) {
    const at = Math.floor(r() * (n - 600)), len = 160 + Math.floor(r() * 320), amp = 0.05 + r() * 0.15;
    for (let i = 0; i < len; i++) out[at + i] += (r() * 2 - 1) * amp * Math.exp(-i / (len / 4));
  }
  return out;
}

/** Vang phòng thưa: ~120 tap, suy giảm theo mũ (RT60 ≈ `rt60` giây). */
export function reverb(x, r, rt60 = 0.45, wet = 0.5) {
  const taps = Array.from({ length: 120 }, () => { const t = Math.floor(r() * rt60 * 16000); return [t, (r() * 2 - 1) * Math.exp((-6.9 * t) / (rt60 * 16000))]; });
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let acc = 0;
    for (const [t, g] of taps) if (i >= t) acc += x[i - t] * g;
    out[i] = x[i] * (1 - wet) + acc * wet * 1.8;
  }
  return out;
}

/** Lọc thông thấp một cực (mic laptop rẻ): fc Hz. */
export function lowpass(x, fc) { const a = Math.exp((-2 * Math.PI * fc) / 16000); const out = new Float32Array(x.length); let y = 0; for (let i = 0; i < x.length; i++) { y = (1 - a) * x[i] + a * y; out[i] = y; } return out; }

/** Điều kiện thu âm. Trả mảng float 16 kHz đã có khoảng lặng đầu/cuối. */
export const CONDITIONS = {
  clean: { peak: 0.5, snr: null },
  quiet: { peak: 0.03, snr: 26, floor: 0.0012 },
  noise10: { peak: 0.4, snr: 10 },
  noise5: { peak: 0.4, snr: 5 },
  reverb: { peak: 0.4, snr: 30, reverb: true },
  quietnoise: { peak: 0.05, snr: 12, lp: 5500 },
};

export function applyCondition(speech, condName, r) {
  const c = CONDITIONS[condName];
  const lead = Math.round(16000 * (0.4 + r() * 0.5)), tail = Math.round(16000 * (0.6 + r() * 0.6));
  let x = new Float32Array(lead + speech.length + tail);
  x.set(speech, lead);
  if (c.reverb) x = reverb(x, r);
  if (c.lp) x = lowpass(x, c.lp);
  const g = c.peak / (peakOf(x) || 1);
  for (let i = 0; i < x.length; i++) x[i] *= g;
  if (c.snr != null) {
    // SNR theo RMS của đoạn có tiếng nói (không tính khoảng lặng đệm).
    const act = rms(x.subarray(lead, lead + speech.length));
    const nz = pinkNoise(x.length, r);
    const gn = act / Math.pow(10, c.snr / 20);
    for (let i = 0; i < x.length; i++) x[i] += nz[i] * gn;
  }
  if (c.floor) { const nz = pinkNoise(x.length, r); for (let i = 0; i < x.length; i++) x[i] += nz[i] * c.floor; }
  for (let i = 0; i < x.length; i++) x[i] = Math.max(-1, Math.min(1, x[i]));
  return { x, speechStart: lead, speechEnd: lead + speech.length };
}

export async function piperSay(piperDir, model, text, outFile, { lengthScale = 1, noiseW = 0.8, noiseScale = 0.667 } = {}) {
  await new Promise((res, rej) => {
    const p = spawn(join(piperDir, "piper.exe"), ["--model", model, "--output_file", outFile, "--length_scale", String(lengthScale), "--noise_w", String(noiseW), "--noise_scale", String(noiseScale)], { cwd: piperDir, windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
    p.on("error", rej); p.on("close", (c) => (c === 0 ? res() : rej(new Error(`piper lỗi ${c}`))));
    p.stdin.end(text + "\n", "utf8");
  });
}

/** Bản ghi chỉ có tiếng ồn/lách cách/im lặng: kết quả đúng là CHỮ RỖNG (đo tỉ lệ ảo giác). */
export function negativeClips(r) {
  const secs = 4, n = 16000 * secs;
  const clips = [];
  const mk = (name, f) => clips.push({ id: `neg-${name}`, x: f() });
  for (const [lvl, tag] of [[0.002, "lo"], [0.01, "mid"], [0.03, "hi"]]) {
    mk(`pink-${tag}`, () => { const a = pinkNoise(n, r); for (let i = 0; i < n; i++) a[i] *= lvl; return a; });
    mk(`click-${tag}`, () => { const a = pinkNoise(n, r), c = clicks(n, r, 3); for (let i = 0; i < n; i++) a[i] = a[i] * lvl + c[i] * (lvl * 10); return a; });
  }
  // Thêm (ở CUỐI để các bản ghi cũ giữ nguyên hạt giống): tiếng rì rầm giống lời nói (điều chế 3–5 Hz), quạt, bàn phím dày, ho.
  for (const [lvl, tag] of [[0.01, "lo"], [0.03, "mid"], [0.08, "hi"]]) {
    for (let v = 0; v < 3; v++) {
      mk(`babble-${tag}${v}`, () => { const a = lowpass(pinkNoise(n, r), 3500), f = 3 + r() * 2, ph = r() * 6; for (let i = 0; i < n; i++) a[i] *= lvl * (0.5 + 0.5 * Math.sin((2 * Math.PI * f * i) / 16000 + ph) ** 2); return a; });
    }
  }
  for (const [lvl, tag] of [[0.004, "lo"], [0.02, "hi"]]) {
    mk(`fan-${tag}`, () => { const a = lowpass(pinkNoise(n, r), 400); for (let i = 0; i < n; i++) a[i] *= lvl * 3; return a; });
    mk(`keys-${tag}`, () => { const a = pinkNoise(n, r), c = clicks(n, r, 7); for (let i = 0; i < n; i++) a[i] = a[i] * lvl * 0.5 + c[i] * (lvl * 12); return a; });
    mk(`cough-${tag}`, () => { const a = pinkNoise(n, r); const at = 16000 + Math.floor(r() * 30000); for (let i = 0; i < n; i++) { const d = i - at; a[i] *= lvl * (d >= 0 && d < 5000 ? 8 * Math.exp(-d / 1500) : 1); } return a; });
  }
  mk("silence", () => new Float32Array(n));
  mk("hum", () => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = 0.01 * Math.sin((2 * Math.PI * 50 * i) / 16000) + 0.004 * Math.sin((2 * Math.PI * 150 * i) / 16000); return a; });
  return clips;
}

export function ensureDir(d) { mkdirSync(d, { recursive: true }); return d; }
export { existsSync, readFileSync, writeFileSync };
