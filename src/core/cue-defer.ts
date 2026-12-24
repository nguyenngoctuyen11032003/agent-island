/**
 * Phía giao diện: không bao giờ phát âm báo khi mic đang thu một lượt nói hoặc máy đang đọc to. Âm bị giữ lại theo loại, khi rảnh một nhịp
 * thì chỉ phát âm quan trọng nhất. Mic mở giữa lúc đang phát thì cắt tiếng. Thuần.
 */
import type { CueSound } from "./cue-synth";

export const CUE_SETTLE_MS = 700;
const RANK: Record<CueSound, number> = { need: 5, reminder: 4, error: 3, limit: 2, stopped: 1, done: 0 };
/** Giữ lâu hơn ngần này thì tin đã cũ. "need" không tự hết hạn: đã trả lời thì main gọi cancel. */
const KEEP_MS: Partial<Record<CueSound, number>> = { done: 60_000, stopped: 60_000, error: 10 * 60_000, limit: 10 * 60_000, reminder: 10 * 60_000 };

export interface CueDeferDeps {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  /** Phát ngay; trả hàm dừng. */
  play(cue: CueSound, volume: number): () => void;
  /** Gọi ngay trước khi phát: lấy lại mic từ lượt nghe đang chờ mà chưa ai nói. false = thật ra đang bận (đã báo qua setBusy), giữ âm lại. */
  clearMic?(): boolean;
}

export function createCueDefer(d: CueDeferDeps) {
  let busy = false;
  /** Giữ riêng từng loại: "cần bạn" được trả lời trong lúc chờ thì lời nhắc, lỗi đang giữ vẫn còn. */
  const held = new Map<CueSound, { volume: number; at: number }>();
  let timer: unknown;
  let current: { cue: CueSound; stop: () => void } | undefined;
  const stop = () => { current?.stop(); current = undefined; };
  const play = (cue: CueSound, volume: number) => { stop(); current = { cue, stop: d.play(cue, volume) }; };
  const clear = () => { if (timer !== undefined) d.clearTimer(timer); timer = undefined; };
  const flush = () => {
    timer = undefined;
    const [best] = [...held].filter(([cue, h]) => d.now() - h.at <= (KEEP_MS[cue] ?? Infinity)).sort((a, b) => RANK[b[0]] - RANK[a[0]]);
    if (best && !(d.clearMic?.() ?? true)) return; // giữ nguyên: rảnh lại thì setBusy(false) hẹn phát tiếp
    held.clear();
    if (best) play(best[0], best[1].volume);
  };

  return {
    request(cue: CueSound, volume: number): void {
      if (!busy && timer === undefined && (d.clearMic?.() ?? true)) return play(cue, volume);
      held.set(cue, { volume, at: d.now() });
    },
    cancel(cue: CueSound): void {
      held.delete(cue);
      if (current?.cue === cue) stop();
    },
    setBusy(on: boolean): void {
      if (on === busy) return;
      busy = on;
      clear();
      if (on) stop();
      else if (held.size) timer = d.setTimer(flush, CUE_SETTLE_MS);
    },
  };
}
