/**
 * Bộ âm báo của island: tự tổng hợp bằng toán (không tệp âm thanh, không bản quyền của ai).
 * Một họ duy nhất: cùng âm sắc "chuông gỗ kính" (hoạ âm + một lớp lệch nhẹ cho ấm), mỗi loại một đường giai điệu riêng để nghe là biết.
 * Tệp này KHÔNG import gì: app phát đúng mẫu do `renderCue` dựng, và script dựng WAV nghe thử gọi cùng hàm này.
 */
export const CUE_SAMPLE_RATE = 44_100;

export type CueSound = "need" | "done" | "error" | "stopped" | "limit" | "reminder";

interface Note { /** Hz */ f: number; /** giây kể từ đầu */ at: number; dur: number; amp: number }
export interface CueSpec { /** Đỉnh biên độ (0..1) trước khi nhân âm lượng người dùng. */ peak: number; notes: readonly Note[] }

const E4 = 329.63, G4 = 392, C5 = 523.25, D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5, E6 = 1318.51;

export const CUE_SPECS: Readonly<Record<CueSound, CueSpec>> = {
  // Cần bạn: ba nốt đi lên rồi gõ lại nốt cao (nghe như gọi), to và dài nhất.
  need: { peak: 0.5, notes: [{ f: G5, at: 0, dur: 0.3, amp: 0.7 }, { f: C6, at: 0.11, dur: 0.32, amp: 0.8 }, { f: E6, at: 0.22, dur: 0.42, amp: 1 }, { f: E6, at: 0.52, dur: 0.48, amp: 0.7 }] },
  // Xong: quãng năm đi lên, ấm và ngắn.
  done: { peak: 0.38, notes: [{ f: C5, at: 0, dur: 0.34, amp: 0.75 }, { f: G5, at: 0.09, dur: 0.46, amp: 1 }] },
  // Lỗi: hai nốt trầm đi xuống, mềm, không gắt.
  error: { peak: 0.44, notes: [{ f: G4, at: 0, dur: 0.32, amp: 0.9 }, { f: E4, at: 0.2, dur: 0.44, amp: 1 }] },
  // Dừng giữa chừng: hai tiếng cùng cao độ, ngắn.
  stopped: { peak: 0.32, notes: [{ f: D5, at: 0, dur: 0.17, amp: 0.9 }, { f: D5, at: 0.18, dur: 0.26, amp: 1 }] },
  // Hạn mức: xuống rồi lên lại.
  limit: { peak: 0.36, notes: [{ f: A5, at: 0, dur: 0.22, amp: 0.9 }, { f: E5, at: 0.15, dur: 0.22, amp: 0.8 }, { f: A5, at: 0.3, dur: 0.34, amp: 1 }] },
  // Lời nhắc (hẹn giờ, lịch): ba nốt cao đi xuống, kiểu chuông cửa.
  reminder: { peak: 0.42, notes: [{ f: E6, at: 0, dur: 0.28, amp: 0.8 }, { f: C6, at: 0.16, dur: 0.32, amp: 0.8 }, { f: G5, at: 0.32, dur: 0.55, amp: 1 }] },
};

/** [tỉ lệ tần số, biên độ, hệ số thời gian tắt]. Hoạ âm cao tắt nhanh hơn nên tiếng "gõ" sáng rồi ấm dần. */
const PARTIALS: ReadonlyArray<readonly [number, number, number]> = [[1, 1, 1], [1.004, 0.28, 1], [2, 0.16, 0.5], [3.01, 0.05, 0.3]];
const ATTACK_S = 0.008;
const RELEASE_S = 0.05;
const TAIL_S = 0.01;

const fade = (x: number): number => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));

/** Mẫu mono −1..1, bắt đầu và kết thúc bằng 0 (không lách tách). */
export function renderCue(id: CueSound, sampleRate = CUE_SAMPLE_RATE): Float32Array {
  const spec = CUE_SPECS[id];
  const length = Math.ceil((Math.max(...spec.notes.map((n) => n.at + n.dur)) + TAIL_S) * sampleRate);
  const out = new Float32Array(length);
  for (const note of spec.notes) {
    const from = Math.round(note.at * sampleRate), count = Math.round(note.dur * sampleRate);
    const tau = note.dur * 0.32;
    for (let i = 0; i < count && from + i < length; i++) {
      const t = i / sampleRate;
      const edge = fade(t / ATTACK_S) * fade((note.dur - t - 1 / sampleRate) / RELEASE_S);
      let v = 0;
      for (const [ratio, amp, decay] of PARTIALS) v += amp * Math.exp(-t / (tau * decay)) * Math.sin(2 * Math.PI * note.f * ratio * t);
      out[from + i] = out[from + i]! + v * edge * note.amp;
    }
  }
  let max = 0;
  for (const v of out) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < length; i++) out[i] = (out[i]! / max) * spec.peak;
  return out;
}
