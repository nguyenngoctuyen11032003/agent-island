/**
 * Dò tiếng nói bằng mạng Silero VAD v6, chạy thẳng bằng TypeScript (thuần, không I/O, không thêm phụ thuộc).
 *
 * Vì sao: bộ dò điểm dừng cũ chỉ so MỨC ÂM. Trên ghi âm thật của máy này (giọng nhỏ, RMS 0,008–0,03, nền 0,004–0,006) nó coi phần
 * lớn câu nói nhỏ là im lặng → dừng giữa câu, trong khi Silero nhận ra liền mạch. Tệp mô hình (885 KB) đã có sẵn vì whisper.cpp
 * dùng nó; ở đây chỉ đọc lại tệp đó. Mỗi khung 32 ms tốn khoảng 0,65 triệu phép nhân-cộng (dưới 1 ms).
 *
 * Cấu trúc (khớp whisper.cpp `whisper_vad_*`): 64 mẫu ngữ cảnh + 512 mẫu mới → đệm phản chiếu 64 bên phải → STFT (256, bước 128) lấy
 * biên độ 129 dải → 4 lớp Conv1d+ReLU (bước 1, 2, 2, 1) → LSTM 128 → ReLU → Conv 1×1 → sigmoid.
 */
export const VAD_RATE = 16000;
export const VAD_FRAME = 512;
/** Độ dài một khung (ms). */
export const VAD_FRAME_MS = (VAD_FRAME * 1000) / VAD_RATE;

const CTX = 64, PAD = 64, NFFT = 256, HOP = 128, BINS = 129, HID = 128;
const LAYERS = [{ i: 129, o: 128, s: 1 }, { i: 128, o: 64, s: 2 }, { i: 64, o: 64, s: 2 }, { i: 64, o: 128, s: 1 }] as const;

export interface VadModel {
  stft: Float32Array;
  conv: Array<{ w: Float32Array; b: Float32Array }>;
  wih: Float32Array; whh: Float32Array; bih: Float32Array; bhh: Float32Array;
  outW: Float32Array; outB: number;
}

function half(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
  if (e === 0) return s * m * 2 ** -24;
  return e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
}

/** Đọc tệp `ggml-silero-v*.bin`. Trả null nếu tệp hỏng hoặc khác cấu trúc mong đợi (bên gọi quay về cách đo mức âm). */
export function parseVadModel(buf: Uint8Array): VadModel | null {
  try {
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let o = 0;
    const i32 = () => { const x = v.getInt32(o, true); o += 4; return x; };
    const str = (n: number) => { let s = ""; for (let k = 0; k < n; k++) s += String.fromCharCode(v.getUint8(o++)); return s; };
    if (i32() !== 0x67676d6c || str(i32()) !== "silero-16k") return null;
    o += 12; // phiên bản
    if (i32() !== VAD_FRAME || i32() !== CTX) return null;
    if (i32() !== LAYERS.length) return null;
    for (const l of LAYERS) if (i32() !== l.i || i32() !== l.o || i32() !== 3) return null;
    if (i32() !== HID || i32() !== HID || i32() !== HID || i32() !== 1) return null;
    const T = new Map<string, Float32Array>();
    while (o < buf.byteLength) {
      const nd = i32(), ln = i32(), type = i32();
      if (nd < 0 || nd > 4 || ln < 1 || ln > 200 || (type !== 0 && type !== 1)) return null;
      let n = 1;
      for (let k = 0; k < nd; k++) n *= i32();
      const name = str(ln);
      if (n < 1 || n > 1_000_000) return null;
      const a = new Float32Array(n);
      for (let k = 0; k < n; k++) { if (type === 0) { a[k] = v.getFloat32(o, true); o += 4; } else { a[k] = half(v.getUint16(o, true)); o += 2; } }
      T.set(name, a);
    }
    const get = (name: string, n: number) => { const a = T.get(`_model.${name}`); if (!a || a.length !== n) throw new Error(name); return a; };
    return {
      stft: get("stft.forward_basis_buffer", NFFT * BINS * 2),
      conv: LAYERS.map((l, k) => ({ w: get(`encoder.${k}.reparam_conv.weight`, 3 * l.i * l.o), b: get(`encoder.${k}.reparam_conv.bias`, l.o) })),
      wih: get("decoder.rnn.weight_ih", HID * HID * 4), whh: get("decoder.rnn.weight_hh", HID * HID * 4),
      bih: get("decoder.rnn.bias_ih", HID * 4), bhh: get("decoder.rnn.bias_hh", HID * 4),
      outW: get("decoder.decoder.2.weight", HID), outB: get("decoder.decoder.2.bias", 1)[0]!,
    };
  } catch { return null; }
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export class SileroVad {
  private ctx = new Float32Array(CTX);
  private h = new Float32Array(HID);
  private c = new Float32Array(HID);
  private x = new Float32Array(CTX + VAD_FRAME + PAD);
  constructor(private readonly m: VadModel) {}

  reset(): void { this.ctx.fill(0); this.h.fill(0); this.c.fill(0); }

  /** Xác suất (0–1) khung 512 mẫu 16 kHz này có tiếng nói. Gọi lần lượt theo thời gian. */
  frame(pcm: Float32Array): number {
    const { m, x } = this;
    x.set(this.ctx, 0); x.set(pcm.subarray(0, VAD_FRAME), CTX);
    const end = CTX + VAD_FRAME;
    for (let k = 0; k < PAD; k++) x[end + k] = x[end - 2 - k]!;
    this.ctx.set(x.subarray(end - CTX, end));
    // Biên độ STFT: [dải][khung thời gian].
    let t = Math.floor((x.length - NFFT) / HOP) + 1;
    let cur = new Float32Array(BINS * t);
    for (let f = 0; f < BINS; f++) for (let j = 0; j < t; j++) {
      let re = 0, im = 0;
      const a = f * NFFT, b = (f + BINS) * NFFT, p = j * HOP;
      for (let k = 0; k < NFFT; k++) { const s = x[p + k]!; re += s * m.stft[a + k]!; im += s * m.stft[b + k]!; }
      cur[f * t + j] = Math.sqrt(re * re + im * im);
    }
    for (let l = 0; l < LAYERS.length; l++) {
      const { i, o, s } = LAYERS[l]!, { w, b } = m.conv[l]!;
      const nt = Math.floor((t - 1) / s) + 1;
      const out = new Float32Array(o * nt);
      for (let q = 0; q < o; q++) for (let j = 0; j < nt; j++) {
        let a = b[q]!;
        for (let k = 0; k < 3; k++) { const at = j * s + k - 1; if (at < 0 || at >= t) continue; for (let r = 0; r < i; r++) a += cur[r * t + at]! * w[(q * i + r) * 3 + k]!; }
        out[q * nt + j] = a > 0 ? a : 0;
      }
      cur = out; t = nt;
    }
    const g = new Float32Array(HID * 4);
    for (let q = 0; q < HID * 4; q++) {
      let a = m.bih[q]! + m.bhh[q]!;
      for (let r = 0; r < HID; r++) a += cur[r]! * m.wih[q * HID + r]! + this.h[r]! * m.whh[q * HID + r]!;
      g[q] = a;
    }
    let y = m.outB;
    for (let q = 0; q < HID; q++) {
      this.c[q] = sigmoid(g[HID + q]!) * this.c[q]! + sigmoid(g[q]!) * Math.tanh(g[2 * HID + q]!);
      this.h[q] = sigmoid(g[3 * HID + q]!) * Math.tanh(this.c[q]!);
      if (this.h[q]! > 0) y += this.h[q]! * m.outW[q]!;
    }
    return sigmoid(y);
  }
}
