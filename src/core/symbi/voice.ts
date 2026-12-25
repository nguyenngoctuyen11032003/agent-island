// Âm thanh của thú cưng: tổng hợp bằng công thức (không tệp, không trích từ phim hay nguồn nào khác). Mỗi tiếng có 3 biến thể.
import type { SymbiKind } from "./types";

export const VOICE_RATE = 24_000;
export const VOICES = ["tap", "grip", "release", "dash", "call", "content", "daze", "rest", "wake", "coil", "charge"] as const;
export type Voice = (typeof VOICES)[number];
/** tiếng chỉ có ở chế độ "Đầy đủ" */
export const VOICE_FULL_ONLY: ReadonlySet<Voice> = new Set(["dash", "coil", "charge", "rest"]);
/** khoảng cách tối thiểu giữa hai lần phát cùng một tiếng (ms) */
export const VOICE_GAP: Record<Voice, number> = { tap: 70, grip: 400, release: 300, dash: 900, call: 900, content: 2500, daze: 2500, rest: 8000, wake: 3000, coil: 260, charge: 900 };

const TAU = Math.PI * 2;
const DUR: Record<SymbiKind, Record<Voice, number>> = {
  ink: { tap: 0.13, grip: 0.3, release: 0.2, dash: 0.38, call: 1.15, content: 1.4, daze: 1.3, rest: 1.1, wake: 0.7, coil: 0.2, charge: 1.1 },
  cat: { tap: 0.08, grip: 0.16, release: 0.12, dash: 0.24, call: 0.62, content: 2.1, daze: 1.1, rest: 1.3, wake: 0.55, coil: 0.14, charge: 0.7 },
};
const env = (t: number, d: number, a: number, r: number) => Math.min(1, t / a) * Math.min(1, Math.max(0, d - t) / r);

/** Một tiếng, biên độ -1..1. Cùng (kind, voice, variant) luôn ra cùng một mẫu. */
export function renderVoice(kind: SymbiKind, voice: Voice, variant: number): Float32Array {
  const d = DUR[kind][voice], n = Math.floor(d * VOICE_RATE), out = new Float32Array(n), pitch = 1 + ((variant % 3) - 1) * 0.07;
  let seed = 7919 * (variant + 1) + VOICES.indexOf(voice) * 104_729, ph = 0, ph2 = 0, l1 = 0, l2 = 0, b1 = 0, b2 = 0;
  const noise = () => { seed = (seed * 48_271) % 2_147_483_647; return (seed / 2_147_483_647) * 2 - 1; };
  /** lọc cộng hưởng hai cực */
  const band = (x: number, f: number, q: number) => { const g = 2 * Math.sin((Math.PI * Math.min(f, VOICE_RATE / 6)) / VOICE_RATE); b1 += g * (x - b1 * q - b2); b2 += g * b1; return b1; };
  const low = (x: number, f: number) => { const k = 1 - Math.exp((-TAU * f) / VOICE_RATE); l1 += k * (x - l1); l2 += k * (l1 - l2); return l2; };
  const osc = (f: number) => { ph += f / VOICE_RATE; return ph % 1; };
  const sine = (f: number) => Math.sin(TAU * osc(f));
  const saw = (f: number) => { ph2 += f / VOICE_RATE; return (ph2 % 1) * 2 - 1; };
  /** giọt nhớt: cao độ vọt lên rồi tắt, đặt dày thưa tuỳ tiếng */
  const drip = (t: number, at: number, f: number, len: number) => { const u = (t - at) / len; return u < 0 || u > 1 ? 0 : Math.sin(TAU * f * (u + u * u * 0.9) * len) * Math.sin(u * Math.PI) ** 0.6 * (1 - u); };

  for (let i = 0; i < n; i++) {
    const t = i / VOICE_RATE, u = t / d;
    let x = 0;
    if (kind === "ink") {
      if (voice === "tap") x = drip(t, 0, 230 * pitch, 0.09) * 0.8 + band(noise(), 900 * pitch, 0.5) * 0.25 * Math.exp(-t * 60);
      else if (voice === "grip") x = (band(noise(), (420 + 500 * u) * pitch, 0.35) * 0.45 + sine((92 + 40 * u) * pitch) * 0.35) * env(t, d, 0.03, 0.12);
      else if (voice === "release") x = drip(t, 0, 330 * pitch, 0.12) * 0.6 + drip(t, 0.06, 470 * pitch, 0.1) * 0.4;
      else if (voice === "dash") x = band(noise(), (300 + 1500 * Math.sin(u * Math.PI)) * pitch, 0.6) * 0.5 * Math.sin(u * Math.PI) ** 1.5;
      else if (voice === "call") {
        // tiếng gọi dưới nước: hai nốt trong trượt lên rồi võng xuống, kèm bong bóng
        const f = (250 + 210 * Math.sin(u * Math.PI) - 70 * u) * pitch * (1 + 0.014 * Math.sin(TAU * 5.5 * t));
        x = (sine(f) * 0.5 + Math.sin(TAU * 1.5 * ph) * 0.2 + drip(t, 0.12, 420 * pitch, 0.12) * 0.3 + drip(t, 0.7, 560 * pitch, 0.12) * 0.3) * env(t, d, 0.08, 0.45);
      } else if (voice === "content") x = low(saw(48 * pitch) * (0.55 + 0.45 * Math.sin(TAU * 21 * t)), 420) * 0.8 * env(t, d, 0.2, 0.4) + drip(t, 0.3, 200, 0.1) * 0.2 + drip(t, 0.85, 250, 0.1) * 0.2;
      else if (voice === "daze") x = sine((210 + 90 * Math.sin(TAU * 3.4 * t)) * (1 - 0.45 * u) * pitch) * 0.3 * env(t, d, 0.03, 0.5) + [0, 0.11, 0.2, 0.34, 0.5].reduce((a, q, k) => a + drip(t, q, (260 + k * 70) * pitch, 0.1), 0) * 0.35;
      else if (voice === "rest") x = low(noise(), 330 * (1 - 0.5 * u)) * 1.1 * Math.sin(u * Math.PI) ** 2 + sine(70 * (1 - 0.4 * u)) * 0.22 * env(t, d, 0.2, 0.5);
      else if (voice === "wake") x = [0, 0.09, 0.17, 0.24, 0.3, 0.35].reduce((a, q, k) => a + drip(t, q, (170 + k * 62) * pitch, 0.11), 0) * 0.45;
      else if (voice === "coil") x = band(noise(), (500 + 700 * u) * pitch, 0.4) * 0.3 * Math.sin(u * Math.PI);
      else x = (sine((55 + 120 * u * u) * pitch) * 0.45 + band(noise(), 240 + 900 * u, 0.4) * 0.2) * u * env(t, d, 0.05, 0.06);
    } else {
      if (voice === "tap") x = (low(noise(), 900) * 1.4 + sine(150 * pitch * (1 - 0.4 * u)) * 0.5) * Math.exp(-t * 55);
      else if (voice === "grip") x = band(noise(), 2300 * pitch, 0.7) * 0.35 * (Math.sin(TAU * 34 * t) > 0 ? 1 : 0.15) * env(t, d, 0.01, 0.05);
      else if (voice === "release") x = low(noise(), 700) * Math.exp(-t * 40);
      else if (voice === "dash") x = [0, 0.06, 0.12, 0.18].reduce((a, q) => a + (t > q ? Math.exp(-(t - q) * 90) : 0), 0) * low(noise(), 620) * 1.2;
      else if (voice === "call") {
        // "meo": nguồn giọng cao giàu hoạ âm, formant trượt từ i sang a rồi khép về u
        const f = (520 + 230 * Math.sin(Math.min(1, u * 1.25) * Math.PI) ** 0.8 - 110 * u) * pitch * (1 + 0.012 * Math.sin(TAU * 6.5 * t)), p = osc(f), glot = (p < 0.42 ? Math.sin((p / 0.42) * Math.PI) : -0.32) - 0.12;
        const open = Math.sin(Math.min(1, u * 1.1) * Math.PI), voiced = band(glot + noise() * 0.03, 900 + 950 * open, 0.32);
        x = Math.tanh(voiced * 0.75 + low(glot, 1100) * 0.5) * 0.62 * env(t, d, 0.05, 0.2);
      } else if (voice === "content") x = Math.tanh(low(noise() * 0.5 + saw(26) * 0.8, 230 + 60 * Math.sin(TAU * 0.9 * t)) * (0.45 + 0.55 * Math.sin(TAU * 25 * t) ** 2) * 1.2) * 0.8 * env(t, d, 0.25, 0.4);
      else if (voice === "daze") x = sine((900 + 260 * Math.sin(TAU * 5 * t)) * (1 - 0.4 * u) * pitch) * 0.2 * env(t, d, 0.02, 0.4);
      else if (voice === "rest") x = low(noise(), 520) * 0.9 * Math.sin(u * Math.PI) ** 2;
      else if (voice === "wake") { const f = (640 + 190 * Math.sin(u * Math.PI)) * pitch * (1 + 0.05 * Math.sin(TAU * 24 * t)), p = osc(f); x = low((p < 0.45 ? 1 : -0.6), 1500) * 0.32 * env(t, d, 0.05, 0.2); }
      else if (voice === "coil") x = low(noise(), 800) * 0.7 * Math.sin(u * Math.PI);
      else x = sine((190 + 60 * u) * pitch) * 0.12 * (0.5 + 0.5 * Math.sin(TAU * 17 * t)) * env(t, d, 0.05, 0.1);
    }
    // vuốt hai đầu để không lách tách
    out[i] = Math.max(-1, Math.min(1, x)) * Math.min(1, t / 0.003) * Math.min(1, (d - t) / 0.008);
  }
  return out;
}
