// Âm thanh của thú cưng: tổng hợp bằng công thức (không tệp, không trích từ nguồn nào khác). Giọng thật ở chỗ có dây thanh rung, khoang miệng
// mở khép dần và hơi thở; tiếng động có trọng lượng của bàn chân, thớ vải, chất nhớt. Mỗi tiếng có 3 biến thể để nghe không lặp.
import type { SymbiKind } from "./types";

export const VOICE_RATE = 32_000;
export const VOICES = ["tap", "grip", "release", "call", "content", "daze", "rest", "wake", "coil", "charge"] as const;
export type Voice = (typeof VOICES)[number];
/** tiếng chỉ có ở chế độ "Đầy đủ" */
export const VOICE_FULL_ONLY: ReadonlySet<Voice> = new Set(["coil", "charge", "rest"]);
/** khoảng cách tối thiểu giữa hai lần phát cùng một tiếng (ms) */
export const VOICE_GAP: Record<Voice, number> = { tap: 70, grip: 400, release: 250, call: 700, content: 2500, daze: 2500, rest: 6000, wake: 2500, coil: 150, charge: 900 };

/** tiếng vuốt chuột: dải tần của tiếng gió theo tốc độ, độ gọn của dải, độ lớn. Phát liên tục bằng bộ lọc sống nên bám tay tức thì. */
export const GLIDE: Record<SymbiKind, { low: number; high: number; q: number; gain: number }> = {
  venom: { low: 210, high: 1050, q: 1.5, gain: 1 }, cat: { low: 620, high: 2300, q: 0.9, gain: 0.5 }, dog: { low: 420, high: 1500, q: 0.8, gain: 0.62 },
};
/** px/giây: dưới `from` thì im, tới `full` là lớn nhất */
export const GLIDE_SPEED = { from: 420, full: 4200 } as const;
/** tốc độ chuột → 0..1; chậm thì rất khẽ, vung nhanh mới nghe rõ */
export const glideAmount = (speed: number): number => Math.min(1, Math.max(0, (speed - GLIDE_SPEED.from) / (GLIDE_SPEED.full - GLIDE_SPEED.from))) ** 0.8;

const TAU = Math.PI * 2, R = VOICE_RATE;
const DUR: Record<SymbiKind, Record<Voice, number>> = {
  venom: { tap: 0.17, grip: 0.42, release: 0.2, call: 1.25, content: 2.1, daze: 1.5, rest: 1.9, wake: 0.95, coil: 0.2, charge: 1.1 },
  cat: { tap: 0.12, grip: 0.4, release: 0.14, call: 0.86, content: 2.6, daze: 1.5, rest: 2.2, wake: 0.62, coil: 0.2, charge: 0.8 },
  dog: { tap: 0.14, grip: 0.55, release: 0.16, call: 0.82, content: 2.2, daze: 1.6, rest: 2.2, wake: 0.85, coil: 0.2, charge: 0.7 },
};
/** độ lớn (RMS của khoảng to nhất): giọng nổi rõ, tiếng nền rất khẽ */
const LOUD: Record<Voice, number> = { tap: 0.15, grip: 0.08, release: 0.1, call: 0.21, content: 0.085, daze: 0.11, rest: 0.045, wake: 0.12, coil: 0.055, charge: 0.055 };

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

/** Khoang miệng ở một thời điểm: bốn cộng hưởng [tần số, độ rộng, độ lớn] và độ dốc của họa âm (dB mỗi quãng tám) */
interface Mouth { f: readonly number[]; w: readonly number[]; a: readonly number[]; tilt: number }
/** Giọng có dây thanh: cộng từng họa âm, mỗi họa âm mang độ lớn mà khoang miệng cho qua. Không có họa âm nào vượt nửa tần số lấy mẫu nên
 *  giọng cao vẫn trong, không gắt như xung thô. rough: rung ở nửa cao độ (giọng khàn, gắt); air: hơi thở lọc qua cùng khoang miệng. */
function sing(sec: number, pitch: (u: number, t: number) => number, mouth: (u: number) => Mouth, o: { rough?: (u: number) => number; air?: (u: number) => number; seed: number; most?: number }): Float32Array {
  const n = Math.floor(sec * R), out = new Float32Array(n), BLOCK = 64, most = o.most ?? 40, now = new Float64Array(most + 1), to = new Float64Array(most + 1), was = new Float64Array(most + 1);
  let seed = o.seed, ph = 0, sub = 0, wob = 0, wobTo = 0; const rnd = () => { seed = (seed * 48_271) % 2_147_483_647; return (seed / 2_147_483_647) * 2 - 1; };
  const hiss = [reso(), reso(), reso()];
  for (let b = 0; b < n; b += BLOCK) {
    const u = b / n, t = b / R, m = mouth(u), f = pitch(u, t), rough = o.rough?.(u) ?? 0, air = o.air?.(u) ?? 0;
    if (b % (BLOCK * 6) === 0) wobTo = rnd() * 0.012;
    wob += (wobTo - wob) * 0.25;
    const f0 = f * (1 + wob), top = Math.min(most, Math.floor(9000 / f0)); let sum = 0;
    for (let h = 1; h <= most; h++) {
      let g = 0; if (h <= top) { const F = h * f0; for (let k = 0; k < m.f.length; k++) { const q = (F - m.f[k]!) / (m.w[k]! / 2); g += m.a[k]! / Math.sqrt(1 + q * q); } g = (g + 0.02) * h ** (m.tilt / 6.02); }
      to[h] = g; sum += g * g; if (b === 0) was[h] = g;
    }
    // độ lớn đều theo thời gian; to nhỏ là việc của đường bao bên ngoài
    const k0 = 1 / Math.sqrt(sum || 1); for (let h = 1; h <= most; h++) { to[h] = to[h]! * k0; if (b === 0) was[h] = to[h]!; }
    for (let i = 0; i < Math.min(BLOCK, n - b); i++) {
      const w = i / BLOCK; ph += (TAU * f0) / R; if (ph > TAU) ph -= TAU; sub += (Math.PI * f0) / R; if (sub > TAU) sub -= TAU;
      const c2 = 2 * Math.cos(ph); let s1 = Math.sin(ph), s0 = 0, x = 0;
      for (let h = 1; h <= top; h++) { x += s1 * (was[h]! + (to[h]! - was[h]!) * w); const s2 = c2 * s1 - s0; s0 = s1; s1 = s2; }
      const z = air > 0 ? rnd() * air : 0;
      out[b + i] = x * (1 + rough * Math.sin(sub)) + (air > 0 ? (hiss[0]!(z, m.f[0]!, 500) + hiss[1]!(z, m.f[1]!, 700) * 1.2 + hiss[2]!(z, m.f[2] ?? 3000, 1100)) * 1.6 : 0);
    }
    now.set(to); was.set(now);
  }
  return out;
}

/** Một tiếng, biên độ -1..1. Cùng (kind, voice, variant) luôn ra cùng một mẫu. */
export function renderVoice(kind: SymbiKind, voice: Voice, variant: number): Float32Array {
  const v = ((variant % 3) + 3) % 3, tune = [1, 0.93, 1.08][v]!, d = DUR[kind][voice] * (voice === "call" ? [1, 0.74, 0.92][v]! : 1), tail = voice === "call" || voice === "wake" || voice === "daze" ? 0.16 : 0.03;
  const n = Math.floor((d + tail) * R), out = new Float32Array(n);
  let seed = 7919 * (v + 1) + VOICES.indexOf(voice) * 104_729 + kind.length * 3571, ph = 0, ph2 = 0, drift = 0;
  const noise = () => { seed = (seed * 48_271) % 2_147_483_647; return (seed / 2_147_483_647) * 2 - 1; };
  const f1 = reso(), f2 = reso(), f3 = reso(), f4 = reso(), lp = lowpass(), lp2 = lowpass();
  const osc = (f: number) => Math.sin(TAU * (ph += f / R)), osc2 = (f: number) => Math.sin(TAU * (ph2 += f / R));
  /** xung dây thanh: mở từ từ, khép nhanh; rung nhẹ tự nhiên */
  const folds = (f: number, open = 0.62) => { drift += (noise() * 0.02 - drift) * 0.002; ph += (f * (1 + drift * 6)) / R; const p = ph % 1, a = open * 0.68; return (p < a ? 0.5 - 0.5 * Math.cos((Math.PI * p) / a) : p < open ? Math.cos((Math.PI / 2) * ((p - a) / (open - a))) : 0) - open * 0.55; };
  /** khoang miệng: ba cộng hưởng chính, kèm phần thô để tiếng không rỗng */
  const mouth = (x: number, a: number, b: number, c: number, bright: number) => f1(x, a, 130) * 1 + f2(x, b, 190) * bright + f3(x, c, 300) * bright * 0.5 + lp2(x, 700) * 0.18;
  const blip = (t: number, at: number, from: number, to: number, len: number) => { const u = (t - at) / len; return u < 0 || u > 1 ? 0 : Math.sin(TAU * len * (from * u + ((to - from) * u * u) / 2)) * Math.sin(Math.PI * u ** 0.6); };
  /** thêm họa âm cao: giọng cao mà thiếu chúng thì nghe như tiếng sáo */
  let edge = 0; const ring = (x: number, k: number) => { const y = x * (1 - k * 0.6) + (x - edge) * 7 * k; edge = x; return y; };

  /** giọng tính sẵn, đọc theo giây; ngoài khoảng thì im */
  const made = new Map<string, Float32Array>();
  const vox = (id: string, sec: number, pitch: Parameters<typeof sing>[1], m: Parameters<typeof sing>[2], o: { rough?: (u: number) => number; air?: (u: number) => number; most?: number } = {}) => { let a = made.get(id); if (!a) { a = sing(sec, pitch, m, { ...o, seed: 104_729 * (v + 1) + id.length * 7919 + kind.length }); made.set(id, a); } const at = a; return (t: number) => (t < 0 ? 0 : at[Math.floor(t * R)] ?? 0); };
  const M = (f: number[], a: number[], tilt = -4, w = [170, 260, 420, 700]): Mouth => ({ f, a, w, tilt });

  const VENOM: Record<Voice, (t: number, u: number) => number> = {
    // giọt nhớt quật trúng: "tóc" trầm, ướt
    tap: (t) => blip(t, 0, 430 * tune, 130, 0.085) * 0.9 + f4(noise(), 1500 * tune, 900) * knock(t, 0, 95) * 1.6 + blip(t, 0.05, 260 * tune, 620 * tune, 0.07) * 0.32,
    // kéo dãn: cao dần, rít khẽ như cao su ướt
    grip: (t, u) => (osc(lerp(95, 175, u) * tune) * 0.5 + f4(noise(), lerp(420, 1000, u), 300) * 1.4) * (0.72 + 0.28 * Math.sin(TAU * (15 + 9 * u) * t)) * env(t, d, 0.05, 0.16),
    release: (t) => blip(t, 0, 170, 560 * tune, 0.08) * 0.7 + f4(noise(), 1100, 900) * knock(t, 0.055, 70) + blip(t, 0.09, 420, 240, 0.09) * 0.35,
    // gầm: hai dây thanh lệch nhau, họng mở rồi khép, ngực rền bên dưới và hơi rít ướt phía trên
    call: (t, u) => {
      const f = (q: number) => path(q, 0, 58, 0.2, 104, 0.55, 88, 1, 46) * tune, m = (q: number) => M([path(q, 0, 290, 0.28, 760, 0.6, 640, 1, 320), path(q, 0, 820, 0.28, 1420, 1, 860), 2500, 3600], [1, 0.75, 0.4, 0.22], -2.5, [150, 240, 480, 800]);
      const low = vox("low", d, (q) => f(q), m, { rough: (q) => 0.35 + 0.3 * smooth(0.1, 0.4, q), air: (q) => 0.16 + 0.2 * smooth(0.15, 0.4, q), most: 44 }), high = vox("high", d, (q) => f(q) * 1.49, m, { rough: () => 0.5, most: 30 });
      const flutter = 0.68 + 0.32 * Math.sin(TAU * 24 * t + 2.2 * Math.sin(TAU * 2.7 * t)), swell = env(t, d, 0.11, 0.62);
      return (Math.tanh((low(t) + 0.45 * high(t) + 0.35 * low(t - 0.021)) * flutter * 1.5) + Math.sin(TAU * 47 * tune * t) * 0.35 * (1 - u)) * swell;
    },
    // khoái chí: rền ấm, trầm, có nhịp như thở
    content: (t) => { const breath = 0.6 + 0.4 * Math.sin(TAU * 0.95 * t - 1.2), p = (t * 23 * tune) % 1, x = ring(folds(92 * tune, 0.5), 0.8) * (0.35 + 0.65 * Math.exp(-p * 3)) + noise() * 0.35 * Math.exp(-p * 6); return (mouth(x, lerp(360, 520, breath), 980, 2100, 0.55) * 1.5 + osc2(92 * tune) * 0.05 + blip(t, 0.5, 300, 520, 0.12) * 0.12 + blip(t, 1.25, 340, 600, 0.12) * 0.1) * breath * env(t, d, 0.25, 0.5); },
    daze: (t, u) => f4(noise(), 420 + 520 * (0.5 + 0.5 * Math.sin(TAU * 2.9 * t)), 260) * 1.8 * (0.5 + 0.5 * Math.sin(TAU * 2.9 * t - 0.8)) * smooth(1, 0.55, u) * smooth(0, 0.08, t) + osc(lerp(230, 95, u) * (1 + 0.13 * Math.sin(TAU * 4.2 * t))) * 0.2 * env(t, d, 0.05, 0.7) + [0.1, 0.28, 0.5, 0.78, 1.08].reduce((a, q, k) => a + blip(t, q, 250 + k * 40, 480 + k * 50, 0.09), 0) * 0.3,
    rest: (t, u) => lp(noise(), lerp(420, 190, u)) * 2.4 * Math.sin(Math.PI * u) ** 1.6 + osc(lerp(66, 48, u)) * 0.1 * Math.sin(Math.PI * u),
    wake: (t) => [0, 0.09, 0.17, 0.25, 0.33].reduce((a, q, k) => a + blip(t, q, (180 + k * 55) * tune, (330 + k * 90) * tune, 0.1), 0) * 0.3 + vox("yawn", d, (q) => lerp(60, 86, q) * tune, (q) => M([lerp(330, 560, Math.sin(Math.PI * q)), 1050, 2300, 3400], [1, 0.6, 0.25, 0.12]), { rough: () => 0.45, air: () => 0.12, most: 50 })(t) * 0.8 * env(t, d, 0.35, 0.4),
    coil: (t, u) => f4(noise(), lerp(420, 1150, u) * tune, 340) * Math.sin(Math.PI * u) ** 1.4 + blip(t, 0.05, 260 * tune, 420 * tune, 0.09) * 0.14,
    charge: (t, u) => (osc(lerp(58, 150, u * u) * tune) * 0.6 + f4(noise(), lerp(240, 900, u), 240) * 1.1) * (0.6 + 0.4 * Math.sin(TAU * (6 * t + 9 * t * t))) * u * env(t, d, 0.05, 0.08),
  };

  /** phục xuống đất: nặng nhẹ theo cỡ con vật */
  const pat = (t: number, at: number, body: number, soft: number) => (lp(noise(), soft * 1.7) * 3.4 * knock(t, at, 58) + blip(t, at, body * 1.35, body * 0.7, 0.07) * 0.42);
  const CAT: Record<Voice, (t: number, u: number) => number> = {
    tap: (t) => pat(t, 0, 185 * tune, 1500),
    // cào len: ba nhịp ngắn
    grip: (t) => f4(noise(), 1750 * tune, 1300) * [0, 0.12, 0.25].reduce((a, q) => a + (t < q ? 0 : Math.sin(Math.PI * Math.min(1, (t - q) / 0.12)) ** 1.5), 0) * (0.7 + 0.3 * Math.sin(TAU * 52 * t)),
    release: (t) => pat(t, 0, 160 * tune, 1000),
    // "mi-a-o": môi khép (m), miệng dẹt (i), há rộng (a), chụm tròn (o); biến thể 1 gọn, biến thể 2 hỏi (cao lên ở cuối)
    call: (t, u) => vox("meo", d, (q, s) => (v === 2 ? path(q, 0, 640, 0.3, 860, 0.62, 820, 1, 980) : path(q, 0, 640, 0.2, 860, 0.42, 930, 0.7, 800, 1, 560)) * (v === 1 ? 1.07 : 1) * (1 + 0.011 * Math.sin(TAU * 5.6 * s) * smooth(0.35, 0.6, q)),
      (q) => M([path(q, 0, 420, 0.1, 520, 0.22, 760, 0.48, 1320, 0.78, 900, 1, 560), path(q, 0, 1300, 0.1, 2300, 0.22, 2950, 0.48, 2150, 0.78, 1400, 1, 1050), path(q, 0, 3000, 0.25, 4000, 1, 3300), 5400], [1, path(q, 0, 0.15, 0.2, 0.85, 0.5, 0.8, 1, 0.3), 0.32 * smooth(0.05, 0.3, q), 0.12], path(q, 0, -9, 0.2, -3.5, 0.6, -3.5, 1, -8), [260, 340, 520, 900]),
      { rough: (q) => 0.1 * smooth(0.25, 0.5, q) * smooth(1, 0.7, q), air: (q) => 0.05 + 0.05 * q })(t) * path(u, 0, 0.25, 0.1, 0.4, 0.24, 0.85, 0.48, 1, 0.75, 0.75, 1, 0.3) * env(t, d, 0.06, 0.2),
    // gừ gừ: 26 nhịp mỗi giây, hít vào sáng hơn thở ra
    content: (t) => { const cyc = (t % 1.3) / 1.3, inh = cyc < 0.46, amp = inh ? Math.sin(Math.PI * (cyc / 0.46)) ** 0.5 * 0.75 : Math.sin(Math.PI * ((cyc - 0.46) / 0.54)) ** 0.5, p = (ph2 += (inh ? 28 : 25) / R) % 1, burst = Math.exp(-p * 6.5) * Math.min(1, p * 22), x = (noise() * 0.8 + 0.6) * burst; return (f1(x, 275, 190) * 1.3 + f2(x, inh ? 760 : 560, 320) * 1.2 + f3(x, inh ? 1700 : 1300, 800) * 0.6 + lp(x, 180) * 0.35) * amp * env(t, d, 0.3, 0.5); },
    // quay tít, ngã "bịch", kêu khẽ một tiếng
    daze: (t) => f4(noise(), 700 + 500 * Math.sin(TAU * 2 * t) ** 2, 600) * 1.1 * Math.sin(Math.PI * Math.min(1, t / 0.95)) ** 1.3 * (0.6 + 0.4 * Math.sin(TAU * 4 * t)) + pat(t, 0.97, 120, 800) * 1.1 + (t > 1.12 ? vox("mew", 0.36, (q) => path(q, 0, 760, 0.4, 880, 1, 600), (q) => M([path(q, 0, 600, 0.5, 1150, 1, 650), path(q, 0, 2700, 0.5, 2100, 1, 1300), 3700, 5200], [1, 0.7, 0.25, 0.1], -5, [260, 340, 520, 900]), { air: () => 0.05 })(t - 1.12) * 0.9 * env(t - 1.12, 0.36, 0.05, 0.16) : 0),
    rest: (t, u) => { const p = (t * 24) % 1; return lp(noise(), 560) * 1.4 * Math.sin(Math.PI * u) ** 2 + lp2(noise() * Math.exp(-p * 6), 240) * 0.9 * Math.sin(Math.PI * u); },
    // "mrrp" lúc tỉnh giấc: rung lưỡi, vút lên
    wake: (t, u) => vox("mrrp", d, (q) => path(q, 0, 400, 0.55, 590, 1, 800) * tune, (q) => M([lerp(520, 1000, q), lerp(1700, 2500, q), 3600, 5200], [1, 0.6, 0.25, 0.1], -5, [240, 340, 520, 900]), { air: () => 0.06 })(t) * (1 - 0.6 * smooth(0.75, 0.45, u) * (0.5 + 0.5 * Math.sin(TAU * 25 * t))) * env(t, d, 0.05, 0.16),
    coil: (t, u) => f4(noise(), lerp(950, 1350, u) * tune, 800) * Math.sin(Math.PI * u) ** 1.5 + pat(t, 0.02, 170, 700) * 0.4,
    charge: (t) => f4(noise(), 1050, 700) * (Math.max(0, Math.sin(TAU * 4.4 * t)) ** 2) * env(t, d, 0.06, 0.12),
  };

  /** một tiếng sủa: môi bật (g), họng mở rất nhanh (â), khép lại (u); cao độ vồng lên, giữa tiếng hơi khàn, bật hơi ở đầu */
  const bark = (id: string, t: number, len: number, low: number, top: number) => {
    if (t < 0 || t > len) return 0;
    const u = t / len, x = vox(id, len, (q) => path(q, 0, low, 0.3, top, 0.6, top * 0.9, 1, low * 0.8), (q) => M([path(q, 0, 480, 0.28, 1180, 0.6, 1020, 1, 520), path(q, 0, 1050, 0.28, 1950, 0.6, 1650, 1, 1000), 3100, 4600], [1, 0.8, 0.4, 0.16], path(q, 0, -7, 0.25, -2.5, 0.6, -3, 1, -9), [280, 380, 620, 1000]), { rough: (q) => 0.5 * Math.sin(Math.PI * Math.min(1, q * 1.15)), air: (q) => 0.34 * Math.exp(-q * 5) + 0.1 })(t);
    return (Math.tanh(x * 1.7) + lp(noise(), 900) * 1.6 * knock(t, 0, 120)) * Math.min(1, t / 0.009) * path(u, 0, 0.7, 0.2, 1, 0.55, 0.8, 1, 0);
  };
  const DOG: Record<Voice, (t: number, u: number) => number> = {
    tap: (t) => pat(t, 0, 140 * tune, 1100),

    // gừ đùa khi giằng co
    grip: (t) => vox("grr", d, (q) => path(q, 0, 92, 0.4, 126, 1, 100) * tune, () => M([470, 1150, 2400, 3500], [1, 0.55, 0.22, 0.1], -3), { rough: () => 0.4, air: () => 0.08, most: 50 })(t) * (0.66 + 0.34 * Math.sin(TAU * 27 * t)) * env(t, d, 0.07, 0.2),
    release: (t) => pat(t, 0, 125 * tune, 850),
    // "gâu gâu": hai tiếng vui; biến thể 1 một tiếng trầm rồi một tiếng cao, biến thể 2 nhí nhảnh
    call: (t) => (v === 1 ? bark("a", t, 0.2, 330, 560) + bark("bb", t - 0.31, 0.18, 400, 690) * 0.9 : v === 2 ? bark("a", t, 0.15, 470, 800) + bark("bb", t - 0.28, 0.17, 480, 840) : bark("a", t, 0.19, 400, 690) + bark("bb", t - 0.38, 0.2, 385, 650) * 0.92),
    // thở hổn hển vui: hít – thở xen kẽ
    content: (t) => { const c = (t * 3.5) % 1, out2 = c < 0.5, q = Math.sin(Math.PI * (out2 ? c * 2 : (c - 0.5) * 2)) ** 1.6; return (f1(noise(), out2 ? 1500 : 2150, 900) * 1.3 + f2(noise(), out2 ? 620 : 900, 500) * 0.5 + folds(out2 ? 240 : 300) * 0.025) * q * (out2 ? 1 : 0.6) * env(t, d, 0.12, 0.35); },
    daze: (t) => f4(noise(), 520 + 420 * Math.sin(TAU * 2 * t) ** 2, 520) * 1.1 * Math.sin(Math.PI * Math.min(1, t / 0.95)) ** 1.3 * (0.6 + 0.4 * Math.sin(TAU * 4 * t)) + pat(t, 0.97, 95, 650) * 1.2 + (t > 1.14 ? vox("whine", 0.42, (q) => path(q, 0, 620, 0.35, 860, 1, 500), () => M([820, 1650, 2900, 4300], [1, 0.3, 0.12, 0.05], -8, [300, 400, 600, 900]), { air: () => 0.04 })(t - 1.14) * 0.9 * env(t - 1.14, 0.42, 0.06, 0.2) : 0),
    rest: (t, u) => (u < 0.42 ? f1(noise(), 760, 520) * 0.8 * Math.sin(Math.PI * (u / 0.42)) ** 2 : lp(noise(), lerp(520, 280, u)) * 1.9 * Math.max(0, Math.sin(Math.PI * ((u - 0.42) / 0.58))) ** 1.6),
    // ngáp: "aaau" vút lên rồi võng xuống
    wake: (t) => vox("yawn", d, (q) => path(q, 0, 400, 0.38, 780, 1, 430) * tune, (q) => M([path(q, 0, 480, 0.45, 1050, 1, 520), path(q, 0, 1100, 0.45, 1750, 1, 950), 2900, 4300], [1, 0.55, 0.2, 0.08], -6, [260, 360, 560, 900]), { air: () => 0.09 })(t) * env(t, d, 0.12, 0.34),
    coil: (t, u) => f4(noise(), lerp(700, 1000, u) * tune, 620) * Math.sin(Math.PI * u) ** 1.5 + pat(t, 0.02, 130, 560) * 0.45,
    charge: (t) => vox("plea", d, (q) => path(q, 0, 540, 0.6, 700, 1, 820) * tune, () => M([760, 1600, 2800, 4200], [1, 0.25, 0.1, 0.04], -9, [300, 400, 600, 900]), { air: () => 0.03 })(t) * env(t, d, 0.2, 0.25),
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
