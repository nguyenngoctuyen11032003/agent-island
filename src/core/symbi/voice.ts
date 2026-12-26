// Âm thanh của thú cưng: tổng hợp bằng công thức (không tệp, không trích từ nguồn nào khác). Giọng thật ở chỗ có dây thanh rung, khoang miệng
// mở khép dần và hơi thở; tiếng động có trọng lượng của bàn chân, thớ vải, chất nhớt. Mỗi tiếng có 3 biến thể để nghe không lặp.
import type { SymbiKind } from "./types";

export const VOICE_RATE = 32_000;
export const VOICES = ["tap", "step", "grip", "release", "call", "content", "daze", "rest", "wake", "coil", "charge"] as const;
export type Voice = (typeof VOICES)[number];
/** tiếng chỉ có ở chế độ "Đầy đủ" */
export const VOICE_FULL_ONLY: ReadonlySet<Voice> = new Set(["step", "coil", "charge", "rest"]);
/** khoảng cách tối thiểu giữa hai lần phát cùng một tiếng (ms) */
export const VOICE_GAP: Record<Voice, number> = { tap: 70, step: 55, grip: 400, release: 250, call: 700, content: 2500, daze: 2500, rest: 6000, wake: 2500, coil: 150, charge: 900 };

/** tiếng vuốt chuột: dải tần của tiếng gió theo tốc độ, độ gọn của dải, độ lớn. Phát liên tục bằng bộ lọc sống nên bám tay tức thì. */
export const GLIDE: Record<SymbiKind, { low: number; high: number; q: number; gain: number }> = {
  venom: { low: 210, high: 1050, q: 1.5, gain: 1 }, cat: { low: 620, high: 2300, q: 0.9, gain: 0.5 }, dog: { low: 420, high: 1500, q: 0.8, gain: 0.62 },
};
/** px/giây: dưới `from` thì im, tới `full` là lớn nhất */
export const GLIDE_SPEED = { from: 260, full: 3600 } as const;
/** tốc độ chuột → 0..1; chậm thì rất khẽ, vung nhanh mới nghe rõ */
export const glideAmount = (speed: number): number => Math.min(1, Math.max(0, (speed - GLIDE_SPEED.from) / (GLIDE_SPEED.full - GLIDE_SPEED.from))) ** 0.8;

const TAU = Math.PI * 2, R = VOICE_RATE;
const DUR: Record<SymbiKind, Record<Voice, number>> = {
  venom: { tap: 0.17, step: 0.06, grip: 0.42, release: 0.2, call: 1.25, content: 2.1, daze: 1.5, rest: 1.9, wake: 0.95, coil: 0.2, charge: 1.1 },
  cat: { tap: 0.12, step: 0.06, grip: 0.4, release: 0.14, call: 0.86, content: 2.6, daze: 1.5, rest: 2.2, wake: 0.62, coil: 0.2, charge: 0.8 },
  dog: { tap: 0.14, step: 0.075, grip: 0.55, release: 0.16, call: 0.82, content: 2.2, daze: 1.6, rest: 2.2, wake: 0.85, coil: 0.2, charge: 0.7 },
};
/** độ lớn (RMS của khoảng to nhất): giọng nổi rõ, tiếng nền rất khẽ */
const LOUD: Record<Voice, number> = { tap: 0.15, step: 0.045, grip: 0.08, release: 0.1, call: 0.21, content: 0.085, daze: 0.11, rest: 0.045, wake: 0.12, coil: 0.055, charge: 0.055 };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
/** đường gãy khúc bo mềm: [mốc, giá trị, mốc, giá trị, …] */
const path = (u: number, ...p: number[]): number => {
  if (u <= p[0]!) return p[1]!;
  for (let i = 2; i < p.length; i += 2) if (u <= p[i]!) return lerp(p[i - 1]!, p[i + 1]!, smooth(p[i - 2]!, p[i]!, u));
  return p[p.length - 1]!;
};
const env = (t: number, d: number, a: number, r: number) => smooth(0, a, t) * smooth(0, r, d - t);
/** gõ: vọt lên trong 1,5 ms rồi tắt dần */
const knock = (t: number, at: number, k: number) => (t < at ? 0 : Math.min(1, (t - at) / 0.0015) * Math.exp(-(t - at) * k));

/** cộng hưởng dải hẹp (bộ lọc biến trạng thái), đỉnh luôn bằng 1 */
function reso() {
  let lo = 0, ba = 0;
  return (x: number, f: number, width: number) => { const g = Math.tan((Math.PI * Math.min(f, R * 0.45)) / R), k = width / f, a = 1 / (1 + g * (g + k)), v3 = x - lo, v1 = a * ba + g * a * v3, v2 = lo + g * v1; ba = 2 * v1 - ba; lo = 2 * v2 - lo; return v1 * k; };
}
function lowpass() { let a = 0, b = 0; return (x: number, f: number) => { const k = 1 - Math.exp((-TAU * f) / R); a += k * (x - a); b += k * (a - b); return b; }; }

/** Một tiếng, biên độ -1..1. Cùng (kind, voice, variant) luôn ra cùng một mẫu. */
export function renderVoice(kind: SymbiKind, voice: Voice, variant: number): Float32Array {
  const v = ((variant % 3) + 3) % 3, tune = [1, 0.93, 1.08][v]!, d = DUR[kind][voice] * (voice === "call" ? [1, 0.74, 0.92][v]! : 1), tail = voice === "call" || voice === "wake" || voice === "daze" ? 0.16 : 0.03;
  const n = Math.floor((d + tail) * R), out = new Float32Array(n);
  let seed = 7919 * (v + 1) + VOICES.indexOf(voice) * 104_729 + kind.length * 3571, ph = 0, ph2 = 0, drift = 0;
  const noise = () => { seed = (seed * 48_271) % 2_147_483_647; return (seed / 2_147_483_647) * 2 - 1; };
  const f1 = reso(), f2 = reso(), f3 = reso(), f4 = reso(), f5 = reso(), lp = lowpass(), lp2 = lowpass();
  const osc = (f: number) => Math.sin(TAU * (ph += f / R)), osc2 = (f: number) => Math.sin(TAU * (ph2 += f / R));
  /** xung dây thanh: mở từ từ, khép nhanh; rung nhẹ tự nhiên */
  const folds = (f: number, open = 0.62) => { drift += (noise() * 0.02 - drift) * 0.002; ph += (f * (1 + drift * 6)) / R; const p = ph % 1, a = open * 0.68; return (p < a ? 0.5 - 0.5 * Math.cos((Math.PI * p) / a) : p < open ? Math.cos((Math.PI / 2) * ((p - a) / (open - a))) : 0) - open * 0.55; };
  /** khoang miệng: ba cộng hưởng chính, kèm phần thô để tiếng không rỗng */
  const mouth = (x: number, a: number, b: number, c: number, bright: number) => f1(x, a, 130) * 1 + f2(x, b, 190) * bright + f3(x, c, 300) * bright * 0.5 + lp2(x, 700) * 0.18;
  const blip = (t: number, at: number, from: number, to: number, len: number) => { const u = (t - at) / len; return u < 0 || u > 1 ? 0 : Math.sin(TAU * len * (from * u + ((to - from) * u * u) / 2)) * Math.sin(Math.PI * u ** 0.6); };
  /** thêm họa âm cao: giọng cao mà thiếu chúng thì nghe như tiếng sáo */
  let edge = 0; const ring = (x: number, k: number) => { const y = x * (1 - k * 0.6) + (x - edge) * 7 * k; edge = x; return y; };

  const VENOM: Record<Voice, (t: number, u: number) => number> = {
    // giọt nhớt quật trúng: "tóc" trầm, ướt
    tap: (t) => blip(t, 0, 430 * tune, 130, 0.085) * 0.9 + f4(noise(), 1500 * tune, 900) * knock(t, 0, 95) * 1.6 + blip(t, 0.05, 260 * tune, 620 * tune, 0.07) * 0.32,
    step: (t) => blip(t, 0, 240 * tune, 380 * tune, 0.05),
    // kéo dãn: cao dần, rít khẽ như cao su ướt
    grip: (t, u) => (osc(lerp(95, 175, u) * tune) * 0.5 + f4(noise(), lerp(420, 1000, u), 300) * 1.4) * (0.72 + 0.28 * Math.sin(TAU * (15 + 9 * u) * t)) * env(t, d, 0.05, 0.16),
    release: (t) => blip(t, 0, 170, 560 * tune, 0.08) * 0.7 + f4(noise(), 1100, 900) * knock(t, 0.055, 70) + blip(t, 0.09, 420, 240, 0.09) * 0.35,
    // gầm: dây thanh trầm chồng nhau, họng mở ra rồi khép, có lực ngực bên dưới
    call: (t, u) => {
      const f = path(u, 0, 62, 0.22, 98, 0.6, 84, 1, 50) * tune, rough = 0.62 + 0.38 * Math.sin(TAU * 27 * t + Math.sin(TAU * 3.1 * t) * 2), g = folds(f, 0.5) + 0.6 * ((ph2 += (f * 1.504) / R) % 1 < 0.4 ? 0.6 : -0.4), a = env(t, d, 0.09, 0.55);
      return Math.tanh((mouth(g * rough + noise() * 0.22 * rough, path(u, 0, 320, 0.3, 720, 1, 360), path(u, 0, 850, 0.3, 1350, 1, 900), 2500, 0.8) * 2.2 + Math.sin(TAU * f * 0.5 * t) * 0.16) * 1.2) * a;
    },
    // khoái chí: rền ấm, trầm, có nhịp như thở
    content: (t) => { const breath = 0.6 + 0.4 * Math.sin(TAU * 0.95 * t - 1.2), p = (t * 23 * tune) % 1, x = ring(folds(92 * tune, 0.5), 0.8) * (0.35 + 0.65 * Math.exp(-p * 3)) + noise() * 0.35 * Math.exp(-p * 6); return (mouth(x, lerp(360, 520, breath), 980, 2100, 0.55) * 1.5 + osc2(92 * tune) * 0.05 + blip(t, 0.5, 300, 520, 0.12) * 0.12 + blip(t, 1.25, 340, 600, 0.12) * 0.1) * breath * env(t, d, 0.25, 0.5); },
    daze: (t, u) => f4(noise(), 420 + 520 * (0.5 + 0.5 * Math.sin(TAU * 2.9 * t)), 260) * 1.8 * (0.5 + 0.5 * Math.sin(TAU * 2.9 * t - 0.8)) * smooth(1, 0.55, u) * smooth(0, 0.08, t) + osc(lerp(230, 95, u) * (1 + 0.13 * Math.sin(TAU * 4.2 * t))) * 0.2 * env(t, d, 0.05, 0.7) + [0.1, 0.28, 0.5, 0.78, 1.08].reduce((a, q, k) => a + blip(t, q, 250 + k * 40, 480 + k * 50, 0.09), 0) * 0.3,
    rest: (t, u) => lp(noise(), lerp(420, 190, u)) * 2.4 * Math.sin(Math.PI * u) ** 1.6 + osc(lerp(66, 48, u)) * 0.1 * Math.sin(Math.PI * u),
    wake: (t, u) => [0, 0.09, 0.17, 0.25, 0.33].reduce((a, q, k) => a + blip(t, q, (180 + k * 55) * tune, (330 + k * 90) * tune, 0.1), 0) * 0.4 + mouth(folds(lerp(58, 84, u) * tune, 0.5) * (0.6 + 0.4 * Math.sin(TAU * 25 * t)), 420, 980, 2200, 0.6) * 1.6 * env(t, d, 0.35, 0.4),
    coil: (t, u) => f4(noise(), lerp(420, 1150, u) * tune, 340) * Math.sin(Math.PI * u) ** 1.4 + blip(t, 0.05, 260 * tune, 420 * tune, 0.09) * 0.14,
    charge: (t, u) => (osc(lerp(58, 150, u * u) * tune) * 0.6 + f4(noise(), lerp(240, 900, u), 240) * 1.1) * (0.6 + 0.4 * Math.sin(TAU * (6 * t + 9 * t * t))) * u * env(t, d, 0.05, 0.08),
  };

  /** phục xuống đất: nặng nhẹ theo cỡ con vật */
  const pat = (t: number, at: number, body: number, soft: number) => (lp(noise(), soft * 1.7) * 3.4 * knock(t, at, 58) + blip(t, at, body * 1.35, body * 0.7, 0.07) * 0.42);
  const CAT: Record<Voice, (t: number, u: number) => number> = {
    tap: (t) => pat(t, 0, 185 * tune, 1500),
    step: (t) => pat(t, 0, 210 * tune, 1300),
    // cào len: ba nhịp ngắn
    grip: (t) => f4(noise(), 1750 * tune, 1300) * [0, 0.12, 0.25].reduce((a, q) => a + (t < q ? 0 : Math.sin(Math.PI * Math.min(1, (t - q) / 0.12)) ** 1.5), 0) * (0.7 + 0.3 * Math.sin(TAU * 52 * t)),
    release: (t) => pat(t, 0, 160 * tune, 1000),
    // "meo": môi khép (m) – mở rộng (e) – chụm lại (o); biến thể 1 ngắn, biến thể 2 hỏi (cao lên ở cuối)
    call: (t, u) => {
      const f = (v === 2 ? path(u, 0, 700, 0.3, 880, 0.65, 850, 1, 1010) : path(u, 0, 720, 0.24, 985, 0.55, 915, 1, 640)) * (v === 1 ? 1.06 : 1) * (1 + 0.008 * Math.sin(TAU * 6 * t) * smooth(0.35, 0.6, u));
      const open = path(u, 0, 0, 0.1, 0.12, 0.34, 1, 0.62, 0.8, 1, 0.1), x = ring(folds(f, 0.6), 0.45 + 0.5 * open) + noise() * (0.05 + 0.04 * u);
      return Math.tanh(mouth(x, lerp(620, 1180, open), lerp(1450, 2150, smooth(0, 0.3, u) * (1 - smooth(0.55, 1, u)) * 0.7 + open * 0.3), 3300, 0.35 + 1.9 * open) * 1.3) * env(t, d, 0.075, 0.24) * (0.8 + 0.2 * open);
    },
    // gừ gừ: 26 nhịp mỗi giây, hít vào sáng hơn thở ra
    content: (t) => { const cyc = (t % 1.3) / 1.3, inh = cyc < 0.46, amp = inh ? Math.sin(Math.PI * (cyc / 0.46)) ** 0.5 * 0.75 : Math.sin(Math.PI * ((cyc - 0.46) / 0.54)) ** 0.5, p = (ph2 += (inh ? 28 : 25) / R) % 1, burst = Math.exp(-p * 6.5) * Math.min(1, p * 22), x = (noise() * 0.8 + 0.6) * burst; return (f1(x, 275, 190) * 1.3 + f2(x, inh ? 760 : 560, 320) * 1.2 + f3(x, inh ? 1700 : 1300, 800) * 0.6 + lp(x, 180) * 0.35) * amp * env(t, d, 0.3, 0.5); },
    // quay tít, ngã "bịch", kêu khẽ một tiếng
    daze: (t) => f4(noise(), 700 + 500 * Math.sin(TAU * 2 * t) ** 2, 600) * 1.1 * Math.sin(Math.PI * Math.min(1, t / 0.95)) ** 1.3 * (0.6 + 0.4 * Math.sin(TAU * 4 * t)) + pat(t, 0.97, 120, 800) * 1.1 + (t > 1.12 ? mouth(folds(path((t - 1.12) / 0.36, 0, 820, 0.4, 900, 1, 620), 0.6) , 900, 1900, 3200, 0.9) * 1.3 * env(t - 1.12, 0.36, 0.05, 0.16) : 0),
    rest: (t, u) => { const p = (t * 24) % 1; return lp(noise(), 560) * 1.4 * Math.sin(Math.PI * u) ** 2 + lp2(noise() * Math.exp(-p * 6), 240) * 0.9 * Math.sin(Math.PI * u); },
    // "mrrp" lúc tỉnh giấc: rung lưỡi, vút lên
    wake: (t, u) => mouth(ring(folds(path(u, 0, 430, 0.55, 640, 1, 830) * tune, 0.6), 0.6) + noise() * 0.03, path(u, 0, 560, 1, 980), 1900, 3000, 0.85) * 1.8 * (1 - 0.6 * smooth(0.75, 0.45, u) * (0.5 + 0.5 * Math.sin(TAU * 25 * t))) * env(t, d, 0.05, 0.16),
    coil: (t, u) => f4(noise(), lerp(950, 1350, u) * tune, 800) * Math.sin(Math.PI * u) ** 1.5 + pat(t, 0.02, 170, 700) * 0.4,
    charge: (t) => f4(noise(), 1050, 700) * (Math.max(0, Math.sin(TAU * 4.4 * t)) ** 2) * env(t, d, 0.06, 0.12),
  };

  /** một tiếng sủa: bật hơi, cao độ vồng lên, gắt nhẹ */
  const bark = (t: number, len: number, lowF: number, topF: number) => { if (t < 0 || t > len) return 0; const u = t / len, f = path(u, 0, lowF, 0.32, topF, 1, lowF * 0.82), x = (folds(f, 0.58) * (1 + 0.32 * Math.sin(TAU * f * 0.5 * t)) + noise() * 0.24 * Math.exp(-t * 22)); return Math.tanh(mouth(x, path(u, 0, 620, 0.35, 1120, 1, 640), path(u, 0, 1400, 0.35, 1850, 1, 1250), 2800, 0.7) * 3.4) * Math.min(1, t / 0.012) * smooth(0, len * 0.6, len - t); };
  const DOG: Record<Voice, (t: number, u: number) => number> = {
    tap: (t) => pat(t, 0, 140 * tune, 1100),
    // bàn chân và thẻ tên leng keng rất khẽ
    step: (t) => pat(t, 0, 150 * tune, 900) + (Math.sin(TAU * 4100 * tune * t) + 0.6 * Math.sin(TAU * 6350 * tune * t)) * 0.05 * knock(t, 0.004, 70),
    // gừ đùa khi giằng co
    grip: (t, u) => Math.tanh(mouth(folds(path(u, 0, 88, 0.4, 118, 1, 96) * tune, 0.5) * (0.6 + 0.4 * Math.sin(TAU * 29 * t)) + noise() * 0.1, 480, 1150, 2400, 0.55) * 2.6) * env(t, d, 0.07, 0.2),
    release: (t) => pat(t, 0, 125 * tune, 850),
    // "gâu gâu": hai tiếng vui; biến thể 1 một tiếng trầm rồi một tiếng cao, biến thể 2 nhí nhảnh
    call: (t) => (v === 1 ? bark(t, 0.2, 330, 560) + bark(t - 0.3, 0.17, 430, 760) : v === 2 ? bark(t, 0.15, 520, 880) + bark(t - 0.29, 0.17, 540, 930) : bark(t, 0.18, 440, 760) + bark(t - 0.4, 0.2, 420, 720)),
    // thở hổn hển vui: hít – thở xen kẽ
    content: (t) => { const c = (t * 3.5) % 1, out2 = c < 0.5, q = Math.sin(Math.PI * (out2 ? c * 2 : (c - 0.5) * 2)) ** 1.6; return (f1(noise(), out2 ? 1500 : 2150, 900) * 1.3 + f2(noise(), out2 ? 620 : 900, 500) * 0.5 + folds(out2 ? 240 : 300) * 0.025) * q * (out2 ? 1 : 0.6) * env(t, d, 0.12, 0.35); },
    daze: (t) => f4(noise(), 520 + 420 * Math.sin(TAU * 2 * t) ** 2, 520) * 1.1 * Math.sin(Math.PI * Math.min(1, t / 0.95)) ** 1.3 * (0.6 + 0.4 * Math.sin(TAU * 4 * t)) + pat(t, 0.97, 95, 650) * 1.2 + (t > 1.14 ? mouth(folds(path((t - 1.14) / 0.42, 0, 640, 0.35, 860, 1, 520), 0.8), 800, 1500, 2700, 0.28) * 1.2 * env(t - 1.14, 0.42, 0.06, 0.2) : 0),
    rest: (t, u) => (u < 0.42 ? f1(noise(), 760, 520) * 0.8 * Math.sin(Math.PI * (u / 0.42)) ** 2 : lp(noise(), lerp(520, 280, u)) * 1.9 * Math.max(0, Math.sin(Math.PI * ((u - 0.42) / 0.58))) ** 1.6),
    // ngáp: "aaau" vút lên rồi võng xuống
    wake: (t, u) => mouth(ring(folds(path(u, 0, 420, 0.38, 900, 1, 480) * tune, 0.66), 0.4) + noise() * 0.05, path(u, 0, 520, 0.45, 1000, 1, 560), path(u, 0, 1200, 0.45, 1600, 1, 1000), 2600, 0.6) * 2 * env(t, d, 0.12, 0.34),
    coil: (t, u) => f4(noise(), lerp(700, 1000, u) * tune, 620) * Math.sin(Math.PI * u) ** 1.5 + pat(t, 0.02, 130, 560) * 0.45,
    charge: (t, u) => mouth(folds(path(u, 0, 560, 0.6, 720, 1, 860) * tune, 0.82), 700, 1500, 2600, 0.2) * env(t, d, 0.2, 0.25),
  };

  const say = (kind === "venom" ? VENOM : kind === "cat" ? CAT : DOG)[voice];
  let hp = 0, prev = 0;
  for (let i = 0; i < n; i++) { const t = i / R, x = t <= d ? say(t, t / d) : 0; hp = 0.993 * (hp + x - prev); prev = x; out[i] = hp; }
  // tiếng vang phòng nhỏ: giọng đỡ khô
  if (tail > 0.1) { const soft = lowpass(); for (let i = 0; i < n; i++) { const w = (ms: number) => (i > ms * 32 ? out[i - ms * 32]! : 0); out[i] = out[i]! + soft(w(23) * 0.16 + w(37) * 0.13 + w(61) * 0.1, 2600); } }
  // cân độ lớn theo đoạn to nhất rồi chặn đỉnh mềm
  const win = Math.floor(R * 0.04); let loud = 1e-6;
  for (let o = 0; o < n; o += win) { let q = 0; for (let i = o; i < Math.min(n, o + win); i++) q += out[i]! ** 2; loud = Math.max(loud, Math.sqrt(q / win)); }
  const gain = LOUD[voice] / loud;
  for (let i = 0; i < n; i++) { const t = i / R, x = out[i]! * gain; out[i] = (Math.abs(x) < 0.6 ? x : Math.sign(x) * (0.6 + 0.35 * Math.tanh((Math.abs(x) - 0.6) / 0.35))) * Math.min(1, t / 0.0015) * Math.min(1, (n / R - t) / 0.012); }
  return out;
}
