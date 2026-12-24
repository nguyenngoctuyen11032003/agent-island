/**
 * Âm thanh của island bằng WebAudio (không cần tệp, không gọi mạng).
 *  - `chime("listen")`: tiếng báo mic đã mở.
 *  - Âm báo sự kiện: main quyết định kêu gì (core/cue-center.ts) và gửi kênh "news"; ở đây chỉ phát, và hoãn khi mic/giọng đọc đang bận.
 */
import { createCueDefer } from "../core/cue-defer";
import { CUE_SAMPLE_RATE, renderCue, type CueSound } from "../core/cue-synth";
import { markCue, subscribeAudioBusy, yieldSoftHolds } from "./audio-busy";

let ctx: AudioContext | null = null;
const audio = (): AudioContext => {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
};

export function chime(_kind: "listen") {
  try {
    // Một tiếng ngắn, nhẹ khi mic đã thật sự ghi (bấm phím tắt / nút mic): nghe thấy là nói được.
    const c = audio(), o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.type = "sine"; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(g).connect(c.destination);
    o.start(t); o.stop(t + 0.11);
  } catch { /* không có audio */ }
}

const buffers = new Map<CueSound, AudioBuffer>();

/** Phát ngay một âm báo với âm lượng 0..1; trả hàm dừng (tắt dần 30 ms để không lách tách). Cũng dùng cho nút "Nghe thử". */
export function playCue(cue: CueSound, volume: number): () => void {
  try {
    const c = audio();
    let buffer = buffers.get(cue);
    if (!buffer) {
      const data = renderCue(cue);
      buffer = c.createBuffer(1, data.length, CUE_SAMPLE_RATE);
      buffer.getChannelData(0).set(data);
      buffers.set(cue, buffer);
    }
    const src = c.createBufferSource(), gain = c.createGain();
    src.buffer = buffer;
    gain.gain.value = Math.min(1, Math.max(0, volume));
    src.connect(gain).connect(c.destination);
    src.start();
    markCue(performance.now() + (buffer.length / CUE_SAMPLE_RATE) * 1000);
    return () => {
      try {
        markCue(performance.now() + 40);
        const t = c.currentTime;
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0, t + 0.03);
        src.stop(t + 0.04);
      } catch { /* đã dừng */ }
    };
  } catch { return () => {}; /* không có audio */ }
}

const queue = createCueDefer({
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  play: playCue,
  clearMic: yieldSoftHolds,
});
subscribeAudioBusy((busy) => queue.setBusy(busy));

/** Tin từ main trên kênh "news". */
export function onCueNews(n: { cue?: CueSound; volume?: number; cancel?: CueSound }): void {
  if (n.cancel) queue.cancel(n.cancel);
  else if (n.cue) queue.request(n.cue, n.volume ?? 0);
}
