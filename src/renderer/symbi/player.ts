import { renderVoice, VOICE_RATE, type Voice } from "../../core/symbi/voice";
import type { SymbiKind, SymbiSound } from "../../core/symbi/types";

/** Phát tiếng thú cưng bằng WebAudio. Mẫu tính một lần rồi giữ lại; tối đa vài tiếng cùng lúc; đổi nhẹ cao độ mỗi lần phát. */
const LEVEL: Record<SymbiSound, number> = { off: 0, subtle: 0.2, full: 0.5 };
const MAX_LIVE = 4;

export function createPlayer() {
  let ctx: AudioContext | null = null, live = 0, turn = 0, sleep: ReturnType<typeof setTimeout> | null = null;
  const cache = new Map<string, AudioBuffer>();
  return {
    play(kind: SymbiKind, voice: Voice, level: SymbiSound): void {
      if (LEVEL[level] === 0 || live >= MAX_LIVE) return;
      try {
        ctx ??= new AudioContext();
        if (ctx.state === "suspended") void ctx.resume();
        const variant = turn++ % 3, key = `${kind}:${voice}:${variant}`;
        let b = cache.get(key);
        if (!b) { const data = renderVoice(kind, voice, variant); b = ctx.createBuffer(1, data.length, VOICE_RATE); b.getChannelData(0).set(data); cache.set(key, b); }
        const src = ctx.createBufferSource(), gain = ctx.createGain();
        src.buffer = b; src.playbackRate.value = 0.96 + Math.random() * 0.08; gain.gain.value = LEVEL[level];
        src.connect(gain).connect(ctx.destination); live++;
        src.onended = () => { live = Math.max(0, live - 1); gain.disconnect(); };
        src.start();
        // thiết bị âm thanh không bị giữ mở khi đã im
        if (sleep) clearTimeout(sleep);
        sleep = setTimeout(() => { if (live === 0) void ctx?.suspend(); }, 4000);
      } catch { /* máy không có loa */ }
    },
    dispose(): void { if (sleep) clearTimeout(sleep); void ctx?.close().catch(() => {}); ctx = null; cache.clear(); },
  };
}
