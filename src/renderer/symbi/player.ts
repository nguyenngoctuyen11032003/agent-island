import { GLIDE, glideAmount, renderVoice, VOICE_RATE, VOICES, type Voice } from "../../core/symbi/voice";
import type { SymbiKind, SymbiSound } from "../../core/symbi/types";

/** Phát tiếng thú cưng bằng WebAudio, ưu tiên không trễ: mẫu tính sẵn từ lúc chọn nhân vật, thiết bị âm thanh thức dậy ngay khi chuột
 *  nhúc nhích, còn tiếng vuốt là một luồng gió chạy liên tục mà độ to và cao độ bám theo tốc độ chuột từng khung. */
const LEVEL: Record<SymbiSound, number> = { off: 0, subtle: 0.42, full: 0.95 };
const MAX_LIVE = 6, VARIANTS = 3;
/** im lâu chừng này thì trả thiết bị âm thanh */
const REST_MS = 20_000;

interface Wind { kind: SymbiKind; src: AudioBufferSourceNode; band: BiquadFilterNode; gain: GainNode }

export function createPlayer() {
  let ctx: AudioContext | null = null, live = 0, turn = 0, sleep: ReturnType<typeof setTimeout> | null = null, wind: Wind | null = null, dead = false, warming = "", armed = 0;
  const cache = new Map<string, AudioBuffer>();

  /** mở (hoặc đánh thức) thiết bị âm thanh; tự nghỉ khi im đủ lâu */
  function wake(): AudioContext {
    ctx ??= new AudioContext({ latencyHint: "interactive" });
    if (ctx.state === "suspended") void ctx.resume();
    const now = performance.now();
    if (now - armed > 2000 || sleep === null) { armed = now; if (sleep) clearTimeout(sleep); sleep = setTimeout(() => { sleep = null; if (live === 0) void ctx?.suspend(); }, REST_MS); }
    return ctx;
  }
  function buffer(c: AudioContext, kind: SymbiKind, voice: Voice, variant: number): AudioBuffer {
    const key = `${kind}:${voice}:${variant}`;
    let b = cache.get(key);
    if (!b) { const data = renderVoice(kind, voice, variant); b = c.createBuffer(1, data.length, VOICE_RATE); b.getChannelData(0).set(data); cache.set(key, b); }
    return b;
  }
  function blow(c: AudioContext, kind: SymbiKind): Wind {
    if (wind?.kind === kind) return wind;
    if (wind) { wind.src.stop(); wind.gain.disconnect(); }
    // gió: 2 giây nhiễu hồng nối vòng êm
    const n = 2 * c.sampleRate, b = c.createBuffer(1, n, c.sampleRate), x = b.getChannelData(0);
    let a = 0, d = 0, e = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; a = 0.997 * a + w * 0.03; d = 0.963 * d + w * 0.08; e = 0.57 * e + w * 0.3; x[i] = (a + d + e) * 0.8; }
    const m = Math.floor(c.sampleRate * 0.05); for (let i = 0; i < m; i++) { const k = i / m; x[i] = x[i]! * Math.sqrt(k) + x[n - m + i]! * Math.sqrt(1 - k); }
    const src = c.createBufferSource(), band = c.createBiquadFilter(), gain = c.createGain();
    src.buffer = b; src.loop = true; src.loopEnd = (n - m) / c.sampleRate; band.type = "bandpass"; band.Q.value = GLIDE[kind].q; gain.gain.value = 0;
    src.connect(band).connect(gain).connect(c.destination); src.start();
    return (wind = { kind, src, band, gain });
  }

  return {
    /** tính sẵn mọi tiếng của nhân vật lúc máy rảnh, từng tiếng một để không khựng hình */
    warm(kind: SymbiKind, level: SymbiSound): void {
      if (LEVEL[level] === 0 || warming === kind) return;
      warming = kind;
      const jobs = Array.from({ length: VARIANTS }, (_, v) => VOICES.map((x) => [x, v] as const)).flat();
      const next = (): void => { const j = jobs.shift(); if (!j || dead || warming !== kind) return; try { buffer(wake(), kind, j[0], j[1]); } catch { return; } setTimeout(next, 24); };
      setTimeout(next, 0);
    },
    play(kind: SymbiKind, voice: Voice, level: SymbiSound): void {
      if (LEVEL[level] === 0 || live >= MAX_LIVE) return;
      try {
        const c = wake(), src = c.createBufferSource(), gain = c.createGain();
        src.buffer = buffer(c, kind, voice, turn++ % VARIANTS); src.playbackRate.value = 0.97 + Math.random() * 0.06; gain.gain.value = LEVEL[level] * (voice === "step" ? 0.7 + Math.random() * 0.5 : 1);
        src.connect(gain).connect(c.destination); live++;
        src.onended = () => { live = Math.max(0, live - 1); gain.disconnect(); };
        src.start();
      } catch { /* máy không có loa */ }
    },
    /** gọi mỗi khung với tốc độ chuột (px/giây) */
    glide(kind: SymbiKind, speed: number, level: SymbiSound): void {
      if (LEVEL[level] === 0 || speed <= 0) return;
      try {
        // chuột vừa nhúc nhích đã đánh thức thiết bị, nên tới lúc cần tiếng là có ngay
        const c = wake(), k = glideAmount(speed);
        if (k === 0 && !wind) return;
        const w = blow(c, kind), g = GLIDE[kind], t = c.currentTime;
        w.gain.gain.cancelAndHoldAtTime(t); w.gain.gain.setTargetAtTime(k * g.gain * LEVEL[level] * 0.5, t, 0.014);
        // không có khung kế tiếp (chuột dừng, thú cưng bị ẩn) thì gió tự tắt
        w.gain.gain.setTargetAtTime(0, t + 0.045, 0.045);
        w.band.frequency.cancelAndHoldAtTime(t); w.band.frequency.setTargetAtTime(g.low * (g.high / g.low) ** k, t, 0.02);
      } catch { /* máy không có loa */ }
    },
    dispose(): void { dead = true; if (sleep) clearTimeout(sleep); void ctx?.close().catch(() => {}); ctx = null; wind = null; cache.clear(); },
  };
}

/** Tốc độ con trỏ giữa hai khung, tính từ chính vị trí chuột chứ không phải thân thú cưng (thân luôn theo sau). */
export function createSpeed(): (x: number, y: number, dt: number) => number {
  let px = NaN, py = 0, v = 0;
  return (x, y, dt) => { const now = Number.isNaN(px) ? 0 : Math.hypot(x - px, y - py) / Math.max(dt, 0.004); px = x; py = y; v = now > v ? now : v + (now - v) * (1 - Math.exp(-28 * dt)); return v < 1 ? 0 : v; };
}
