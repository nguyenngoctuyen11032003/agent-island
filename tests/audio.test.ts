import { describe, expect, it } from "vitest";
import { encodeWav16, parseWav16, prepareSpeech, type Pcm } from "../src/core/audio";

const RATE = 16000;
/** im lặng (nhiễu nhẹ) + "tiếng nói" (sin 180 Hz) + im lặng */
function clip(silA: number, speech: number, silB: number, amp = 3000, noise = 40): Pcm {
  const n = Math.round((silA + speech + silB) * RATE);
  const s = new Int16Array(n);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 2;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const v = t >= silA && t < silA + speech ? amp * Math.sin(2 * Math.PI * 180 * t) : 0;
    s[i] = Math.round(v + rnd() * noise);
  }
  return { rate: RATE, samples: s };
}

describe("WAV 16-bit", () => {
  it("ghi rồi đọc lại giữ nguyên mẫu", () => {
    const p = clip(0.1, 0.2, 0.1);
    const back = parseWav16(encodeWav16(p))!;
    expect(back.rate).toBe(RATE);
    expect(Array.from(back.samples)).toEqual(Array.from(p.samples));
  });
  it("từ chối tệp không phải WAV PCM mono", () => {
    expect(parseWav16(new Uint8Array(10))).toBeNull();
    const w = encodeWav16(clip(0, 0.1, 0));
    new DataView(w.buffer).setUint16(22, 2, true); // stereo
    expect(parseWav16(w)).toBeNull();
  });
});

describe("prepareSpeech", () => {
  it("cắt im lặng đầu/cuối, giữ đệm", () => {
    const r = prepareSpeech(clip(3, 1.5, 4));
    const dur = r.pcm.samples.length / RATE;
    expect(dur).toBeGreaterThan(1.5 + 0.6);   // tiếng nói + đệm 300/450 ms
    expect(dur).toBeLessThan(1.5 + 0.9);
    expect(r.speechMs).toBeGreaterThan(1300);
  });
  it("tăng âm lượng mic nhỏ lên ~90% nhưng không quá ×8", () => {
    const quiet = prepareSpeech(clip(0.5, 1, 0.5, 6000));
    expect(quiet.gain).toBeCloseTo((0.9 * 32767) / 6040, 0);
    let pk = 0; for (const x of quiet.pcm.samples) pk = Math.max(pk, Math.abs(x));
    expect(pk / 32767).toBeGreaterThan(0.85);
    expect(prepareSpeech(clip(0.5, 1, 0.5, 300, 20)).gain).toBe(8);
  });
  it("nói ngay từ mẫu đầu (mic mở muộn) → vẫn có ≥ 300 ms im lặng trước tiếng nói", () => {
    // Whisper hay bỏ chữ đầu khi âm thanh bắt đầu bằng tiếng nói (đo: WER 28,8% → 6,2% khi thêm 300 ms im lặng).
    for (const silA of [0, 0.1, 0.25]) {
      const r = prepareSpeech(clip(silA, 1.5, 1));
      const s = r.pcm.samples;
      let first = 0; while (first < s.length && Math.abs(s[first]!) < 2000) first++;
      expect(first / RATE).toBeGreaterThanOrEqual(0.3 - 0.02);
      expect(first / RATE).toBeLessThan(0.3 + 0.05);
    }
  });
  it("đã có khoảng lặng dài trước tiếng nói → không thêm (vẫn cắt còn đệm 300 ms)", () => {
    const r = prepareSpeech(clip(2, 1.5, 1));
    const s = r.pcm.samples;
    let first = 0; while (first < s.length && Math.abs(s[first]!) < 2000) first++;
    expect(first / RATE).toBeLessThan(0.3 + 0.05);
  });
  it("chỉ có tiếng nền → không có tiếng nói", () => {
    const r = prepareSpeech(clip(5, 0, 0));
    expect(r.speechMs).toBe(0);
    expect(r.pcm.samples.length).toBe(0);
  });
  it("đoạn ngắn được đệm đủ 1,2 s", () => {
    const r = prepareSpeech(clip(0, 0.3, 0));
    expect(r.pcm.samples.length).toBeGreaterThanOrEqual(1.2 * RATE);
  });
});
