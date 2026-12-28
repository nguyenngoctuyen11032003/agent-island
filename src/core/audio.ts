/**
 * Xử lý âm thanh trước khi nhận dạng (thuần, không I/O — dễ kiểm thử).
 * Whisper "bịa" câu khi gặp đoạn im lặng dài và nghe kém khi mic nhỏ, nên trước khi nhận dạng:
 *   1. cắt im lặng đầu/cuối (giữ đệm để không mất âm đầu/cuối câu); nếu tiếng nói bắt đầu sát đầu bản ghi
 *      thì THÊM im lặng cho đủ đệm — whisper hay bỏ chữ đầu khi âm thanh mở đầu ngay bằng tiếng nói,
 *   2. tăng âm lượng cho đỉnh ≈ 90% (tối đa ×8, không làm méo tiếng),
 *   3. báo lượng "tiếng nói" thực sự để bỏ qua bản ghi chỉ có tiếng ồn.
 */
export interface Pcm { rate: number; samples: Int16Array }

/** Đọc WAV PCM 16-bit mono (định dạng renderer gửi lên). Trả null nếu không đúng định dạng. */
export function parseWav16(buf: Uint8Array): Pcm | null {
  if (buf.length < 44) return null;
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o: number) => String.fromCharCode(buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;
  let o = 12, rate = 0, fmtOk = false;
  while (o + 8 <= buf.length) {
    const id = tag(o), size = v.getUint32(o + 4, true), body = o + 8;
    if (id === "fmt ") {
      if (size < 16) return null;
      const format = v.getUint16(body, true), ch = v.getUint16(body + 2, true), bits = v.getUint16(body + 14, true);
      rate = v.getUint32(body + 4, true);
      fmtOk = format === 1 && ch === 1 && bits === 16 && rate > 0;
    } else if (id === "data") {
      if (!fmtOk) return null;
      const n = Math.floor(Math.min(size, buf.length - body) / 2);
      const samples = new Int16Array(n);
      for (let i = 0; i < n; i++) samples[i] = v.getInt16(body + i * 2, true);
      return { rate, samples };
    }
    o = body + size + (size & 1);
  }
  return null;
}

export function encodeWav16(p: Pcm): Uint8Array {
  const n = p.samples.length;
  const out = new Uint8Array(44 + n * 2);
  const v = new DataView(out.buffer);
  const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, p.rate, true); v.setUint32(28, p.rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, p.samples[i]!, true);
  return out;
}

export interface Prepared { pcm: Pcm; speechMs: number; gain: number; peak: number; /** Tiếng đầu tiên cách đầu bản ghi GỐC bao lâu (ms). */ onsetMs: number }

const FRAME_MS = 20;
/** Ngưỡng tối thiểu coi là có tiếng (≈ -44 dBFS): thấp hơn là tiếng nền. */
const MIN_LEVEL = 200;

/**
 * Cắt im lặng đầu/cuối + chuẩn hoá âm lượng.
 * Ngưỡng tiếng nói tự thích ứng: 3× mức nền (phân vị 20% của các khung 20 ms), không dưới MIN_LEVEL;
 * nhưng không quá 25% khung to nhất — để bản ghi toàn tiếng nói (không có khoảng lặng) vẫn được nhận.
 */
export function prepareSpeech(p: Pcm, opts: { padStartMs?: number; padEndMs?: number; maxGain?: number; minMs?: number } = {}): Prepared {
  const { padStartMs = 300, padEndMs = 450, maxGain = 8, minMs = 1200 } = opts;
  const fl = Math.max(1, Math.round((p.rate * FRAME_MS) / 1000));
  const nf = Math.floor(p.samples.length / fl);
  const rms = new Float64Array(nf);
  for (let f = 0; f < nf; f++) {
    let s = 0;
    for (let i = f * fl; i < (f + 1) * fl; i++) { const x = p.samples[i]!; s += x * x; }
    rms[f] = Math.sqrt(s / fl);
  }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const floor = sorted.length ? sorted[Math.floor(sorted.length * 0.2)]! : 0;
  const loudest = sorted.length ? sorted[sorted.length - 1]! : 0;
  const thr = Math.max(MIN_LEVEL, Math.min(floor * 3, loudest * 0.25));
  let first = -1, last = -1, voiced = 0;
  for (let f = 0; f < nf; f++) if (rms[f]! > thr) { voiced++; if (first < 0) first = f; last = f; }
  if (first < 0) return { pcm: { rate: p.rate, samples: new Int16Array(0) }, speechMs: 0, gain: 1, peak: 0, onsetMs: 0 };

  const a = Math.max(0, first * fl - Math.round((p.rate * padStartMs) / 1000));
  const b = Math.min(p.samples.length, (last + 1) * fl + Math.round((p.rate * padEndMs) / 1000));
  let peak = 0;
  for (let i = a; i < b; i++) { const x = Math.abs(p.samples[i]!); if (x > peak) peak = x; }
  const gain = peak > 0 ? Math.max(1, Math.min(maxGain, (0.9 * 32767) / peak)) : 1;
  // Tiếng nói bắt đầu sát đầu bản ghi (mic mở muộn / nói ngay): thêm im lặng phía trước cho đủ padStartMs.
  // Đo trên large-v3-turbo: câu "nói ngay" WER 28,8% → 6,2% (chữ đầu như "Nhắc", "Tắt", "Giao" không còn bị mất).
  const lead = Math.max(0, Math.round((p.rate * padStartMs) / 1000) - (first * fl - a));
  // Đệm im lặng cuối cho đủ độ dài tối thiểu (whisper xử lý kém đoạn < 1 s).
  const len = Math.max(lead + b - a, Math.round((p.rate * minMs) / 1000));
  const out = new Int16Array(len);
  for (let i = a; i < b; i++) out[lead + i - a] = Math.max(-32768, Math.min(32767, Math.round(p.samples[i]! * gain)));
  return { pcm: { rate: p.rate, samples: out }, speechMs: voiced * FRAME_MS, gain, peak: peak / 32768, onsetMs: first * FRAME_MS };
}
