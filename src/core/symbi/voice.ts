// Âm thanh của thú cưng. Giọng mèo và chó lấy từ mẫu thu thật CC0 (xem takes.ts, nguồn ở THIRD_PARTY_NOTICES.md); Umbra, tiếng gừ, tiếng chân, lông, hơi thở
// thì tổng hợp bằng công thức. Chưa có mẫu thì giọng cũng tự tổng hợp: dây thanh rung, khoang miệng mở khép dần, hơi thở.
// Tính theo từng lát nhỏ (`voiceSteps`) nên chuẩn bị tiếng không bao giờ làm khựng hình.
import { playTake, takeMouth, takeSec, type TakeBank } from "./takes";
import type { SymbiKind } from "./types";

export const VOICE_RATE = 32_000;
/** tap…leap: đáp lại chuột; huff: bực vì bị bấm dồn; perk: đáp vui khi đang quấn chủ; tired: thở dốc sau khi chạy mệt; còn lại: việc tự làm lúc rảnh */
export const VOICES = ["tap", "grip", "release", "call", "content", "daze", "rest", "wake", "coil", "charge", "leap", "huff", "perk", "groom", "stretch", "stalk", "pounce", "sniff", "nuzzle", "yawn", "tired"] as const;
export type Voice = (typeof VOICES)[number];
/** lời nhắn cho loa: kêu, kêu khẽ (đang mệt), tắt dần tiếng đang phát vì hành động gây ra nó đã dừng; mute: im hẳn kể cả tiếng gió (chủ đang gõ chữ) */
export type Cue = Voice | `${Voice}:soft` | `${Voice}:stop` | "mute" | "unmute";
/** Hình chạm vào chỗ bấm (tap) và chạm đất khi vồ (pounce) sau chừng này ms. Tiếng vồ đợi đúng mốc đó; tiếng vỗ thì đáp ngay cú bấm (TOUCH) và hình tới sát theo sau:
 *  tay vừa bấm xong mà tai phải chờ thì nghe là trễ, còn mắt không nhận ra hình tới sau tiếng dưới 45 ms (loa cũng tự trễ chừng 40 ms). */
export const CONTACT_MS: Record<"tap" | "pounce", Record<SymbiKind, number>> = { tap: { cat: 70, dog: 70, venom: 67 }, pounce: { cat: 420, dog: 365, venom: 67 } };
/** tiếng chỉ có ở chế độ "Đầy đủ" */
export const VOICE_FULL_ONLY: ReadonlySet<Cue> = new Set<Cue>(["coil", "charge", "rest", "perk", "groom", "stretch", "stalk", "sniff", "yawn", "tired"]);
/** khoảng cách tối thiểu giữa hai lần phát cùng một tiếng (ms) */
export const VOICE_GAP: Record<Voice, number> = {
  tap: 70, grip: 400, release: 250, call: 700, content: 2500, daze: 2500, rest: 6000, wake: 2500, coil: 170, charge: 900, leap: 500, huff: 7500, perk: 5000,
  groom: 15_000, stretch: 20_000, stalk: 15_000, pounce: 60_000, sniff: 15_000, nuzzle: 8000, yawn: 20_000, tired: 12_000,
};
/** số biến thể: tiếng hay nghe thì nhiều, tiếng hiếm thì ít cho nhẹ bộ nhớ */
export const VOICE_VARIANTS: Record<Voice, number> = {
  tap: 5, grip: 4, release: 4, call: 5, content: 4, daze: 2, rest: 1, wake: 2, coil: 4, charge: 2, leap: 2, huff: 4, perk: 4, groom: 2, stretch: 1, stalk: 1, pounce: 3, sniff: 2, nuzzle: 2, yawn: 1, tired: 1,
};

/** tiếng vuốt chuột: dải tần của tiếng gió theo tốc độ, độ gọn của dải, độ lớn. Phát liên tục bằng bộ lọc sống nên bám tay tức thì. */
export const GLIDE: Record<SymbiKind, { low: number; high: number; q: number; gain: number }> = {
  venom: { low: 260, high: 850, q: 1, gain: 0.42 }, cat: { low: 900, high: 2300, q: 0.9, gain: 0.36 }, dog: { low: 460, high: 1250, q: 0.8, gain: 0.36 },
};
/** px/giây: dưới `from` thì im, tới `full` là lớn nhất */
export const GLIDE_SPEED = { from: 420, full: 4200 } as const;
/** tốc độ chuột → 0..1; chậm thì rất khẽ, vung nhanh mới nghe rõ */
export const glideAmount = (speed: number): number => Math.min(1, Math.max(0, (speed - GLIDE_SPEED.from) / (GLIDE_SPEED.full - GLIDE_SPEED.from))) ** 1.25;

const TAU = Math.PI * 2, R = VOICE_RATE;
type Durs = Record<Voice, number>;
type Line = (u: number) => number;
const DUR: Record<SymbiKind, Durs> = {
  cat: { tap: 0.17, grip: 0.5, release: 0.2, call: 0.88, content: 2.6, daze: 1.72, rest: 2.2, wake: 1.15, coil: 0.24, charge: 1.1, leap: 0.64, huff: 0.42, perk: 0.34, groom: 2.3, stretch: 1.25, stalk: 0.72, pounce: 0.68, sniff: 1.2, nuzzle: 1.6, yawn: 1.38, tired: 1.7 },
  dog: { tap: 0.19, grip: 0.6, release: 0.22, call: 0.7, content: 2.4, daze: 1.8, rest: 2.3, wake: 1.15, coil: 0.24, charge: 1.1, leap: 0.7, huff: 0.4, perk: 0.36, groom: 2.05, stretch: 1.3, stalk: 0.7, pounce: 0.74, sniff: 1.4, nuzzle: 1.05, yawn: 1.35, tired: 1.6 },
  venom: { tap: 0.23, grip: 0.55, release: 0.26, call: 1.25, content: 2.4, daze: 2.25, rest: 2.2, wake: 1.15, coil: 0.26, charge: 1.15, leap: 0.6, huff: 0.56, perk: 0.62, groom: 2.2, stretch: 1.3, stalk: 0.74, pounce: 0.5, sniff: 0.95, nuzzle: 1.3, yawn: 1.45, tired: 1.9 },
};
/** độ lớn mà tai nghe được ở khoảng to nhất: giọng nổi rõ, tiếng nền rất khẽ, việc làm lúc rảnh chỉ thoảng qua */
const LOUD: Durs = { tap: 0.06, grip: 0.05, release: 0.05, call: 0.17, content: 0.055, daze: 0.09, rest: 0.018, wake: 0.055, coil: 0.028, charge: 0.032, leap: 0.06, huff: 0.09, perk: 0.08, groom: 0.02, stretch: 0.022, stalk: 0.024, pounce: 0.044, sniff: 0.02, nuzzle: 0.036, yawn: 0.027, tired: 0.026 };
/** tiếng có giọng: thêm chút vang phòng nhỏ cho đỡ khô */
const ROOM: ReadonlySet<Voice> = new Set<Voice>(["call", "daze", "wake", "huff", "perk", "stretch", "stalk", "nuzzle", "yawn"]);

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => { const u = Math.min(1, Math.max(0, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
const bend = (a: number, b: number) => (a * b <= 0 ? 0 : (2 * a * b) / (a + b));
/** đường cong đi qua các mốc [mốc, giá trị, mốc, giá trị, …]: trơn cả độ dốc nên cao độ trượt liền, không khựng ở từng mốc; không vọt quá mốc */
const path = (u: number, ...p: number[]): number => {
  const n = p.length; if (u <= p[0]!) return p[1]!; if (u >= p[n - 2]!) return p[n - 1]!;
  let i = 2; while (u > p[i]!) i += 2;
  const h = p[i]! - p[i - 2]!, y = p[i - 1]!, d = (p[i + 1]! - y) / h, q = (u - p[i - 2]!) / h;
  const a = i > 2 ? bend((y - p[i - 3]!) / (p[i - 2]! - p[i - 4]!), d) : d, b = i < n - 2 ? bend(d, (p[i + 3]! - p[i + 1]!) / (p[i + 2]! - p[i]!)) : d;
  return y + h * q * (a + q * (3 * d - 2 * a - b + q * (a + b - 2 * d)));
};
/** đường đổi chậm: chỉ tính lại mỗi mili giây rồi nối thẳng, rẻ hơn hẳn mà tai không phân biệt được */
const slow = (f: Line): Line => { let was = NaN, a = 0, b = 0; return (t) => { const q = t * 1000, i = Math.floor(q); if (i !== was) { a = i === was + 1 ? b : f(i / 1000); b = f((i + 1) / 1000); was = i; } return a + (b - a) * (q - i); }; };
const env = (t: number, d: number, a: number, r: number) => smooth(0, a, t) * smooth(0, r, d - t);
/** một nhịp phồng rồi xẹp, bắt đầu ở `at`, dài `len`; lean < 1 thì vọt sớm */
const puff = (t: number, at: number, len: number, lean = 1) => { const u = (t - at) / len; return u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u ** lean) ** 2; };
/** gõ: vọt lên trong `a` giây rồi tắt dần */
const knock = (t: number, at: number, k: number, a = 0.002) => (t < at ? 0 : Math.min(1, (t - at) / a) * Math.exp(-(t - at) * k));

/** cộng hưởng dải hẹp (bộ lọc biến trạng thái), đỉnh luôn bằng 1; hệ số chỉ tính lại khi tần số đổi */
function reso() {
  let lo = 0, ba = 0, was = -1, wasW = -1, g = 0, k = 0, a = 0;
  return (x: number, f: number, width: number) => {
    if (f !== was || width !== wasW) { was = f; wasW = width; g = Math.tan((Math.PI * Math.min(f, R * 0.45)) / R); k = width / f; a = 1 / (1 + g * (g + k)); }
    const v3 = x - lo, v1 = a * ba + g * a * v3, v2 = lo + g * v1; ba = 2 * v1 - ba; lo = 2 * v2 - lo; return v1 * k;
  };
}
function lowpass() { let a = 0, b = 0, was = -1, k = 0; return (x: number, f: number) => { if (f !== was) { was = f; k = 1 - Math.exp((-TAU * f) / R); } a += k * (x - a); b += k * (a - b); return b; }; }
/** dội nhòe: giữ nguyên âm sắc, rải năng lượng ra theo thời gian */
function smear(len: number, g: number) { const b = new Float32Array(len); let i = 0; return (x: number) => { const y = b[i]! - g * x; b[i] = x + g * y; i = i + 1 === len ? 0 : i + 1; return y; }; }
type Rnd = () => number;
/** nhiễu trắng -1..1, lặp lại được, chỉ dùng phép số nguyên cho nhanh */
const random = (seed: number): Rnd => { let s = Math.imul(seed + 1, 0x9e3779b1) | 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s * 4.656612873e-10; }; };

/** Khoang miệng ở một thời điểm: các cộng hưởng [tần số, độ rộng, độ lớn] và độ dốc của họa âm (dB mỗi quãng tám) */
interface Mouth { f: readonly number[]; w: readonly number[]; a: readonly number[]; tilt: number }
const M = (f: number[], a: number[], tilt = -4, w = [260, 340, 520, 900]): Mouth => ({ f, a, w, tilt });
const BLOCK = 64;

/** Giọng cao, trong (mèo, chó con): cộng từng họa âm, mỗi họa âm mang độ lớn mà khoang miệng cho qua. Không họa âm nào vượt nửa tần số lấy
 *  mẫu nên không gắt như xung thô. rough: rung ở nửa cao độ (khàn); air: hơi thở qua cùng khoang miệng; wild: cao độ loạn từng chút (tiếng sủa);
 *  sway: cao độ và hơi trôi chậm không đều như con vật thật (giọng mà đứng yên tuyệt đối thì nghe ra còi điện).
 *  Tính tới đâu dùng tới đó, nên nằm gọn trong từng lát. */
function sing(rnd: Rnd, sec: number, pitch: (u: number, t: number) => number, mouth: (u: number) => Mouth, o: { rough?: Line; air?: Line; wild?: Line; sway?: number } = {}): (t: number) => number {
  const n = Math.ceil(sec * R), out = new Float32Array(n + BLOCK), most = 32, to = new Float64Array(most + 1), was = new Float64Array(most + 1);
  const sway = o.sway ?? 0.005; let ph = 0, sub = 0, drift = 0, driftTo = 0, puffy = 0, puffyTo = 0, wob = 0, wobTo = 0, shim = 0, shimTo = 0, shimWas = 1, done = 0, f0Was = 0;
  const h1 = reso(), h2 = reso(), h3 = reso();
  const block = () => {
    const b = done, u = b / n, m = mouth(u), rough = o.rough?.(u) ?? 0, air = o.air?.(u) ?? 0, wild = o.wild?.(u) ?? 0;
    // rung tự nhiên của dây thanh: cao độ lệch dưới 1%, độ lớn lệch vài phần trăm
    if (b % (BLOCK * 5) === 0) { wobTo = rnd() * 0.009; shimTo = rnd() * 0.07; }
    if (b % (BLOCK * 44) === 0) { driftTo = rnd(); puffyTo = rnd(); }
    drift += (driftTo - drift) * 0.05; puffy += (puffyTo - puffy) * 0.06; wob += (wobTo - wob) * 0.25; shim += (shimTo - shim) * 0.25;
    const f0 = pitch(u, b / R) * (1 + wob + sway * drift + wild * rnd()), top = Math.min(most, Math.floor(10_500 / f0)); let sum = 0;
    for (let h = 1; h <= most; h++) {
      let g = 0; if (h <= top) { const F = h * f0; for (let k = 0; k < m.f.length; k++) { const q = (F - m.f[k]!) / (m.w[k]! / 2); g += m.a[k]! / Math.sqrt(1 + q * q); } g = (g + 0.015) * h ** (m.tilt / 6.02); }
      to[h] = g; sum += g * g;
    }
    // độ lớn đều theo thời gian; to nhỏ là việc của đường bao bên ngoài
    const k0 = 1 / Math.sqrt(sum || 1), s2 = (1 + shim + wild * 4 * rnd()) * (1 + Math.min(0.32, sway * 14) * puffy); let last = 1;
    for (let h = 1; h <= most; h++) { to[h] = to[h]! * k0; if (b === 0) was[h] = to[h]!; if (to[h]! > 0.0015 || was[h]! > 0.0015) last = h; }
    if (b === 0) f0Was = f0;
    for (let i = 0; i < BLOCK; i++) {
      const w = i / BLOCK, f = f0Was + (f0 - f0Was) * w; ph += (TAU * f) / R; if (ph > TAU) ph -= TAU; sub += (Math.PI * f) / R; if (sub > TAU) sub -= TAU;
      const c2 = 2 * Math.cos(ph); let s1 = Math.sin(ph), s0 = 0, x = 0;
      for (let h = 1; h <= last; h++) { const a = was[h]!; x += s1 * (a + (to[h]! - a) * w); const s = c2 * s1 - s0; s0 = s1; s1 = s; }
      x *= (1 + rough * Math.sin(sub)) * (shimWas + (s2 - shimWas) * w);
      // hơi thở phập phồng theo dây thanh nên hòa vào giọng chứ không thành tiếng xì riêng
      if (air > 0) { const z = rnd() * air * (0.65 - 0.35 * c2 * 0.5); x += (h1(z, m.f[0]!, 500) + h2(z, m.f[1]!, 800) * 1.2 + h3(z, m.f[2]!, 1300)) * 1.6; }
      out[b + i] = x;
    }
    f0Was = f0; shimWas = s2; was.set(to); done += BLOCK;
  };
  return (t) => { const i = Math.round(t * R); if (i < 0 || i >= n) return 0; while (done <= i) block(); return out[i]!; };
}

/** Giọng trầm (gầm, gừ, rên): từng nhịp dây thanh mở rồi sập, mỗi nhịp lệch nhau một chút như thật, qua bốn cộng hưởng của họng.
 *  jit, shim: độ lệch từng nhịp; alt: nhịp chẵn yếu hơn nhịp lẻ (nghe trầm xuống một quãng tám); air: hơi thở. */
function throat(rnd: Rnd, sec: number, pitch: (u: number, t: number) => number, mouth: (u: number) => Mouth, o: { jit?: number; shim?: number; alt?: Line; air?: Line; open?: number } = {}): (t: number) => number {
  const r = [reso(), reso(), reso(), reso()], open = o.open ?? 0.62, a = open * 0.66, jit = o.jit ?? 0.03, shim = o.shim ?? 0.15;
  let p = 0, mul = 1, amp = 1, odd = false, m = mouth(0), f = 100, alt = 0, air = 0, n = 0, z1 = 0;
  return (t) => {
    if (t < 0 || t > sec) return 0;
    if (n++ % BLOCK === 0) { const u = t / sec; m = mouth(u); f = pitch(u, t); alt = o.alt?.(u) ?? 0; air = o.air?.(u) ?? 0; }
    p += (f * mul) / R; if (p >= 1) { p -= 1; odd = !odd; mul = 1 + jit * rnd(); amp = (1 - shim * (0.5 + 0.5 * rnd())) * (odd ? 1 : 1 - alt); }
    let x = p < a ? ((open - a) / a) * Math.sin((Math.PI * p) / a) : p < open ? -Math.sin((Math.PI / 2) * ((p - a) / (open - a))) : 0;
    x = x * amp + rnd() * air * (p < open ? 1 : 0.35); z1 += 0.55 * (x - z1);
    let y = z1 * 0.12; for (let k = 0; k < m.f.length; k++) y += r[k]!(z1, m.f[k]!, m.w[k]!) * m.a[k]!;
    return y * 2.4;
  };
}

/** Đồ nghề của một tiếng */
interface Kit { v: number; d: number; tune: number; rnd: Rnd; /** mẫu thu theo tên, null khi chưa nạp */ take: (name: string, speed?: number) => Line | null }
type Say = (t: number, u: number) => number;
type Book = Record<Voice, (k: Kit) => Say>;

/** Bàn chân chạm xuống: đệm thịt "bịch" (thân trầm tắt nhanh) cùng tiếng lông và da áp xuống; claws: móng khẽ lách cách */
function pat(k: Kit, body: number, soft: number, claws = 0) {
  const lp = lowpass(), tick = reso(), f = body * k.tune;
  return (t: number, at: number, w = 1) => { const q = t - at; if (q < 0 || q > 0.3) return 0; return w * (lp(k.rnd(), soft) * 3.6 * knock(q, 0, 85, 0.0025) + Math.sin(TAU * (f * q + f * 0.012 * (1 - Math.exp(-q * 60)))) * knock(q, 0, 46, 0.003) * 0.5 + (claws ? tick(k.rnd(), 3100 * k.tune, 1500) * claws * (knock(q, 0.004, 420, 0.0006) + 0.6 * knock(q, 0.019, 480, 0.0006)) : 0)); };
}
/** hơi thở qua mũi hay miệng: nhiễu lọc quanh hai cộng hưởng */
function breath(k: Kit) { const a = reso(), b = reso(), lp = lowpass(), top = lowpass(); return (f1: number, f2: number, bright: number) => { const x = k.rnd(); return top(a(x, f1, f1 * 0.8) * 1.2 + b(x, f2, f2 * 0.6) * bright + lp(x, 260) * 0.25, f2 * 1.6); }; }
/** tiếng vỗ: chạm gần như ngay từ mẫu đầu, chừa đúng quãng vào tiếng cho khỏi "tạch"; lông quẹt theo sau chứ không vung trước */
const TOUCH = 0.002;
/** lông, vải cọ nhau: nhiễu mềm, không có phần xì chói phía trên */
function rub(k: Kit) { const a = reso(), top = lowpass(); return (f: number, width: number) => top(a(k.rnd(), f, width), f * 2) * 1.2; }
/** Bọt nhớt: mỗi bọt vỡ là một tiếng ngân rất ngắn, cao độ hơi vút lên, bọt càng nhỏ tắt càng nhanh (đúng như bọt trong nước) */
function bubbles(k: Kit, list: readonly (readonly [at: number, f: number, amp: number])[]) {
  // trộn sẵn vào một dải: mỗi bọt chỉ dài vài chục mili giây nên rất rẻ
  let end = 0; for (const [at, f] of list) end = Math.max(end, at + 7 / (0.13 * f + 0.0072 * f ** 1.5));
  const mix = new Float32Array(Math.ceil(end * R) + 1);
  for (const [at, f, amp] of list) { const d = 0.13 * f + 0.0072 * f ** 1.5, from = Math.ceil(Math.max(0, at) * R), to = Math.min(mix.length, Math.floor((at + 7 / d) * R)); for (let i = from; i < to; i++) { const q = i / R - at; mix[i] = mix[i]! + amp * Math.sin(TAU * f * k.tune * q * (1 + 0.16 * d * q)) * Math.exp(-d * q) * Math.min(1, q * 900); } }
  return (t: number) => mix[Math.round(t * R)] ?? 0;
}
const scatter = (k: Kit, n: number, from: number, to: number, lo: number, hi: number, amp: number) => Array.from({ length: n }, (_, i) => [lerp(from, to, (i + 0.5 + 0.45 * k.rnd()) / n), lo * (hi / lo) ** (0.5 + 0.5 * k.rnd()), amp * (0.65 + 0.35 * k.rnd())] as const);
/** gió quanh thân lúc quay tít hai vòng rồi chậm lại: mỗi vòng một lượt vù */
function twirl(k: Kit, sec: number, f: number) { const a = reso(), lp = lowpass(), top = lowpass(); return (t: number) => { const u = Math.min(1, t / sec), sp = u < 1 ? 4 * u * (1 - u) : 0, turn = 0.5 + 0.5 * Math.cos(TAU * 2 * smooth(0, 1, u) - 0.6), x = k.rnd(); return top(a(x, f * (0.75 + 0.5 * sp + 0.35 * turn), f * 0.9) + lp(x, f * 0.6) * 0.5, f * 3) * sp ** 1.3 * (0.35 + 0.65 * turn); }; }

/** kiểu gừ: [nhịp hít, nhịp thở ra (lần/giây), một hơi dài mấy giây, bắt đầu ở đâu trong hơi thở] */
const PURR = [[27.4, 25.4, 1.3, 0.5], [28.6, 26.4, 1.12, 0], [26.6, 25, 1.45, 0.42], [28, 25.8, 1.2, 0.08]] as const;
/** Gừ gừ của mèo, tổng hợp: 25–29 nhịp mỗi giây. Mỗi nhịp thanh môn hé rồi sập (một mạnh, một nhẹ), đẩy một luồng hơi rối và làm ngực rung theo;
 *  mỗi nhịp lệch nhau chút về độ dài, độ mạnh và âm sắc nên không ra tiếng máy. Hít vào nhanh, sáng, nhẹ; thở ra chậm, trầm, đầy; giữa hai hơi hụt một thoáng. */
function purr(k: Kit): Line {
  const [inn, outn, len, from] = PURR[k.v % PURR.length]!, a = reso(), b = reso(), c = reso(), e = reso(), air = lowpass(), top = lowpass();
  let p = 0.9, mul = 1, amp = 1, second = 0.4, hue = 1, hueTo = 1, sm = 0, turn = 0.46, cyc = from, long = 1, side = from < turn ? 1 : 0, bright = side, rate: number = side ? inn : outn;
  return () => {
    cyc += 1 / (len * long * R); if (cyc >= 1) { cyc -= 1; long = 1 + 0.07 * k.rnd(); turn = 0.46 + 0.03 * k.rnd(); }
    const inh = cyc < turn, q = inh ? cyc / turn : (cyc - turn) / (1 - turn), swell = (0.16 + 0.84 * Math.sin(Math.PI * q) ** 0.6) * (inh ? 0.74 : 1);
    bright += ((inh ? 1 : 0) - bright) * 0.0012; rate = lerp(outn, inn, bright) * (1 + 0.025 * Math.sin(Math.PI * q));
    p += (rate * mul) / R; if (p >= 1) { p -= 1; mul = 1 + 0.05 * k.rnd(); amp = 0.84 + 0.16 * k.rnd(); second = 0.42 + 0.16 * k.rnd(); hueTo = 1 + 0.1 * k.rnd(); }
    hue += (hueTo - hue) * 0.004;
    const s = p - 0.44, beat = (Math.min(1, p * 9) * Math.exp(-p * 5.6) * 1.8 + (s > 0 ? Math.min(1, s * 9) * Math.exp(-s * 6.5) * 1.6 * second : 0)) * amp, z = k.rnd();
    // ngực rung là phần ấm; luồng hơi rối trong mỗi nhịp là phần còn nghe được ở loa nhỏ
    sm += 0.24 * (z - sm); const x = (0.05 + beat) * (sm * 1.35 + z * 0.12) + beat * (0.2 * Math.sin(TAU * 7 * p) + 0.13 * Math.sin(TAU * 11 * p + 1) + 0.06 * Math.sin(TAU * 18 * p + 2));
    const y = a(x, lerp(190, 235, bright) * hue, 140) * 1.5 + b(x, lerp(400, 490, bright) * hue, 240) * 1.55 + c(x, lerp(800, 1060, bright) * hue, 460) * 1.05 + e(x, lerp(1900, 2600, bright), 1500) * lerp(0.26, 0.44, bright);
    return (top(Math.tanh(y * 2), 4200) + air(z, lerp(800, 1500, bright)) * 0.05) * swell * 0.6;
  };
}
/** lưỡi rung "rrr" của mèo khi chào: giọng ngân bị ngắt đều khoảng 24 lần mỗi giây */
const trill = (t: number, rate: number, deep: number) => 1 - deep * (0.5 - 0.5 * Math.cos(TAU * rate * t)) ** 1.5;

/** mèo bật lên rồi đáp ở giây `land` */
function spring(k: Kit, land: number, chirp: boolean): Say { const a = rub(k), p = [pat(k, 200, 1200), pat(k, 215, 1100), pat(k, 170, 900)], kick = pat(k, 190, 800), m = sing(k.rnd, 0.13, (q) => lerp(620, 760, q) * k.tune, () => miu(700, 1900, 3500, -7), { air: () => 0.1 }); return (t) => kick(t, 0, 0.35) + a(700 + 1200 * Math.sin(Math.PI * Math.min(1, t / land)), 1000) * puff(t, 0, land, 0.8) * 0.8 + p[0]!(t, land) + p[1]!(t, land + 0.028, 0.7) + p[2]!(t, land + 0.1, 0.6) + (chirp ? m(t - land - 0.06) * 0.3 * env(t - land - 0.06, 0.13, 0.03, 0.06) : 0); }
const miu = (a: number, i: number, b: number, tilt: number) => M([a, i, b, 5400], [1, 0.8, 0.3, 0.1], tilt);
const CAT: Book = {
  tap: (k) => { const w = rub(k), p = pat(k, 215, 1250), q = pat(k, 260, 1500); return (t) => w(2300 - 9000 * t, 1100) * 0.45 * puff(t, 0.008, 0.085, 0.6) + p(t, TOUCH) + q(t, TOUCH + 0.018 + 0.005 * k.v, 0.2 + 0.07 * k.v); },
  // móng cào thảm: bốn nhịp, sợi vải bật lách tách
  grip: (k) => { const a = rub(k), lp = lowpass(); let grain = 0, g = 0; return (t, u) => { if (k.rnd() > 0.988) grain = 0.6 + 0.4 * k.rnd(); grain *= 0.994; g += 0.08 * (grain - g); const s = [0, 0.12, 0.24, 0.36].reduce((x, q) => x + puff(t, q, 0.13, 0.7), 0); return (a(lerp(1400, 2100, (t * 8.3) % 1) * k.tune, 1500) * (0.25 + 1.6 * g) + lp(k.rnd(), 420) * 0.5) * s * (1 - 0.35 * u); }; },
  release: (k) => { const p = pat(k, 185, 950), q = pat(k, 170, 850); return (t) => p(t, 0) + q(t, 0.055, 0.7); },
  // "mi-a-o": môi khép (m), miệng dẹt (i), há rộng (a), chụm tròn (o). Bốn kiểu: chuẩn, gọn, hỏi (cao lên ở cuối), rung lưỡi rồi mới meo
  call: (k) => {
    const real = k.take(`call-${k.v + 1}`); if (real) return real;
    const { v, d } = k, r = v === 3 ? 0.2 : 0, main = (q: number) => Math.max(0, (q - r) / (1 - r));
    const x = sing(k.rnd, d, (q0, s) => { const q = main(q0); return (q0 < r ? lerp(470, 640, q0 / r) : v === 2 ? path(q, 0, 640, 0.24, 800, 0.6, 770, 1, 930) : path(q, 0, 630, 0.17, 815, 0.32, 835, 0.72, 725, 1, 560)) * (v === 1 ? 1.08 : 1) * (1 + 0.006 * Math.sin(TAU * 5.4 * s) * smooth(0.35, 0.6, q)); },
      (q0) => { const q = main(q0); return M([path(q, 0, 340, 0.08, 480, 0.2, 780, 0.45, 1280, 0.76, 900, 1, 540), path(q, 0, 1150, 0.09, 2250, 0.22, 2620, 0.45, 2050, 0.76, 1380, 1, 1000), path(q, 0, 2700, 0.25, 3900, 1, 3200), 5600],
        [path(q, 0, 1, 0.18, 0.7, 0.45, 1, 1, 1), path(q, 0, 0.05, 0.07, 0.4, 0.17, 2.1, 0.3, 1.7, 0.52, 0.85, 1, 0.28), 0.6 * smooth(0.06, 0.26, q) * smooth(1.2, 0.5, q), 0.13 * smooth(0.1, 0.3, q)], path(q, 0, -12, 0.2, -2.2, 0.6, -3.6, 1, -8.5)); },
      { rough: (q) => 0.07 * smooth(0.25, 0.5, q) * smooth(1, 0.7, q), air: (q) => 0.035 + 0.07 * q * q, sway: 0.008 });
    const e = slow((t) => { const u = t / d; return (u < r ? 0.42 * trill(t, 25, 0.75 * smooth(r, r * 0.6, u)) * smooth(0, 0.05, t) : path(main(u), 0, r ? 0.42 : 0.2, 0.08, 0.5, 0.19, 0.95, 0.4, 1, 0.72, 0.72, 1, 0.22)) * env(t, d, 0.05, 0.22); });
    return (t) => x(t) * e(t);
  },
  content: (k) => { const p = purr(k); return (t) => p(t) * env(t, k.d, 0.28, 0.5); },
  // quay tít hai vòng, ngã "bịch", rồi một tiếng meo lảo đảo
  daze: (k) => {
    const w = twirl(k, 0.98, 900), a = pat(k, 135, 800), b = pat(k, 165, 900), m = k.take("mew-3", 0.9) ?? sing(k.rnd, 0.46, (q, s) => path(q, 0, 700, 0.3, 800, 1, 520) * k.tune * (1 + 0.035 * Math.sin(TAU * 6.5 * s)), (q) => miu(path(q, 0, 480, 0.4, 1050, 1, 520), path(q, 0, 2100, 0.4, 1900, 1, 1100), 3600, -6), { air: () => 0.07 });
    return (t) => w(t) * 0.75 + a(t, 0.97, 1.7) + b(t, 1.05, 0.75) + m(t - 1.22) * 0.36 * env(t - 1.22, 0.46, 0.06, 0.22);
  },
  // cuộn mình: một hơi dài qua mũi, gừ rất khẽ lẫn bên dưới
  rest: (k) => { const b = breath(k), p = purr(k); return (t, u) => b(520, lerp(1250, 800, u), 0.5) * (0.55 * puff(t, 0, 0.8) + puff(t, 0.85, 1.35, 0.7)) + p(t) * 0.35 * env(t, k.d, 0.6, 0.8); },
  // tỉnh giấc: "mrr" ngậm miệng, rồi ngáp há miệng nhiều hơi, ít tiếng
  wake: (k) => {
    const m = sing(k.rnd, 0.3, (q) => path(q, 0, 430, 0.6, 520, 1, 610) * k.tune, (q) => M([lerp(420, 620, q), 1500, 3000, 5000], [1, 0.9, 0.35, 0.12], -3), { air: () => 0.12 }), y = sing(k.rnd, 0.72, (q) => path(q, 0, 620, 0.35, 760, 1, 430) * k.tune, (q) => miu(path(q, 0, 620, 0.45, 1180, 1, 600), path(q, 0, 2300, 0.45, 1950, 1, 1200), 3700, -6), { air: () => 0.3 });
    return (t) => m(t) * trill(t, 24, 0.7) * env(t, 0.3, 0.04, 0.09) * 0.7 + y(t - 0.38) * 0.75 * env(t - 0.38, 0.72, 0.16, 0.36);
  },
  coil: (k) => { const a = rub(k), p = pat(k, 190, 700); return (t, u) => a(lerp(850, 1400, u) * k.tune, 1000) * puff(t, 0, k.d, 0.8) + p(t, 0.03, 0.3); },
  // thu mình lắc mông: lông xột xoạt theo nhịp lắc, gấp dần
  charge: (k) => { const a = rub(k), lp = lowpass(); let ph = 0; return (t, u) => { ph += lerp(4.4, 6.4, u) / R; return (a(1050 + 300 * Math.sin(TAU * ph * 0.5), 900) + lp(k.rnd(), 300) * 0.5) * Math.sin(Math.PI * ph) ** 4 * lerp(0.5, 1, u) * env(t, k.d, 0.05, 0.15); }; },
  // bực: khè ngắn, hoặc "mrào" trầm, cụt
  huff: (k) => {
    const real = k.v < 3 ? k.take(`hiss-${k.v + 1}`) : null; if (real) return real;
    if (k.v % 2 === 0) { const a = reso(), b = reso(), c = reso(), lp = lowpass(); return (t) => { const x = k.rnd(); return (a(x, lerp(2300, 1900, t / 0.4), 1500) + b(x, 3900, 1900) * 0.8 + c(x, 6300, 2600) * 0.4 + lp(x, 500) * 0.35) * smooth(0, 0.018, t) * Math.exp(-t * 6.5) * smooth(0, 0.12, k.d - t); }; }
    const m = sing(k.rnd, 0.36, (q) => path(q, 0, 480, 0.22, 590, 1, 370), (q) => miu(path(q, 0, 420, 0.35, 1000, 1, 520), path(q, 0, 1500, 0.35, 1750, 1, 1050), 3300, -4.5), { rough: (q) => 0.35 * smooth(0.1, 0.4, q), air: () => 0.08, wild: () => 0.006 }); const e = slow((t) => path(t / 0.36, 0, 0.3, 0.25, 1, 0.6, 0.8, 1, 0.2) * env(t, 0.36, 0.03, 0.14)); return (t) => m(t) * e(t);
  },
  // "brrp!" vút lên: đáp lời
  perk: (k) => { const real = k.take(`mew-${k.v + 1}`); if (real) return real; const s = 0.25, m = sing(k.rnd, s, (q) => path(q, 0, 480, 0.55, 640, 1, 920) * k.tune, (q) => miu(lerp(520, 1050, q), lerp(1500, 2400, q), 3700, -5), { air: () => 0.05 }); return (t) => m(t) * trill(t, 27, 0.75 * smooth(0.2, 0.12, t)) * env(t, s, 0.03, 0.08); },
  // liếm chân ba lượt đúng nhịp đầu gật (0,483 giây): lưỡi ráp miết theo lông, lượt cuối chép khẽ; rồi vuốt chân qua mặt hai lượt
  groom: (k) => { const a = rub(k), b = reso(), c = rub(k), g = [1, 0.8 + 0.15 * k.rnd(), 0.9 + 0.1 * k.rnd()], w = bubbles(k, [[0.37, 950, 0.2], [1.33, 900 + 200 * k.rnd(), 0.4], [1.342, 1500, 0.22]]); return (t) => { let s = 0, q = 0; for (let i = 0; i < 3; i++) { const from = 0.04 + 0.483 * i, e = puff(t, from, 0.31, 0.75) * g[i]!; if (e > s) { s = e; q = (t - from) / 0.31; } } const rasp = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * 78 * t + 2 * Math.sin(TAU * 9 * t))) ** 2; return (a(lerp(1500, 2500, q) * k.tune, 1500) * rasp + b(k.rnd(), 800, 600) * 0.3) * s + w(t) * 0.6 + c(780, 700) * 0.7 * (puff(t, 1.36, 0.32) + puff(t, 1.83, 0.38)); }; },
  // vươn vai: há miệng, hơi thở run run lẫn chút giọng
  stretch: (k) => { const b = breath(k), m = sing(k.rnd, 0.85, (q) => path(q, 0, 520, 0.3, 610, 0.55, 640, 1, 430), (q) => miu(path(q, 0, 480, 0.45, 980, 1, 500), path(q, 0, 1700, 0.45, 2050, 1, 1200), 3500, -5), { air: () => 0.42, sway: 0.02 }); return (t) => m(t - 0.3) * 0.45 * (0.78 + 0.22 * Math.sin(TAU * 13 * t + 1.5 * Math.sin(TAU * 2.7 * t))) * env(t - 0.3, 0.85, 0.25, 0.4) + b(700, 1700, 0.7) * 0.9 * puff(t, 0.35, 0.88); },
  // thấy con mồi: răng lập cập "ek-ek-ek"
  stalk: (k) => {
    const at = [0, 0.13, 0.25, 0.365, 0.475, 0.59], m = sing(k.rnd, 0.72, (_q, s) => (780 + 90 * Math.sin(TAU * 7.6 * s) - 90 * s) * k.tune, () => miu(900, 2300, 3800, -4), { air: () => 0.2, rough: () => 0.2 }), tick = reso();
    return (t) => { let e = 0, c = 0; for (const q of at) { e += puff(t, q, 0.055, 0.55); c += knock(t, q, 300, 0.0008); } return m(t) * e * (0.75 + 0.25 * Math.sin(5 * t)) + tick(k.rnd(), 2700, 1600) * c * 0.8; };
  },
  // vồ, hoặc thả tay sau khi thu mình: lao vút, bốn chân chạm đất
  leap: (k) => spring(k, 0.4, false),
  pounce: (k) => spring(k, CONTACT_MS.pounce.cat / 1000, k.v === 1),
  // khịt mũi nhè nhẹ, ngắt quãng không đều
  sniff: (k) => { const b = breath(k), at = k.v === 0 ? [0, 0.314, 0.628, 0.942] : [0, 0.314, 0.942]; return (t) => { let e = 0, o = 0; for (const q of at) { e += puff(t, q, 0.13, 0.8); o += puff(t, q + 0.125, 0.1); } return b(1500 * k.tune, 3000, 0.9) * (e + o * 0.3); }; },
  // cọ vào người: "mrrr?" rồi gừ một hơi
  nuzzle: (k) => { const p = purr(k), real = k.take(k.v ? "mew-2" : "mew-1", 0.94); if (real) return (t) => real(t) * 0.45 + p(t) * 0.9 * env(t - 0.35, k.d - 0.35, 0.25, 0.4); const m = sing(k.rnd, 0.36, (q) => (k.v ? path(q, 0, 560, 0.5, 700, 1, 590) : path(q, 0, 470, 0.6, 590, 1, 760)), (q) => miu(lerp(480, 820, q), lerp(1400, 2100, q), 3500, -7), { air: () => 0.05 }); return (t) => m(t) * trill(t, 25, 0.72) * env(t, 0.36, 0.05, 0.12) * 0.5 + p(t) * 2.8 * env(t - 0.3, k.d - 0.3, 0.2, 0.4); },
  // ngáp: hít sâu, há to nhiều hơi, cuối chép miệng
  yawn: (k) => { const b = breath(k), m = sing(k.rnd, 0.75, (q) => path(q, 0, 700, 0.3, 780, 1, 400), (q) => miu(path(q, 0, 800, 0.4, 1200, 1, 560), path(q, 0, 2300, 0.4, 1950, 1, 1150), 3700, -7), { air: () => 0.25 }), w = bubbles(k, [[1.3, 1050, 0.35], [1.315, 1700, 0.18]]); return (t) => b(900, 2100, 0.9) * (0.7 * puff(t, 0, 0.55) + 0.55 * puff(t, 0.45, 0.75)) + m(t - 0.4) * 0.42 * env(t - 0.4, 0.75, 0.2, 0.4) + w(t); },
  // chạy mệt: thở gấp qua mũi, chậm dần
  tired: (k) => { const b = breath(k); return (t) => { let i = 0, o = 0; for (const [q, g] of [[0, 1], [0.5, 0.85], [1.04, 0.65]] as const) { i += puff(t, q, 0.2) * g; o += puff(t, q + 0.19, 0.32, 0.7) * g; } return b(i > o ? 1150 : 820, i > o ? 2500 : 1750, 0.7) * (0.6 * i + o); }; },
};

/** một tiếng sủa: môi bật (g), họng mở rất nhanh (â), khép lại (u); cao độ vồng lên, giữa tiếng khàn loạn, đầu tiếng bật hơi */
function bark(k: Kit, len: number, low: number, top: number) {
  const lp = lowpass(), x = sing(k.rnd, len, (q) => path(q, 0, low, 0.32, top, 0.55, top * 0.93, 1, low * 0.82), (q) => M([path(q, 0, 460, 0.24, 1150, 0.6, 1000, 1, 480), path(q, 0, 1000, 0.24, 1950, 0.6, 1600, 1, 950), 3200, 4900], [1, 0.95, 0.5, 0.22], path(q, 0, -8, 0.2, -1.8, 0.6, -2.6, 1, -9), [320, 460, 800, 1300]), { rough: (q) => 0.55 * Math.sin(Math.PI * Math.min(1, q * 1.15)) ** 2, wild: (q) => 0.03 * Math.sin(Math.PI * q), air: (q) => 0.75 * Math.exp(-q * 7) + 0.16 });
  const e = slow((t) => path(t / len, 0, 0.75, 0.14, 1, 0.45, 0.7, 0.75, 0.3, 1, 0));
  return (t: number) => (t < 0 || t > len ? 0 : (Math.tanh(x(t) * 1.6) + lp(k.rnd(), 700) * 1.7 * knock(t, 0, 110, 0.004)) * smooth(0, 0.011, t) * e(t));
}
/** giọng ư ử qua mũi của chó con: trượt cao độ, run run, lẫn hơi mũi */
const whine = (k: Kit, sec: number, pitch: (u: number, t: number) => number, air = 0.14) => sing(k.rnd, sec, pitch, (q) => M([lerp(780, 980, Math.sin(Math.PI * q)), 1950, 3100, 4600], [1, 0.62, 0.25, 0.1], -6.5, [460, 520, 760, 1050]), { air: () => air, sway: 0.019, rough: () => 0.06 });
/** Gầm gừ của chó, tổng hợp: giọng trầm khàn từng nhịp lệch nhau, họng rung phần phật khoảng 24 lần mỗi giây làm hơi bật ra từng cụm, miệng ngậm nên
 *  phần trên bị chặn; hơi rối chỉ lọt ra ở đỉnh mỗi cụm. rasp: độ sâu của nhịp rung */
function grr(k: Kit, sec: number, a: number, b: number, c: number, rasp = 0.55) {
  const g = throat(k.rnd, sec, (q) => path(q, 0, a, 0.45, b, 1, c) * k.tune, (q) => { const o = Math.sin(Math.PI * q); return M([lerp(430, 600, o), lerp(1080, 1320, o), 2450, 3600], [1, 0.8, 0.42, 0.16], 0, [160, 250, 460, 800]); }, { jit: 0.1, shim: 0.42, alt: (q) => 0.2 + 0.25 * q, air: () => 0.12 });
  const n1 = reso(), n2 = reso(), top = lowpass(); let p = 0, rate = 24, deep = 1, e = 1;
  return (t: number) => {
    if (t < 0 || t > sec) return 0;
    p += rate / R; if (p >= 1) { p -= 1; rate = 24 + 5 * k.rnd(); deep = 0.75 + 0.25 * k.rnd(); }
    e += 0.012 * (1 - rasp * deep * (0.5 - 0.5 * Math.cos(TAU * p)) ** 1.4 - e); const z = k.rnd();
    return top(Math.tanh(g(t) * 1.7) * e + (n1(z, 620 * k.tune, 420) + n2(z, 1450, 900) * 0.5) * 0.42 * e * e, 3800);
  };
}
/** chó thở hồng hộc: năm hơi thu thật, mỗi biến thể xếp một thứ tự; hơi hít vào khẽ, sáng, tổng hợp xen giữa. null khi chưa có mẫu */
const PANTS = [[1, 2, 3, 4, 1, 3, 2, 5, 3], [2, 4, 1, 3, 2, 1, 4, 3, 5], [3, 1, 4, 2, 3, 4, 1, 2, 5], [4, 3, 2, 1, 5, 2, 3, 1, 4]] as const;
function pants(k: Kit, at: readonly number[], loud: (i: number) => number): Line | null {
  const speed = [1, 1.06, 0.95, 1.02][k.v % 4]!, all = at.map((_, i) => k.take(`pant-${PANTS[k.v % 4]![i % 9]!}`, speed * (1 + 0.03 * k.rnd()))), b = breath(k); if (all.some((x) => !x)) return null;
  return (t) => { let y = 0, h = 0; for (let i = 0; i < at.length; i++) { const q = t - at[i]!; if (q < 0 || q > 0.3) continue; y += all[i]!(q) * loud(i); h += puff(q, 0.15, 0.11) * loud(i); } return y + b(1250 * k.tune, 2700, 0.8) * h * 0.32; };
}
/** chó phóng lên rồi đáp ở giây `land`, có khi kèm một tiếng "rúp" */
function bound(k: Kit, land: number, woof: boolean): Say { const a = rub(k), p = [pat(k, 135, 900, 0.9), pat(k, 145, 850, 0.7), pat(k, 115, 700, 0.6)], kick = pat(k, 130, 650, 0.7), w = k.take("bark-5", 0.95) ?? bark(k, 0.13, 300, 460); return (t) => kick(t, 0, 0.45) + a(480 + 800 * Math.sin(Math.PI * Math.min(1, t / land)), 760) * puff(t, 0, land, 0.8) * 0.8 + p[0]!(t, land) + p[1]!(t, land + 0.034, 0.8) + p[2]!(t, land + 0.12, 0.7) + (woof ? w(t - land - 0.13) * 0.35 : 0); }
/** "gâu gâu": mỗi biến thể ghép hai tiếng sủa khác nhau, tiếng sau nhanh hơn chừng này */
const BARKS: readonly (readonly [string, string, number])[] = [["bark-1", "bark-2", 1], ["bark-3", "bark-4", 1.05], ["bark-5", "bark-1", 0.96], ["bark-2", "bark-3", 1], ["bark-4", "bark-5", 1.08]];
/** chó thở: hơi thứ mấy ở giây nào */
const BEATS = Array.from({ length: 9 }, (_, i) => i * 0.244);
const DOG: Book = {
  tap: (k) => { const w = rub(k), p = pat(k, 150, 950, 1.1); const q = pat(k, 158, 900); return (t) => w(1450 - 6000 * t, 800) * 0.45 * puff(t, 0.008, 0.095, 0.6) + p(t, TOUCH, 1 - 0.06 * k.v) + (k.v % 2 ? q(t, TOUCH + 0.024, 0.25) : 0); },
  // giằng đồ chơi: gừ đùa, từng nhịp giật
  grip: (k) => { const g = grr(k, k.d, 96, 128, 104); return (t) => g(t) * (0.72 + 0.28 * Math.sin(TAU * 7.5 * t - 1)) * env(t, k.d, 0.05, 0.18); },
  release: (k) => { const p = pat(k, 135, 800, 0.8), q = pat(k, 125, 700, 0.5), b = breath(k); return (t) => p(t, 0) + q(t, 0.06, 0.7) + b(700, 1600, 0.5) * 0.3 * puff(t, 0.05, 0.14); },
  // "gâu gâu": hai tiếng khớp hai nhịp há miệng; biến thể trầm rồi cao, nhí nhảnh, và trầm chắc
  call: (k) => { const two = BARKS[k.v]!, x = k.take(two[0]), y = k.take(two[1], two[2]); if (x && y) return (t) => x(t) + y(t - 0.38) * 0.92; const s = [[0.16, 430, 700, 0.17, 410, 650, 0.9], [0.17, 360, 580, 0.15, 450, 760, 0.95], [0.13, 500, 830, 0.15, 520, 880, 1], [0.18, 390, 640, 0.19, 360, 590, 0.85], [0.14, 460, 720, 0.18, 400, 700, 0.95]][k.v]! as [number, number, number, number, number, number, number], a = bark(k, s[0], s[1], s[2]), b = bark(k, s[3], s[4], s[5]); return (t) => a(t) + b(t - 0.38) * s[6]; },
  // thở hồng hộc vui: thở ra ấm và to, hít vào sáng và khẽ
  content: (k) => { const real = pants(k, BEATS, (i) => (0.8 + 0.2 * Math.sin(1.7 * i + k.v)) * (i > 6 ? 0.75 : 1)); if (real) return (t) => real(t) * env(t, k.d, 0.01, 0.3); const b = breath(k), g = throat(k.rnd, k.d, () => 210 * k.tune, () => M([700, 1500, 2600, 3800], [1, 0.4, 0.2, 0.1], 0), { jit: 0.06, shim: 0.4 }); let ph = 0; return (t, u) => { ph += (4.1 + 0.5 * Math.sin(TAU * 0.6 * t)) / R; const c = ph % 1, out = c < 0.54, e = out ? puff(c, 0, 0.54, 0.7) : puff(c, 0.54, 0.46) * 0.5; return (out ? b(760, 1650, 0.85) + g(t) * 0.05 : b(1150, 2500, 0.8)) * e * lerp(1, 0.8, u) * env(t, k.d, 0.1, 0.4); }; },
  daze: (k) => { const w = twirl(k, 0.98, 640), a = pat(k, 105, 620, 0.4), b = pat(k, 130, 700, 0.5), m = k.take("whine-2", 0.95) ?? whine(k, 0.5, (q, s) => path(q, 0, 560, 0.35, 800, 1, 450) * k.tune * (1 + 0.04 * Math.sin(TAU * 6 * s)), 0.06); return (t) => w(t) * 0.85 + a(t, 0.97, 1.8) + b(t, 1.06, 0.8) + m(t - 1.24) * 0.32 * env(t - 1.24, 0.5, 0.07, 0.24); },
  // nằm xuống: hít mũi, thở dài, cuối hơi rên khe khẽ mãn nguyện
  rest: (k) => { const b = breath(k), g = throat(k.rnd, 0.9, (q) => lerp(168, 118, q), () => M([390, 950, 2200, 3200], [1, 0.25, 0.08, 0.03], 0), { jit: 0.03, shim: 0.2 }); return (t, u) => b(lerp(900, 560, u), lerp(2000, 1100, u), 0.5) * (0.5 * puff(t, 0, 0.7) + puff(t, 0.75, 1.5, 0.6)) + g(t - 0.95) * 0.25 * env(t - 0.95, 0.9, 0.15, 0.5); },
  // ngáp tỉnh dậy: há miệng "aaa", cuối ngáp ré lên một tiếng nhỏ rất chó
  wake: (k) => { const b = breath(k), m = sing(k.rnd, 0.82, (q) => path(q, 0, 430, 0.35, 620, 0.62, 700, 0.84, 1080, 1, 880) * k.tune, (q) => M([path(q, 0, 560, 0.4, 1080, 0.8, 900, 1, 700), path(q, 0, 1200, 0.4, 1750, 1, 1600), 3000, 4500], [1, 0.45, 0.16, 0.06], -7, [320, 420, 640, 950]), { air: (q) => 0.32 * (1 - q) + 0.04 }); const e = slow((t) => path(t / 0.82, 0, 0.35, 0.4, 0.8, 0.82, 1, 1, 0.3) * env(t, 0.82, 0.14, 0.14)); return (t) => b(820, 1800, 0.7) * 0.6 * puff(t, 0, 0.5) + m(t - 0.26) * e(t - 0.26); },
  coil: (k) => { const a = rub(k), p = pat(k, 145, 600, 0.5); return (t, u) => a(lerp(620, 980, u) * k.tune, 760) * puff(t, 0, k.d, 0.8) + p(t, 0.03, 0.4); },
  // nôn nóng: "ưm… ư ử" hai hơi, hơi sau cao dần và run lên, xin được phóng đi
  charge: (k) => { const x = k.take(k.v ? "whine-2" : "whine-1", 0.92), y = k.take(k.v ? "whine-4" : "whine-3"); if (x && y) return (t) => x(t) * 0.5 + y(t - 0.4) * env(t - 0.4, 0.68, 0.02, 0.1); const n = whine(k, 0.28, (q) => path(q, 0, 500, 0.5, 610, 1, 520)), m = whine(k, 0.6, (q, s) => path(q, 0, 540, 0.35, 660, 0.8, 850, 1, 760) * (1 + 0.014 * Math.sin(TAU * 8 * s) * q)); return (t) => n(t) * 0.55 * env(t, 0.28, 0.07, 0.12) + m(t - 0.38) * (0.8 + 0.2 * Math.sin(TAU * 8 * t) * smooth(0.5, 0.8, t)) * env(t - 0.38, 0.6, 0.13, 0.22); },
  // bực: "gừ" cụt, hoặc "ụp" ngậm miệng
  huff: (k) => { const real = k.v === 3 ? k.take("bark-4", 0.74) : null; if (real) return real; if (k.v % 2 === 0) { const g = k.v ? grr(k, 0.4, 134, 118, 84, 0.7) : grr(k, 0.4, 104, 140, 96, 0.5); return (t) => g(t) * path(t / 0.4, 0, 0.5, 0.3, 1, 0.7, 0.85, 1, 0.3) * env(t, 0.4, 0.035, 0.15); } const shut = k.take("bark-2", 0.68), mute = lowpass(); if (shut) return (t) => mute(shut(t), 950) * 2; const lp = lowpass(), g = sing(k.rnd, 0.17, (q) => path(q, 0, 230, 0.3, 330, 1, 190), (q) => M([lerp(430, 520, q), 1050, 2300, 3600], [1, 0.3, 0.1, 0.04], -6), { rough: () => 0.45, air: () => 0.3, wild: () => 0.02 }); const e = slow((t) => path(t / 0.17, 0, 0.8, 0.25, 1, 1, 0)); return (t) => (g(t) * e(t) + lp(k.rnd(), 520) * 1.8 * knock(t, 0, 42, 0.006)) * smooth(0, 0.012, t); },
  // "ẳng!" mừng
  perk: (k) => { const real = k.v === 3 ? k.take("bark-5", 1.28) : k.take(`yap-${k.v + 1}`); if (real) return real; const y = (low: number, top: number, len: number) => { const x = sing(k.rnd, len, (q) => path(q, 0, low, 0.4, top, 1, low * 1.05), (q) => M([path(q, 0, 620, 0.4, 1250, 1, 700), 2100, 3500, 5200], [1, 0.6, 0.25, 0.1], -4, [360, 480, 800, 1200]), { air: (q) => 0.3 * Math.exp(-q * 6) + 0.05, wild: () => 0.006 }); return (t: number) => (t < 0 || t > len ? 0 : x(t) * env(t, len, 0.012, 0.06)); }, a = y(620 * k.tune, 980 * k.tune, 0.115), b = y(700, 1100, 0.1); return (t) => a(t) + (k.v >= 2 ? b(t - 0.17 + 0.03 * (k.v - 2)) * 0.8 : 0); },
  // chân sau gãi tai: phành phạch đều và nhanh, móng cào lông
  groom: (k) => { const lp = lowpass(), a = rub(k), p = pat(k, 120, 480); let was = 1, amp = 1, f = 1; return (t, u) => { const c = ((t + 0.21) * 7.003) % 1, e = env(t, k.d, 0.12, 0.3) * amp; if (c < was) { amp = 0.78 + 0.22 * k.rnd(); f = 1 + 0.12 * k.rnd(); } was = c; return (a(lerp(1100, 1700, c) * f, 1200) * puff(c, 0, 0.6, 0.6) * 0.9 + lp(k.rnd(), 520) * 1.8 * Math.min(1, c * 28) * Math.exp(-c * 9) + p(c / 7, 0, 0.3)) * e * (0.85 + 0.15 * Math.sin(9 * u)); }; },
  // chúi người mời chơi: rên vươn vai, rồi nhún hai cái kèm "rúp, rúp" nho nhỏ
  stretch: (k) => { const b = breath(k), m = whine(k, 0.5, (q) => path(q, 0, 380, 0.55, 540, 1, 350), 0.12), w = [k.take("bark-5", 0.88) ?? bark(k, 0.1, 260, 380), k.take("bark-4", 0.92) ?? bark(k, 0.11, 280, 420)], p = [pat(k, 145, 700, 0.6), pat(k, 135, 700, 0.6)]; return (t) => m(t) * 0.6 * env(t, 0.5, 0.14, 0.2) + b(620, 1400, 0.7) * 0.6 * puff(t, 0.36, 0.3) + w[0]!(t - 0.7) * 0.5 + w[1]!(t - 1.05) * 0.6 + p[0]!(t, 0.78, 0.6) + p[1]!(t, 1.13, 0.6); },
  stalk: (k) => { const b = breath(k), m = k.take("whine-1", 0.9) ?? whine(k, 0.3, (q) => path(q, 0, 560, 0.5, 760, 1, 640) * k.tune); return (t) => b(900, 2000, 0.6) * 0.5 * (puff(t, 0, 0.2) + puff(t, 0.24, 0.2)) + m(t - 0.4) * 0.6 * env(t - 0.4, 0.3, 0.06, 0.12); },
  leap: (k) => bound(k, 0.4, k.v === 1),
  pounce: (k) => bound(k, CONTACT_MS.pounce.dog / 1000, k.v === 1),
  // đánh hơi: chuỗi khịt hơn bốn nhịp mỗi giây, khớp nhịp mũi dí xuống, rồi một hơi phì
  sniff: (k) => { const b = breath(k), at = k.v === 0 ? [0, 0.233, 0.466, 0.7, 0.932] : [0, 0.233, 0.466, 0.932]; return (t) => { let e = 0, o = 0; for (const q of at) { e += puff(t, q, 0.105, 0.75); o += puff(t, q + 0.095, 0.07); } return b(1050 * k.tune, 2500, 0.8) * (e + o * 0.35) + b(620, 1300, 0.4) * 0.5 * puff(t, 1.13, 0.26, 0.6); }; },
  // dụi đầu: "ư… hừ" ấm trong mũi
  nuzzle: (k) => { const b = breath(k), m = k.take(k.v ? "whine-4" : "whine-3", k.v ? 0.92 : 0.86) ?? whine(k, 0.5, (q) => (k.v ? path(q, 0, 480, 0.4, 640, 1, 430) : path(q, 0, 430, 0.55, 600, 1, 520)), 0.07); return (t) => m(t) * 0.8 * env(t, 0.5, 0.1, 0.2) + b(680, 1500, 0.6) * 0.8 * puff(t, 0.5, 0.5, 0.6); },
  yawn: (k) => { const b = breath(k), m = sing(k.rnd, 0.8, (q) => path(q, 0, 400, 0.4, 560, 0.7, 660, 0.88, 1150, 1, 980), (q) => M([path(q, 0, 600, 0.4, 1080, 1, 760), path(q, 0, 1300, 0.4, 1750, 1, 1650), 3000, 4500], [1, 0.4, 0.14, 0.05], -8, [320, 420, 640, 950]), { air: (q) => 0.4 * (1 - q) + 0.04 }); const e = slow((t) => path(t / 0.8, 0, 0.3, 0.5, 0.7, 0.86, 1, 1, 0.3) * env(t, 0.8, 0.16, 0.12)); return (t) => b(820, 1900, 0.8) * 0.8 * puff(t, 0, 0.6) + m(t - 0.38) * e(t - 0.38); },
  // chạy mệt: hồng hộc gấp rồi thưa, cuối cùng phì một hơi dài
  tired: (k) => { const b = breath(k), real = pants(k, [0, 0.23, 0.47, 0.73], (i) => 1 - 0.09 * i); if (real) return (t) => real(t) + b(600, 1350, 0.5) * puff(t, 1.05, 0.5, 0.6) * 0.8; return (t) => { let i = 0, o = 0; for (const [q, g] of [[0, 1], [0.23, 0.95], [0.47, 0.85], [0.73, 0.75]] as const) { o += puff(t, q, 0.13, 0.7) * g; i += puff(t, q + 0.12, 0.11) * 0.5 * g; } const e = puff(t, 1.05, 0.5, 0.6); return o + i > e ? b(o > i ? 760 : 1150, o > i ? 1650 : 2500, 0.85) * (o + i) : b(600, 1350, 0.5) * e * 0.9; }; },
};

/** Họng Umbra: một giọng trầm rõ cao độ, chồng một giọng y hệt lệch đôi chút từ khoang ngực dài hơn và một dây rung chậm gấp đôi (trầm xuống một
 *  quãng tám), nên nghe như nhiều kẻ nói cùng lúc. Nhớt đọng trong họng làm giọng sủi lên từng nhịp không đều (wet), thêm chút rít ướt ở kẽ răng;
 *  phần chói phía trên luôn bị chặn: uy nằm ở độ dày chứ không ở độ gắt. */
function maw(k: Kit, sec: number, pitch: Line, open: Line, o: { hiss?: number; grit?: number; wet?: number } = {}) {
  // hai giọng phụ chỉ cần các cộng hưởng trầm: tai không tách ra được mà tính nhanh hơn hẳn
  const shape = (s: number, n: number) => (q: number) => { const a = open(q); return M([lerp(270, 740, a) * s, lerp(760, 1270, a) * s, lerp(2050, 2500, a) * s, 3500].slice(0, n), [1, 1.25 * (0.3 + 0.7 * a), 0.95 * a, 0.45 * a], 0, [100, 150, 330, 600]); };
  const a = throat(k.rnd, sec, (q) => pitch(q) * k.tune, shape(1, 4), { jit: 0.022, shim: 0.22, alt: () => 0.42, air: () => 0.07 }), b = throat(k.rnd, sec, (q) => pitch(q) * k.tune * 1.012, shape(0.84, 3), { jit: 0.03, shim: 0.3 }), c = throat(k.rnd, sec, (q) => pitch(q) * k.tune * 0.5, shape(0.72, 2), { jit: 0.02, shim: 0.15, open: 0.5 }), s1 = reso(), s2 = reso(), hiss = (o.hiss ?? 0.3) * 0.7, grit = o.grit ?? 1.3, wet = o.wet ?? 0.3, top = lowpass(); let g = 0, rate = 21, deep = 1, sm = 0;
  return (t: number) => {
    if (t < 0 || t > sec) return 0;
    // từng bọt nhớt trong họng phồng lên chặn hơi rồi vỡ: giọng hụt đi rồi bật ra, lúc dày lúc thưa
    g += rate / R; if (g >= 1) { g -= 1; rate = 20 + 8 * k.rnd(); deep = 0.7 + 0.3 * k.rnd(); }
    sm += 0.02 * (1 - wet * deep * (g < 0.45 ? Math.sin(Math.PI * g / 0.45) : 0) - sm);
    const x = (a(t) + 0.6 * b(t) + 0.8 * c(t)) * sm, y = Math.tanh(x * (1 + 0.2 * Math.sin(TAU * 143 * t + 2 * Math.sin(TAU * 2.3 * t))) * grit), z = k.rnd() * hiss * open(t / sec);
    return top(y + (s1(z, 2700, 1400) + s2(z, 4100, 1800) * 0.4) * (0.25 + 0.75 * Math.abs(y)), 4200) * 1.15;
  };
}
/** da nhớt trượt: nhiễu trầm lượn chậm, dính bết từng chỗ, lẫn bọt nhỏ */
function slime(k: Kit, n: number, sec: number, lo = 420, hi = 1300, amp = 0.55) {
  const a = reso(), b = reso(), w = bubbles(k, scatter(k, n, 0.02, sec * 0.92, lo, hi, amp)); let stick = 1, to = 1, g = 0;
  return (t: number, f: number) => { if (g++ % 480 === 0) to = 0.55 + 0.45 * k.rnd(); stick += (to - stick) * 0.004; const x = k.rnd(); return (a(x, f * (0.8 + 0.4 * stick), f * 0.45) * 1.5 + b(x, f * 2.3, f) * 0.35) * (0.35 + 0.65 * stick) + w(t); };
}
/** kéo màng dính: từng thớ bật ra nối nhau, càng căng càng nhanh */
function creak(k: Kit, from: number, to: number) { const a = reso(), b = reso(); let p = 0, amp = 1, mul = 1; return (u: number) => { p += (lerp(from, to, u * u) * mul) / R; if (p >= 1) { p -= 1; amp = 0.7 + 0.3 * k.rnd(); mul = 1 + 0.25 * k.rnd(); } const x = Math.exp(-p * 9) * amp * (0.5 + 0.8 * k.rnd()); return a(x, lerp(420, 980, u) * k.tune, 190) * 1.6 + b(x, lerp(1100, 2300, u) * k.tune, 500) * 0.7; }; }
/** cả thân quật tới, đập "bạch" ở giây `land` rồi nhớt văng và chảy xuống */
function lash(k: Kit, land: number): Say { const a = rub(k), c = reso(), h = pat(k, 105, 620), s = slime(k, 8, 0.4, 380, 1300, 0.5), w = bubbles(k, [[land + 0.002, 280, 1], [land + 0.03, 520, 0.6], [land + 0.065, 860, 0.4], [land + 0.12, 1100, 0.25]]); return (t) => a(420 + 7500 * t, 900) * puff(t, -0.03, land + 0.05, 1.5) + c(k.rnd(), 1700 * k.tune, 1500) * 1.4 * knock(t, land, 130, 0.0015) + h(t, land, 0.9) + w(t) + s(t, 460) * 0.45 * puff(t, land + 0.02, 0.42, 0.6); }
/** năm kiểu gầm: dâng rồi rền xuống; gằn cụt; dồn hai đợt; rền thấp rồi mới bùng; mở to rồi sủi chìm dần */
const ROAR: readonly { pitch: readonly number[]; open: readonly number[]; loud: readonly number[]; wet: number }[] = [
  { pitch: [0, 72, 0.2, 124, 0.5, 108, 1, 56], open: [0, 0, 0.24, 1, 0.5, 0.8, 0.68, 0.3, 0.8, 0.5, 1, 0], loud: [0, 0.15, 0.14, 0.9, 0.35, 1, 0.65, 0.7, 1, 0.1], wet: 0.3 },
  { pitch: [0, 92, 0.25, 138, 0.6, 104, 1, 66], open: [0, 0.1, 0.3, 1, 0.6, 0.6, 1, 0], loud: [0, 0.3, 0.2, 1, 0.55, 0.8, 1, 0.1], wet: 0.25 },
  { pitch: [0, 70, 0.18, 112, 0.42, 82, 0.62, 128, 1, 58], open: [0, 0, 0.2, 0.8, 0.42, 0.25, 0.64, 1, 1, 0], loud: [0, 0.15, 0.18, 0.8, 0.42, 0.4, 0.62, 1, 1, 0.1], wet: 0.35 },
  { pitch: [0, 54, 0.4, 66, 0.62, 118, 1, 60], open: [0, 0.05, 0.4, 0.25, 0.64, 1, 0.85, 0.5, 1, 0], loud: [0, 0.2, 0.35, 0.45, 0.62, 1, 0.85, 0.6, 1, 0.1], wet: 0.45 },
  { pitch: [0, 96, 0.15, 120, 0.5, 78, 1, 48], open: [0, 0.1, 0.2, 1, 0.5, 0.5, 1, 0], loud: [0, 0.3, 0.16, 1, 0.5, 0.65, 1, 0.1], wet: 0.6 },
];
/** nhịp cười trong họng */
const CHUCKLE = [[0, 0.17], [0, 0.15, 0.29], [0, 0.13, 0.3, 0.43], [0, 0.21, 0.35]] as const;
const VENOM: Book = {
  // tua nhớt quất "chóc": nứt gió rất ngắn, thịt ướt đập, vài giọt bật ra
  tap: (k) => { const g = rub(k), c = reso(), lp = lowpass(), late = 0.006 * k.v, w = bubbles(k, [[TOUCH + 0.002, 250 + 30 * k.v, 1.1], [TOUCH + 0.022 + late, 430, 0.6], [TOUCH + 0.046 + 0.012 * k.rnd(), 700, 0.36], [TOUCH + 0.075 + late, 560, 0.26], [TOUCH + 0.112 + 0.012 * k.rnd(), 900, 0.14]]); return (t) => g(1400 - 4200 * t, 620) * 0.45 * puff(t, 0.008, 0.1, 0.6) + c(k.rnd(), 1500 * k.tune, 1200) * (knock(t, TOUCH, 210, 0.0012) * 1.3 + knock(t, TOUCH + 0.012, 80, 0.004) * 0.4) + lp(k.rnd(), 480) * 2.6 * knock(t, TOUCH, 62, 0.003) + w(t); },
  grip: (k) => { const c = creak(k, 20, 62), s = slime(k, 7, k.d); return (t, u) => (c(u) + s(t, lerp(380, 760, u)) * 0.55) * env(t, k.d, 0.05, 0.15); },
  release: (k) => { const c = reso(), s = slime(k, 6, 0.22, 380, 1200, 0.6), w = bubbles(k, [[0.045, 300, 1], [0.075, 540, 0.5]]); return (t) => s(t, 700 + 1500 * t) * 0.8 * puff(t, 0, 0.09, 1.6) + c(k.rnd(), 1600, 1300) * 1.2 * knock(t, 0.045, 160, 0.0015) + w(t) + s(t, 420) * 0.25 * puff(t, 0.06, 0.19, 0.6); },
  // gầm: họng mở dần thành "aaa" rồi khép lại rền, nước dãi lách tách ở đầu và cuối
  call: (k) => {
    const s = ROAR[k.v]!, m = maw(k, k.d, (q) => path(q, ...s.pitch), (q) => path(q, ...s.open), { hiss: 0.35, grit: 1.3, wet: s.wet }), chest = lowpass(), w = bubbles(k, [...scatter(k, 6, 0.02, 0.2, 320, 900, 0.55), ...scatter(k, 9, k.d * 0.2, k.d * 0.7, 260, 700, 0.3), ...scatter(k, 9, k.d * 0.68, k.d * 0.97, 300, 1100, 0.34)]);
    const e = slow((t) => path(t / k.d, ...s.loud) * env(t, k.d, 0.06, 0.36)); return (t) => (m(t) + chest(k.rnd(), 240) * 1.2) * e(t) + w(t) * 0.7;
  },
  // khoái chí: rền trầm trong ngực theo hơi thở, nguyên âm lượn chậm, thỉnh thoảng sủi bọt
  content: (k) => { const f = [72, 66, 78, 70][k.v]!, sw = [0.8, 0.7, 0.92, 0.76][k.v]!, m = maw(k, k.d, (q) => f + 12 * Math.sin(TAU * 1.9 * q + k.v), (q) => 0.3 + 0.24 * Math.sin(TAU * 1.9 * q - 0.6 + k.v), { hiss: 0.08, grit: 0.8, wet: 0.45 }), w = bubbles(k, [...scatter(k, 13, 0.25, 2.15, 280, 760, 0.36), ...scatter(k, 5, 0.6, 2, 800, 1300, 0.14)]); return (t) => m(t) * (0.62 + 0.38 * Math.sin(TAU * sw * t - 1.1)) * (0.8 + 0.2 * Math.sin(TAU * 10.5 * t + 2.4 * Math.sin(TAU * 1.7 * t))) * env(t, k.d, 0.25, 0.55) + w(t); },
  // cuộn xoáy hai vòng như nước rút, chậm dần, thân chảy sụp "oạp" lúc 1,4 giây, rồi rên nhão
  daze: (k) => { const s = slime(k, 18, 1.75, 380, 1500, 0.4), h = pat(k, 90, 520), w = bubbles(k, [[1.415, 260, 1], [1.45, 420, 0.6], [1.49, 700, 0.35]]), m = maw(k, 0.72, (q) => path(q, 0, 92, 0.3, 112, 1, 58), (q) => path(q, 0, 0.2, 0.35, 0.65, 1, 0.05), { hiss: 0.15, grit: 1 }); const e = slow((t) => path(Math.min(1, t / 1.45), 0, 0, 0.15, 0.7, 0.4, 1, 0.75, 0.55, 1, 0)); return (t) => { const u = Math.min(1, t / 1.45), sp = Math.max(0, e(t)), turn = 0.5 + 0.5 * Math.cos(TAU * 2 * smooth(0, 1, u) - 0.5); return s(t, 420 + 700 * turn * sp) * (sp ** 1.2 * (0.35 + 0.65 * turn) + 0.12 * smooth(1.8, 1.4, t)) + h(t, 1.4, 1.1) + w(t) * 0.9 + m(t - 1.52) * 0.5 * (1 + 0.3 * Math.sin(TAU * 5 * t)) * env(t - 1.52, 0.72, 0.12, 0.4); }; },
  rest: (k) => { const lp = lowpass(), a = reso(), w = bubbles(k, scatter(k, 5, 0.9, 2, 260, 620, 0.25)), m = maw(k, 1.3, (q) => lerp(56, 42, q), () => 0.12, { hiss: 0, grit: 0.7 }); return (t, u) => (lp(k.rnd(), lerp(620, 300, u)) * 2 + a(k.rnd(), lerp(900, 420, u), 500) * 0.8) * (0.5 * puff(t, 0, 0.8) + puff(t, 0.8, 1.4, 0.7)) + m(t - 0.8) * 0.18 * env(t - 0.8, 1.3, 0.3, 0.7) + w(t); },
  // tụ hình: bọt nhớt dồn lại, rồi há hàm ngáp trầm
  wake: (k) => { const s = slime(k, 14, 0.62, 320, 1200, 0.5), m = maw(k, 0.88, (q) => path(q, 0, 62, 0.45, 98, 1, 54), (q) => path(q, 0, 0.05, 0.45, 0.8, 1, 0.05), { hiss: 0.3, grit: 1.1 }); return (t) => s(t, 420 + 900 * t) * puff(t, 0, 0.7, 0.8) * 0.8 + m(t - 0.24) * 0.75 * env(t - 0.24, 0.88, 0.25, 0.4); },
  coil: (k) => { const s = slime(k, 5, k.d, 420, 1300, 0.45); return (t, u) => s(t, lerp(420, 900, u) * k.tune) * puff(t, 0, k.d, 0.8); },
  // dồn lực: màng căng kẽo kẹt mỗi lúc một gấp, gầm nén bên dưới
  charge: (k) => { const c = creak(k, 14, 70), m = maw(k, k.d, (q) => lerp(56, 118, q * q), (q) => 0.1 + 0.4 * q, { hiss: 0.2, grit: 0.9 }); return (t, u) => (c(u) * 0.8 + m(t) * 0.7) * lerp(0.35, 1, u) * env(t, k.d, 0.08, 0.1); },
  // bực: rít qua kẽ răng rồi gằn
  huff: (k) => { const a = reso(), b = reso(), f = [104, 92, 116, 98][k.v]!, m = maw(k, 0.48, (q) => path(q, 0, f, 0.3, f * 1.27, 1, f * 0.66), (q) => path(q, 0, 0.6, 0.4, 0.9, 1, 0.15), { hiss: 0.4, grit: 1.6, wet: 0.4 }), w = bubbles(k, scatter(k, 5, 0.12, 0.48, 340, 1000, 0.32)); return (t) => { const x = k.rnd(); return (a(x, 2100 * k.tune, 1300) + b(x, 3300, 1500) * 0.4) * (k.v % 2 ? 0.45 : 0.8) * smooth(0, 0.02, t) * Math.exp(-t * 9) + m(t - 0.04) * (k.v % 2 ? 1 : 0.75) * env(t - 0.04, 0.48, 0.05, 0.24) + w(t); }; },
  // cười khùng khục trong họng
  perk: (k) => { const at = CHUCKLE[k.v]!, m = maw(k, k.d, (q) => lerp(108, 76, q) * k.tune * (1 - 0.12 * Math.sin(TAU * 3 * q)), (q) => 0.5 - 0.25 * q, { hiss: 0.15, grit: 1.2, wet: 0.35 }), w = bubbles(k, scatter(k, 5, 0.02, 0.5, 340, 950, 0.32)); return (t) => { let e = 0; at.forEach((q, i) => { e += puff(t, q, 0.15, 0.6) * (1 - 0.18 * i); }); return m(t) * e + w(t); }; },
  // da tự liếm: từng đợt nhớt lướt khắp mình
  groom: (k) => { const s = slime(k, 18, k.d, 420, 1500, 0.45); return (t, u) => s(t, 480 + 420 * Math.sin(TAU * 1.9 * t) ** 2) * (0.4 + 0.6 * Math.sin(Math.PI * 1.9 * t) ** 2) * env(t, k.d, 0.15, 0.4) * (1 - 0.2 * u); },
  stretch: (k) => { const c = creak(k, 12, 40), s = slime(k, 8, k.d), m = maw(k, 1, (q) => lerp(50, 66, Math.sin(Math.PI * q)), () => 0.18, { hiss: 0, grit: 0.7 }); return (t, u) => (c(u) * 0.6 + s(t, lerp(360, 680, u)) * 0.5 + m(t - 0.1) * 0.35 * env(t - 0.1, 1, 0.3, 0.4)) * env(t, k.d, 0.15, 0.35); },
  // rình: gầm rất thấp, lưỡi tặc từng tiếng thưa rồi dồn, im đúng lúc vồ
  stalk: (k) => { const m = maw(k, k.d, (q) => lerp(54, 74, q), (q) => 0.12 + 0.18 * q, { hiss: 0.1, grit: 0.9 }), c = reso(), w = bubbles(k, [0.05, 0.25, 0.4, 0.51, 0.59, 0.65].map((q, i) => [q, 620 + i * 60, 0.7] as const)); return (t, u) => { let e = 0; for (const q of [0.05, 0.25, 0.4, 0.51, 0.59, 0.65]) e += knock(t, q, 260, 0.001); return m(t) * 0.6 * lerp(0.5, 1, u) * env(t, k.d, 0.2, 0.15) + c(k.rnd(), 2100, 1500) * e * 0.7 + w(t); }; },
  leap: (k) => lash(k, 0.03),
  pounce: (k) => lash(k, CONTACT_MS.pounce.venom / 1000),
  // lưỡi thè ra nếm không khí: rít mảnh, rung phần phật
  sniff: (k) => { const a = reso(), b = reso(), w = bubbles(k, [[0.33, 760, 0.35], [0.82, 640, 0.3]]); return (t) => { const x = k.rnd(), e = puff(t, 0, 0.34, 0.7) + puff(t, 0.46, 0.4, 0.7) * 0.85, fl = 0.45 + 0.55 * Math.abs(Math.sin(Math.PI * 27 * t)); return (a(x, 3000 * k.tune, 1400) + b(x, 5300, 2200) * 0.5) * e * fl + w(t); }; },
  nuzzle: (k) => { const m = maw(k, k.d, (q) => path(q, 0, 66, 0.4, 88, 1, 60) * (k.v ? 1.06 : 1), (q) => path(q, 0, 0.1, 0.4, 0.48, 1, 0.08), { hiss: 0.08, grit: 0.8 }), w = bubbles(k, scatter(k, 4, 0.15, 1.1, 360, 800, 0.28)); return (t) => m(t) * (0.76 + 0.24 * Math.sin(TAU * 11 * t + 2 * Math.sin(TAU * 2.1 * t))) * env(t, k.d, 0.25, 0.5) + w(t); },
  yawn: (k) => { const b = breath(k), m = maw(k, 1.1, (q) => path(q, 0, 60, 0.4, 92, 1, 50), (q) => path(q, 0, 0.1, 0.4, 0.85, 1, 0.05), { hiss: 0.25, grit: 0.9 }), w = bubbles(k, scatter(k, 5, 0.1, 1.35, 380, 1000, 0.3)); return (t) => b(420, 950, 0.6) * puff(t, 0, 0.65) + m(t - 0.3) * 0.7 * env(t - 0.3, 1.1, 0.3, 0.5) + w(t) * 0.6; },
  // chạy mệt: phì phò ướt át, ngực rền theo
  tired: (k) => { const b = breath(k), m = maw(k, k.d, () => 54, () => 0.2, { hiss: 0, grit: 0.7 }), w = bubbles(k, scatter(k, 5, 0.3, 1.7, 360, 800, 0.16)); return (t) => { const o = puff(t, 0.05, 0.6, 0.6) + puff(t, 0.98, 0.75, 0.6) * 0.8, i = puff(t, 0.62, 0.34) * 0.5; return b(i > o ? 620 : 430, i > o ? 1300 : 920, 0.6) * (o + i) + m(t) * 0.22 * o + w(t); }; },
};
const BOOKS: Record<SymbiKind, Book> = { cat: CAT, dog: DOG, venom: VENOM }, ORDER: Record<SymbiKind, number> = { cat: 1, dog: 2, venom: 3 };
/** độ dài từng kiểu kêu so với kiểu đầu */
const STRETCH = [1, 0.7, 0.92, 1.02, 0.86] as const;
/** tiếng chỉ gồm đúng một mẫu thu: [tên, tốc độ]; dài đúng bằng mẫu, không thêm vang vì bản thu đã có sẵn */
function soloOf(kind: SymbiKind, voice: Voice, v: number): readonly [string, number] | null {
  if (kind === "cat") return voice === "call" ? [`call-${v + 1}`, 1] : voice === "perk" ? [`mew-${v + 1}`, 1] : voice === "huff" && v < 3 ? [`hiss-${v + 1}`, 1] : null;
  if (kind === "dog") return voice === "perk" ? (v === 3 ? ["bark-5", 1.28] : [`yap-${v + 1}`, 1]) : voice === "huff" && v === 3 ? ["bark-4", 0.74] : null;
  return null;
}
/** mẫu mỗi lát: dưới 1 ms máy */
const SLICE = 512;

/** Tính một tiếng theo từng lát; giá trị trả về là mẫu âm -1..1. Cùng (kind, voice, variant) luôn ra cùng một mẫu. */
export function* voiceSteps(kind: SymbiKind, voice: Voice, variant: number, bank?: TakeBank): Generator<void, Float32Array, void> {
  const c = VOICE_VARIANTS[voice], v = ((variant % c) + c) % c, solo = soloOf(kind, voice, v), real = solo !== null && !!bank?.has(solo[0]);
  const d = real ? takeSec(kind, solo[0]) / solo[1] : DUR[kind][voice] * (voice !== "call" || kind === "dog" ? 1 : STRETCH[v]!), room = ROOM.has(voice) && !real, n = Math.floor((d + (room ? 0.16 : 0.03)) * R), out = new Float32Array(n);
  const say = BOOKS[kind][voice]({ v, d, tune: [1, 0.93, 1.07, 0.97, 1.03][v]!, take: (name, speed) => { const t = bank?.get(name); return t ? playTake(t, speed) : null; }, rnd: random(7919 * (v + 1) + VOICES.indexOf(voice) * 104_729 + ORDER[kind] * 3571) });
  let hp = 0, prev = 0;
  // vòng lặp nặng nằm ở hàm thường cho máy tối ưu, hàm sinh chỉ lo nhường lượt
  const fill = (from: number, to: number) => { for (let i = from; i < to; i++) { const t = i / R, x = t <= d ? say(t, t / d) : 0; hp = 0.992 * (hp + x - prev); prev = x; out[i] = hp; } };
  for (let i = 0; i < n; i += SLICE) { fill(i, Math.min(n, i + SLICE)); yield; }
  // vang phòng: ba dội, mỗi dội được nhòe thành một vệt mờ để tiếng bật khô không nghe thành "tách tách tách"
  if (room) { const soft = lowpass(), blur = [smear(149, 0.62), smear(263, 0.58), smear(431, 0.5)], w = (i: number, ms: number) => (i > ms * 32 ? out[i - ms * 32]! : 0); const wet = (from: number, to: number) => { for (let i = from; i < to; i++) out[i] = out[i]! + soft(blur[2]!(blur[1]!(blur[0]!(w(i, 19) * 0.12 + w(i, 31) * 0.1 + w(i, 47) * 0.08))), 2600); }; for (let i = 0; i < n; i += SLICE * 8) { wet(i, Math.min(n, i + SLICE * 8)); yield; } }
  // cân độ lớn theo đoạn to nhất (tai nghe âm trầm kém hơn nên tính nhẹ hơn), rồi chặn đỉnh mềm
  return level(out, LOUD[voice]);
}
function level(out: Float32Array, want: number): Float32Array {
  const n = out.length, win = Math.floor(R * 0.05), dull = 1 - Math.exp((-TAU * 500) / R); let loud = 1e-6, low = 0;
  for (let o = 0; o < n; o += win) { let q = 0; for (let i = o; i < Math.min(n, o + win); i++) { low += dull * (out[i]! - low); q += (out[i]! - low) ** 2; } loud = Math.max(loud, Math.sqrt(q / win)); }
  const gain = want / loud, edge = Math.floor(R * 0.014);
  for (let i = 0; i < n; i++) { const x = out[i]! * gain, a = Math.abs(x); out[i] = a < 0.5 ? x : Math.sign(x) * (0.5 + 0.35 * Math.tanh((a - 0.5) / 0.35)); }
  for (let i = 0; i < 32; i++) out[i] = (out[i]! * i) / 32; for (let i = 0; i < edge; i++) out[n - 1 - i] = out[n - 1 - i]! * smooth(0, 1, i / edge);
  return out;
}
/** Một tiếng tính trọn một lần. */
export function renderVoice(kind: SymbiKind, voice: Voice, variant: number, bank?: TakeBank): Float32Array { const g = voiceSteps(kind, voice, variant, bank); for (;;) { const r = g.next(); if (r.done) return r.value; } }

/** cái miệng của tiếng tổng hợp: từng nhịp há [bắt đầu, dài, độ há] */
const JAW: Record<SymbiKind, Partial<Record<Voice, readonly (readonly [at: number, len: number, wide: number])[]>>> = {
  cat: { daze: [[1.22, 0.46, 0.55]], wake: [[0.1, 0.95, 1]], huff: [[0, 0.38, 0.8]], stretch: [[0.35, 0.6, 0.35]], stalk: [0, 0.13, 0.25, 0.365, 0.475, 0.59].map((q) => [q, 0.09, 0.4] as const), nuzzle: [[0, 0.38, 0.3]], yawn: [[0.05, 1.25, 1]], perk: [[0, 0.25, 0.5]] },
  dog: { daze: [[1.24, 0.5, 0.45]], wake: [[0.1, 0.98, 1]], huff: [[0, 0.2, 0.45]], charge: [[0, 0.3, 0.2], [0.4, 0.6, 0.35]], stretch: [[0.7, 0.14, 0.5], [1.05, 0.16, 0.6]], stalk: [[0.4, 0.3, 0.2]], nuzzle: [[0, 0.5, 0.15]], yawn: [[0.05, 1.2, 1]], content: BEATS.map((q) => [q, 0.2, 0.55] as const), tired: [0, 0.23, 0.47, 0.73, 1.05].map((q) => [q, 0.2, 0.7] as const) },
  venom: { daze: [[1.52, 0.72, 0.6]], wake: [[0.24, 0.88, 0.9]], huff: [[0, 0.5, 0.8]], content: [[0.2, 1, 0.25], [1.3, 1, 0.25]], charge: [[0.5, 0.65, 0.4]], nuzzle: [[0.2, 0.9, 0.3]], yawn: [[0.2, 1.2, 1]], tired: [[0.05, 0.6, 0.45], [0.98, 0.75, 0.4]] },
};
/** Độ mở miệng 0..1 theo giây kể từ lúc tiếng bắt đầu, khớp với âm thanh của đúng biến thể đó; ngoài tiếng là 0. Người vẽ dùng để miệng nhép theo tiếng. */
export function mouthOf(kind: SymbiKind, voice: Voice, variant: number): (sec: number) => number {
  const c = VOICE_VARIANTS[voice], v = ((variant % c) + c) % c, solo = soloOf(kind, voice, v), clip = (name: string, speed: number, at = 0) => (t: number) => takeMouth(kind, name, (t - at) * speed);
  if (voice === "content" && kind === "cat") return () => 0;
  if (solo) return clip(solo[0], solo[1]);
  if (kind === "dog" && voice === "call") { const [x, y, speed] = BARKS[v]!, a = clip(x, 1), b = clip(y, speed, 0.38); return (t) => Math.max(a(t), b(t)); }
  if (kind === "venom" && voice === "call") { const s = ROAR[v]!, d = DUR.venom.call * STRETCH[v]!; return (t) => (t <= 0 || t >= d ? 0 : Math.min(1, Math.max(0, (0.45 * path(t / d, ...s.open) + 0.55 * path(t / d, ...s.loud)) * env(t, d, 0.06, 0.36)))); }
  const beats = kind === "venom" && voice === "perk" ? CHUCKLE[v]!.map((q) => [q, 0.15, 0.5] as const) : JAW[kind][voice] ?? [];
  return (t) => { let m = 0; for (const [at, len, wide] of beats) m = Math.max(m, puff(t, at, len, 0.8) * wide); return m; };
}

/** Nền của tiếng vuốt chuột, nối vòng êm: mèo mịn như lụa, chó xốp như lông, Umbra đặc và sủi bọt. Bộ lọc sống bên ngoài lo độ to và độ sáng. */
export function* windSteps(kind: SymbiKind): Generator<void, Float32Array, void> {
  const sec = 2.5, m = Math.floor(R * 0.08), n = Math.floor(sec * R), x = new Float32Array(n + m), rnd = random(90_001 + ORDER[kind] * 7717), k: Kit = { v: 0, d: sec, tune: 1, rnd, take: () => null }, w = kind === "venom" ? bubbles(k, scatter(k, 34, 0.09, sec - 0.02, 320, 1300, 0.9)) : null;
  let a = 0, b = 0, c = 0, g = 1, to = 1, sum = 0; const deep = kind === "venom" ? 0.45 : kind === "dog" ? 0.22 : 0.12;
  for (let i = 0; i < n + m; i++) { if (i % 8192 === 8191) yield; const z = rnd(); a = 0.997 * a + z * 0.03; b = 0.963 * b + z * 0.08; c = 0.57 * c + z * 0.3; if (i % 1600 === 0) to = 1 + deep * rnd(); g += (to - g) * 0.0016; x[i] = (a * 0.6 + b + c) * g + (w ? w(i / R) * 1.3 : 0); }
  for (let i = 0; i < m; i++) { const q = i / m; x[i] = x[i]! * Math.sqrt(q) + x[n + i]! * Math.sqrt(1 - q); }
  yield;
  const out = x.slice(0, n); for (const y of out) sum += y * y; const s = 0.2 / Math.sqrt(sum / n); for (let i = 0; i < n; i++) out[i] = out[i]! * s; return out;
}
