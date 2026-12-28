// Âm thanh của thú cưng. Giọng mèo và chó lấy từ mẫu thu thật CC0 (xem takes.ts, nguồn ở THIRD_PARTY_NOTICES.md); gừ, thở và ngáy cũng vậy.
// Umbra (giọt nhớt sống: giọng bé tối và tròn, bọt, giọt "bloop", màng dính kéo căng), tiếng chân, lông thì tổng hợp bằng công thức. Chưa có mẫu thì giọng cũng tự tổng hợp: dây thanh rung, khoang miệng mở khép dần, hơi thở.
// Tính theo từng lát nhỏ (`voiceSteps`) nên chuẩn bị tiếng không bao giờ làm khựng hình.
import { playTake, takeMouth, takeSec, type TakeBank } from "./takes";
import { POUNCE_AT, VENOM_BREATH, VENOM_SWAY, WHIM_SEC, type SymbiKind } from "./types";

export const VOICE_RATE = 32_000;
/** tap…leap: đáp lại chuột; huff: bực vì bị bấm dồn; perk: đáp vui khi đang quấn chủ; tired: thở dốc sau khi chạy mệt; còn lại: việc tự làm lúc rảnh.
 *  Ít loại thôi: đi, chạy, tỉnh dậy, rình, buông chuột đều im. */
export const VOICES = ["tap", "grip", "call", "content", "daze", "rest", "coil", "charge", "leap", "huff", "perk", "groom", "stretch", "pounce", "sniff", "nuzzle", "yawn", "tired"] as const;
export type Voice = (typeof VOICES)[number];
/** Tiếng nền: vòng lặp liền không mối nối, kêu suốt lúc được vuốt (content), lúc ngủ (rest), lúc lăn (coil). Mỗi lúc chỉ một tiếng nền. */
export const BEDS: ReadonlySet<Voice> = new Set<Voice>(["content", "rest", "coil"]);
type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
/** lời nhắn cho loa: kêu, kêu khẽ (đang mệt), tắt dần tiếng đang phát vì hành động gây ra nó đã dừng; coil:0…9: đang lăn nhanh cỡ nào;
 *  mute: im hẳn kể cả tiếng gió (chủ đang gõ chữ); wake: chưa kêu gì, chỉ đánh thức thiết bị âm thanh. Tiếng nền nhắc lại lần nữa là gia hạn. */
export type Cue = Voice | `${Voice}:soft` | `${Voice}:stop` | `coil:${Digit}` | "mute" | "unmute" | "wake";
/** vòng lăn được dựng ở chừng này vòng/giây; nhanh chậm hơn thì kéo theo */
export const ROLL_RATE = 2;
/** tốc độ lăn (vòng/giây) ↔ số trong lời nhắn */
export const rollCue = (spin: number): Cue => `coil:${Math.min(9, Math.round(Math.abs(spin) * 2.5)) as Digit}`, rollSpeed = (n: number): number => n / 2.5;
/** Hình chạm vào chỗ bấm (tap) và chạm đất khi vồ (pounce) sau chừng này ms kể từ khung bắt đầu cử động. Tiếng vồ đợi đúng mốc đó ngay trong mẫu;
 *  tiếng vỗ chạm ngay từ đầu mẫu (TOUCH), loa hẹn lùi phần còn thiếu sau khi trừ độ trễ sẵn có của nó (xem player.ts). */
export const CONTACT_MS: Record<"tap" | "pounce", Record<SymbiKind, number>> = { tap: { cat: 70, dog: 70, venom: 67 }, pounce: { cat: 420, dog: 365, venom: 67 } };
/** tiếng chỉ có ở chế độ "Đầy đủ" */
export const VOICE_FULL_ONLY: ReadonlySet<Cue> = new Set<Cue>(["coil", "charge", "perk", "groom", "stretch", "sniff", "yawn", "tired"]);
/** khoảng cách tối thiểu giữa hai lần phát cùng một tiếng (ms) */
export const VOICE_GAP: Record<Voice, number> = {
  tap: 70, grip: 400, call: 700, content: 0, daze: 2500, rest: 0, coil: 0, charge: 900, leap: 500, huff: 7500, perk: 5000,
  groom: 15_000, stretch: 20_000, pounce: 60_000, sniff: 15_000, nuzzle: 8000, yawn: 20_000, tired: 12_000,
};
/** số biến thể: tiếng hay nghe thì nhiều, tiếng hiếm thì ít cho nhẹ bộ nhớ */
export const VOICE_VARIANTS: Record<Voice, number> = {
  tap: 5, grip: 4, call: 5, content: 1, daze: 2, rest: 1, coil: 1, charge: 2, leap: 2, huff: 4, perk: 4, groom: 2, stretch: 1, pounce: 3, sniff: 2, nuzzle: 2, yawn: 1, tired: 1,
};

/** Umbra hiện một mình trên màn hình nhiều giờ nên tiếng một lần nào cũng có ít nhất ba kiểu */
const VENOM_VARIANTS: Partial<Record<Voice, number>> = { grip: 4, daze: 3, charge: 3, leap: 4, groom: 3, stretch: 3, pounce: 4, sniff: 3, nuzzle: 3, yawn: 3, tired: 3 };
export const variantsOf = (kind: SymbiKind, voice: Voice): number => (kind === "venom" ? VENOM_VARIANTS[voice] : undefined) ?? VOICE_VARIANTS[voice];

/** tiếng vuốt chuột: dải tần của tiếng gió theo tốc độ, độ gọn của dải, độ lớn. Phát liên tục bằng bộ lọc sống nên bám tay tức thì. */
export const GLIDE: Record<SymbiKind, { low: number; high: number; q: number; gain: number }> = {
  venom: { low: 380, high: 1150, q: 1.1, gain: 0.36 }, cat: { low: 900, high: 2300, q: 0.9, gain: 0.36 }, dog: { low: 460, high: 1250, q: 0.8, gain: 0.36 },
};
/** px/giây: dưới `from` thì im, tới `full` là lớn nhất */
export const GLIDE_SPEED = { from: 700, full: 4200 } as const;
/** tốc độ chuột → 0..1; chậm thì rất khẽ, vung nhanh mới nghe rõ */
export const glideAmount = (speed: number): number => Math.min(1, Math.max(0, (speed - GLIDE_SPEED.from) / (GLIDE_SPEED.full - GLIDE_SPEED.from))) ** 1.25;

const TAU = Math.PI * 2, R = VOICE_RATE;
type Durs = Record<Voice, number>;
type Line = (u: number) => number;
const DUR: Record<SymbiKind, Durs> = {
  cat: { tap: 0.13, grip: 0.5, call: 0.88, content: 5.2, daze: 1.72, rest: 6.4, coil: 2, charge: 1.1, leap: 0.64, huff: 0.42, perk: 0.34, groom: 2.3, stretch: 1.25, pounce: 0.68, sniff: 1.2, nuzzle: 0.6, yawn: 1.38, tired: 1.7 },
  dog: { tap: 0.14, grip: 0.6, call: 0.7, content: 4.4, daze: 1.8, rest: 6.4, coil: 2, charge: 1.1, leap: 0.7, huff: 0.4, perk: 0.36, groom: 2.05, stretch: 1.3, pounce: 0.74, sniff: 1.65, nuzzle: 1.05, yawn: 1.35, tired: 1.6 },
  venom: { tap: 0.17, grip: 0.55, call: 0.95, content: (4 * TAU) / VENOM_SWAY, daze: 2.25, rest: (2 * TAU) / VENOM_BREATH, coil: 2, charge: 1.15, leap: 0.6, huff: 0.5, perk: 0.62, groom: 2.2, stretch: 1.3, pounce: 0.8, sniff: 0.95, nuzzle: 1.3, yawn: 1.45, tired: 1.9 },
};
/** Độ lớn mà tai nghe được: tiếng một lần tính ở khoảng to nhất, tiếng nền tính trung bình cả vòng. Tiếng gọi nổi nhất, rồi tiếng vỗ, tiếng nền nằm
 *  dưới tiếng vỗ, việc làm lúc rảnh chỉ thoảng qua. */
const LOUD: Durs = { tap: 0.075, grip: 0.045, call: 0.17, content: 0.04, daze: 0.08, rest: 0.024, coil: 0.03, charge: 0.028, leap: 0.05, huff: 0.08, perk: 0.08, groom: 0.016, stretch: 0.022, pounce: 0.044, sniff: 0.02, nuzzle: 0.04, yawn: 0.03, tired: 0.026 };
/** mèo và chó chỉnh riêng theo số đo tiếng mẫu: tiếng ngủ khẽ và sạch, tiếng meo bớt gắt. Lệch Umbra dưới 3 dB, riêng tiếng ngủ khẽ hơn tới 5 dB */
const TRIM: Partial<Record<SymbiKind, Partial<Durs>>> = { cat: { tap: 0.056, call: 0.138, rest: 0.0188, huff: 0.064 }, dog: { tap: 0.056, rest: 0.0176, content: 0.036 } };
/** Mọi tiếng cùng vang trong một căn phòng nhỏ: giọng tổng hợp nhiều hơn, tiếng chạm vừa phải, bản thu đã có sẵn chút vang thì chỉ điểm thêm */
const ROOM = { voice: 1, touch: 0.7, take: 0.4 } as const, SPOKEN: ReadonlySet<Voice> = new Set<Voice>(["call", "daze", "huff", "perk", "stretch", "nuzzle", "yawn"]);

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
interface Kit { v: number; d: number; tune: number; rnd: Rnd; /** mẫu thu theo tên, null khi chưa nạp */ take: (name: string, speed?: number) => Line | null; /** vòng lặp thu sẵn */ loop: (name: string) => Line | null }
type Say = (t: number, u: number) => number;
type Book = Record<Voice, (k: Kit) => Say>;

/** Bàn chân chạm xuống: đệm thịt "bịch" (thân trầm tắt nhanh) cùng tiếng lông và da áp xuống; claws: móng khẽ lách cách */
function pat(k: Kit, body: number, soft: number, claws = 0) {
  const lp = lowpass(), tick = reso(), f = body * k.tune;
  return (t: number, at: number, w = 1) => { const q = t - at; if (q < 0 || q > 0.3) return 0; return w * (lp(k.rnd(), soft) * 3.6 * knock(q, 0, 85, 0.0025) + Math.sin(TAU * (f * q + f * 0.012 * (1 - Math.exp(-q * 60)))) * knock(q, 0, 46, 0.003) * 0.5 + (claws ? tick(k.rnd(), 3100 * k.tune, 1500) * claws * (knock(q, 0.004, 420, 0.0006) + 0.6 * knock(q, 0.019, 480, 0.0006)) : 0)); };
}
/** Đệm chân mèo, chó chạm: "bộp" mềm và nhẹ, ba dải nhiễu tắt nhanh (thịt đệm, lông, da), không có tiếng đấm trầm. f: tần số của đệm thịt */
function bop(k: Kit, f: number) {
  const a = reso(), b = reso(), c = reso(), top = lowpass(), g = f * k.tune;
  return (t: number, at: number, w = 1) => { const q = t - at; if (q < 0 || q > 0.22) return 0; const z = k.rnd(); return w * top((a(z, g, g * 0.9) * 2.1 + Math.sin(TAU * g * q * (1 - q)) * 0.3) * knock(q, 0, 40, 0.004) + b(z, g * 2.7, g * 2) * 1.5 * knock(q, 0, 52, 0.003) + c(z, g * 7.2, g * 5) * 0.95 * knock(q, 0, 64, 0.002), 5200); };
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

/** Gừ gừ của mèo, tổng hợp (khi thiếu bản thu): 25–28 nhịp mỗi giây, một hơi dài đúng `len` giây để vòng lặp khép tròn. Mỗi nhịp thanh môn hé rồi sập (một mạnh, một nhẹ), đẩy một luồng hơi rối và làm ngực rung theo;
 *  mỗi nhịp lệch nhau chút về độ dài, độ mạnh và âm sắc nên không ra tiếng máy. Hít vào nhanh, sáng, nhẹ; thở ra chậm, trầm, đầy; giữa hai hơi hụt một thoáng. */
function purr(k: Kit, len: number): Line {
  const inn = 27.4, outn = 25.4, from = 0.5, a = reso(), b = reso(), c = reso(), e = reso(), air = lowpass(), top = lowpass();
  let p = 0.9, mul = 1, amp = 1, second = 0.4, hue = 1, hueTo = 1, sm = 0, turn = 0.46, cyc = from, side = from < turn ? 1 : 0, bright = side, rate: number = side ? inn : outn;
  return () => {
    cyc += 1 / (len * R); if (cyc >= 1) { cyc -= 1; turn = 0.46 + 0.03 * k.rnd(); }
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
/** thân lông cuộn tròn lăn đi: lông miết liền, mỗi vòng đầy lên một lượt (vòng nào cũng hơi khác), lưng chạm khẽ ở đáy vòng */
function tumble(k: Kit, f: number, low: number): Say { const a = rub(k), lp = lowpass(), fur = [1, 0.86, 0.94, 0.8], p = pat(k, low, 480); return (t) => { const c = t * ROLL_RATE, i = Math.floor(c) % fur.length, u = c % 1, full = 0.5 - 0.5 * Math.cos(TAU * u); return (a(f * (0.85 + 0.35 * full), f) + lp(k.rnd(), 420) * 0.8) * (0.34 + 0.66 * full * fur[i]!) + p(u / ROLL_RATE, 0.02, 0.16); }; }
/** lưỡi rung "rrr" của mèo khi chào: giọng ngân bị ngắt đều khoảng 24 lần mỗi giây */
const trill = (t: number, rate: number, deep: number) => 1 - deep * (0.5 - 0.5 * Math.cos(TAU * rate * t)) ** 1.5;

/** mèo bật lên rồi đáp ở giây `land` */
function spring(k: Kit, land: number, chirp: boolean): Say { const a = rub(k), p = [bop(k, 330), bop(k, 370), bop(k, 300)], kick = bop(k, 310), m = sing(k.rnd, 0.13, (q) => lerp(620, 760, q) * k.tune, () => miu(700, 1900, 3500, -7), { air: () => 0.1 }); return (t) => kick(t, 0, 0.35) + a(700 + 1200 * Math.sin(Math.PI * Math.min(1, t / land)), 1000) * puff(t, 0, land, 0.8) * 0.8 + p[0]!(t, land) + p[1]!(t, land + 0.028, 0.7) + p[2]!(t, land + 0.1, 0.6) + (chirp ? m(t - land - 0.06) * 0.3 * env(t - land - 0.06, 0.13, 0.03, 0.06) : 0); }
const miu = (a: number, i: number, b: number, tilt: number) => M([a, i, b, 5400], [1, 0.8, 0.3, 0.1], tilt);
const CAT: Book = {
  tap: (k) => { const w = rub(k), p = bop(k, 340), q = bop(k, 400); return (t) => w(2100 - 6000 * t, 1200) * 0.22 * puff(t, 0.008, 0.085, 0.6) + p(t, TOUCH) + q(t, TOUCH + 0.018 + 0.005 * k.v, 0.22 + 0.07 * k.v); },
  // móng cào thảm: bốn nhịp, sợi vải bật lách tách
  grip: (k) => { const a = rub(k), lp = lowpass(); let grain = 0, g = 0; return (t, u) => { if (k.rnd() > 0.988) grain = 0.6 + 0.4 * k.rnd(); grain *= 0.994; g += 0.08 * (grain - g); const s = [0, 0.12, 0.24, 0.36].reduce((x, q) => x + puff(t, q, 0.13, 0.7), 0); return (a(lerp(1400, 2100, (t * 8.3) % 1) * k.tune, 1500) * (0.25 + 1.6 * g) + lp(k.rnd(), 420) * 0.5) * s * (1 - 0.35 * u); }; },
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
  // được vuốt: gừ liền một mạch
  content: (k) => k.loop("purr") ?? purr(k, 1.3),
  // quay tít hai vòng, ngã "bịch", rồi một tiếng meo lảo đảo
  daze: (k) => {
    const eek = k.take("mew-4", 1.06), w = twirl(k, 0.98, 900), a = pat(k, 135, 800), b = pat(k, 165, 900), m = k.take("mew-3", 0.9) ?? sing(k.rnd, 0.46, (q, s) => path(q, 0, 700, 0.3, 800, 1, 520) * k.tune * (1 + 0.035 * Math.sin(TAU * 6.5 * s)), (q) => miu(path(q, 0, 480, 0.4, 1050, 1, 520), path(q, 0, 2100, 0.4, 1900, 1, 1100), 3600, -6), { air: () => 0.07 });
    return (t) => (eek ? eek(t) * 0.42 : 0) + w(t) * 0.75 + a(t, 0.97, 1.7) + b(t, 1.05, 0.75) + m(t - 1.22) * 0.36 * env(t - 1.22, 0.46, 0.06, 0.22);
  },
  // ngủ cuộn tròn: gừ chậm lẫn hơi thở đều
  rest: (k) => { const real = k.loop("sleep"); if (real) return real; const b = breath(k), p = purr(k, 1.6); return (t) => b(620, 1250, 0.45) * 0.5 * (0.6 * puff(t % 3.2, 0, 1.3) + puff(t % 3.2, 1.45, 1.6, 0.7)) + p(t); },
  // cuộn người lăn: lông miết liền mạch, mỗi vòng một lượt đầy
  coil: (k) => tumble(k, 1050, 190),
  // thu mình lắc mông: lông xột xoạt theo nhịp lắc, gấp dần
  charge: (k) => { const a = rub(k), lp = lowpass(); let ph = 0.22; return (t, u) => { ph += lerp(4.4, 6.4, u) / R; return (a(1050 + 300 * Math.sin(TAU * ph * 0.5), 900) + lp(k.rnd(), 300) * 0.5) * Math.sin(Math.PI * ph) ** 4 * lerp(0.5, 1, u) * env(t, k.d, 0.015, 0.15); }; },
  // bực: khè ngắn, hoặc "mrào" trầm, cụt
  huff: (k) => {
    const real = k.v < 3 ? k.take(`hiss-${k.v + 1}`) : null; if (real) return real;
    if (k.v % 2 === 0) { const a = reso(), b = reso(), c = reso(), lp = lowpass(); return (t) => { const x = k.rnd(); return (a(x, lerp(2300, 1900, t / 0.4), 1500) + b(x, 3900, 1900) * 0.8 + c(x, 6300, 2600) * 0.4 + lp(x, 500) * 0.35) * smooth(0, 0.018, t) * Math.exp(-t * 6.5) * smooth(0, 0.12, k.d - t); }; }
    const m = sing(k.rnd, 0.36, (q) => path(q, 0, 480, 0.22, 590, 1, 370), (q) => miu(path(q, 0, 420, 0.35, 1000, 1, 520), path(q, 0, 1500, 0.35, 1750, 1, 1050), 3300, -4.5), { rough: (q) => 0.35 * smooth(0.1, 0.4, q), air: () => 0.08, wild: () => 0.006 }); const e = slow((t) => path(t / 0.36, 0, 0.3, 0.25, 1, 0.6, 0.8, 1, 0.2) * env(t, 0.36, 0.03, 0.14)); return (t) => m(t) * e(t);
  },
  // "brrp!" vút lên: đáp lời
  perk: (k) => { const real = k.take(`mew-${k.v + 1}`); if (real) return real; const s = 0.25, m = sing(k.rnd, s, (q) => path(q, 0, 480, 0.55, 640, 1, 920) * k.tune, (q) => miu(lerp(520, 1050, q), lerp(1500, 2400, q), 3700, -5), { air: () => 0.05 }); return (t) => m(t) * trill(t, 27, 0.75 * smooth(0.2, 0.12, t)) * env(t, s, 0.03, 0.08); },
  // liếm chân ba lượt đúng nhịp đầu gật (0,483 giây): lưỡi ráp miết theo lông, lượt cuối chép khẽ; rồi vuốt chân qua mặt hai lượt
  groom: (k) => { const a = rub(k), b = reso(), c = rub(k), g = [1, 0.8 + 0.15 * k.rnd(), 0.9 + 0.1 * k.rnd()], w = bubbles(k, [[0.33, 950, 0.2], [1.29, 900 + 200 * k.rnd(), 0.4], [1.302, 1500, 0.22]]); return (t) => { let s = 0, q = 0; for (let i = 0; i < 3; i++) { const from = 0.483 * i, e = puff(t, from, 0.31, 0.6) * g[i]!; if (e > s) { s = e; q = (t - from) / 0.31; } } const rasp = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * 78 * t + 2 * Math.sin(TAU * 9 * t))) ** 2; return (a(lerp(1500, 2500, q) * k.tune, 1500) * rasp + b(k.rnd(), 800, 600) * 0.3) * s + w(t) * 0.6 + c(780, 700) * 0.7 * (puff(t, 1.32, 0.32) + puff(t, 1.79, 0.38)); }; },
  // vươn vai: "ưm~" kéo dài (tiếng meo khẽ hát chậm, ngậm miệng) lẫn hơi thở
  stretch: (k) => { const b = breath(k), dim = lowpass(), real = k.take("mew-2", 0.72), m = real ?? sing(k.rnd, 0.6, (q) => path(q, 0, 420, 0.5, 520, 1, 390), (q) => miu(path(q, 0, 480, 0.45, 900, 1, 500), 1800, 3500, -6), { air: () => 0.2 }); return (t) => dim(m(t), 2000) * 0.55 * env(t, 0.62, 0.02, 0.22) + b(700, 1700, 0.7) * 0.5 * puff(t, 0.3, 0.8, 0.8); },
  // vồ, hoặc thả tay sau khi thu mình: lao vút, bốn chân chạm đất
  leap: (k) => spring(k, 0.4, false),
  pounce: (k) => spring(k, CONTACT_MS.pounce.cat / 1000, k.v === 1),
  // khịt mũi nhè nhẹ, ngắt quãng không đều
  sniff: (k) => { const b = breath(k), at = k.v === 0 ? [0, 0.314, 0.628, 0.942] : [0, 0.314, 0.942]; return (t) => { let e = 0, o = 0; for (const q of at) { e += puff(t, q, 0.13, 0.8); o += puff(t, q + 0.125, 0.1); } return b(1500 * k.tune, 3000, 0.9) * (e + o * 0.3); }; },
  // cọ vào người: "mrrr?" khẽ, tiếng gừ nền theo sau (xem cues.ts)
  nuzzle: (k) => { const real = k.take(k.v ? "mew-2" : "mew-1", 0.94), dim = lowpass(); if (real) return (t) => dim(real(t), 1900); const m = sing(k.rnd, 0.36, (q) => (k.v ? path(q, 0, 560, 0.5, 700, 1, 590) : path(q, 0, 470, 0.6, 590, 1, 760)), (q) => miu(lerp(480, 820, q), lerp(1400, 2100, q), 3500, -7), { air: () => 0.05 }); return (t) => m(t) * trill(t, 25, 0.72) * env(t, 0.36, 0.05, 0.12); },
  // ngáp: hít sâu, há to nhiều hơi, cuối chép miệng
  yawn: (k) => { const real = k.take("yawn-1"); if (real) return real; const b = breath(k), m = sing(k.rnd, 0.75, (q) => path(q, 0, 700, 0.3, 780, 1, 400), (q) => miu(path(q, 0, 800, 0.4, 1200, 1, 560), path(q, 0, 2300, 0.4, 1950, 1, 1150), 3700, -7), { air: () => 0.25 }), w = bubbles(k, [[1.3, 1050, 0.35], [1.315, 1700, 0.18]]); return (t) => b(900, 2100, 0.9) * (0.7 * puff(t, 0, 0.55) + 0.55 * puff(t, 0.45, 0.75)) + m(t - 0.4) * 0.42 * env(t - 0.4, 0.75, 0.2, 0.4) + w(t); },
  // chạy mệt: thở gấp qua mũi, chậm dần
  tired: (k) => { const b = breath(k); return (t) => { let i = 0, o = 0; for (const [q, g] of [[0, 1], [0.5, 0.85], [1.04, 0.65]] as const) { i += puff(t, q, 0.2, 0.6) * g; o += puff(t, q + 0.19, 0.32, 0.7) * g; } return b(i > o ? 1150 : 820, i > o ? 2500 : 1750, 0.7) * (0.6 * i + o); }; },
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
function pants(k: Kit, at: readonly number[], loud: (i: number) => number): Line | null {
  const all = at.map((_, i) => k.take(`pant-${1 + (i % 4)}`, 1 + 0.03 * k.rnd())), b = breath(k); if (all.some((x) => !x)) return null;
  return (t) => { let y = 0, h = 0; for (let i = 0; i < at.length; i++) { const q = t - at[i]!; if (q < 0 || q > 0.3) continue; y += all[i]!(q) * loud(i); h += puff(q, 0.15, 0.11) * loud(i); } return y + b(1250 * k.tune, 2700, 0.8) * h * 0.32; };
}
/** chó phóng lên rồi đáp ở giây `land`, có khi kèm một tiếng "rúp" */
function bound(k: Kit, land: number, woof: boolean): Say { const a = rub(k), p = [bop(k, 250), bop(k, 280), bop(k, 230)], kick = bop(k, 240), w = k.take("bark-5", 0.95) ?? bark(k, 0.13, 300, 460); return (t) => kick(t, 0, 0.45) + a(480 + 800 * Math.sin(Math.PI * Math.min(1, t / land)), 760) * puff(t, 0, land, 0.8) * 0.8 + p[0]!(t, land) + p[1]!(t, land + 0.034, 0.8) + p[2]!(t, land + 0.12, 0.7) + (woof ? w(t - land - 0.13) * 0.35 : 0); }
/** "gâu gâu": mỗi biến thể ghép hai tiếng sủa khác nhau, tiếng sau nhanh hơn chừng này */
const BARKS: readonly (readonly [string, string, number])[] = [["bark-1", "bark-2", 1], ["bark-3", "bark-4", 1.05], ["bark-5", "bark-1", 0.96], ["bark-2", "bark-3", 1], ["bark-4", "bark-5", 1.08]];
const DOG: Book = {
  tap: (k) => { const w = rub(k), p = bop(k, 280), q = bop(k, 330); return (t) => w(1600 - 4600 * t, 900) * 0.22 * puff(t, 0.008, 0.095, 0.6) + p(t, TOUCH, 1 - 0.06 * k.v) + (k.v % 2 ? q(t, TOUCH + 0.024, 0.28) : q(t, TOUCH + 0.012 + 0.004 * k.v, 0.12)); },
  // giằng đồ chơi: gừ đùa, từng nhịp giật
  grip: (k) => { const g = grr(k, k.d, 190, 260, 210); return (t) => g(t) * (0.72 + 0.28 * Math.sin(TAU * 7.5 * t - 1)) * env(t, k.d, 0.015, 0.18); },
  // "gâu gâu": hai tiếng khớp hai nhịp há miệng; biến thể trầm rồi cao, nhí nhảnh, và trầm chắc
  call: (k) => { const two = BARKS[k.v]!, x = k.take(two[0]), y = k.take(two[1], two[2]); if (x && y) return (t) => x(t) + y(t - 0.38) * 0.92; const s = [[0.16, 430, 700, 0.17, 410, 650, 0.9], [0.17, 360, 580, 0.15, 450, 760, 0.95], [0.13, 500, 830, 0.15, 520, 880, 1], [0.18, 390, 640, 0.19, 360, 590, 0.85], [0.14, 460, 720, 0.18, 400, 700, 0.95]][k.v]! as [number, number, number, number, number, number, number], a = bark(k, s[0], s[1], s[2]), b = bark(k, s[3], s[4], s[5]); return (t) => a(t) + b(t - 0.38) * s[6]; },
  // thở hồng hộc vui, liền một mạch
  content: (k) => { const real = k.loop("pant"); if (real) return real; const b = breath(k), g = throat(k.rnd, 60, () => 210, () => M([700, 1500, 2600, 3800], [1, 0.4, 0.2, 0.1], 0), { jit: 0.06, shim: 0.4 }); let ph = 0; return (t) => { ph += (4.1 + 0.5 * Math.sin(TAU * 0.6 * t)) / R; const c = ph % 1, out = c < 0.54, e = out ? puff(c, 0, 0.54, 0.7) : puff(c, 0.54, 0.46) * 0.5; return (out ? b(760, 1650, 0.85) + g(t) * 0.05 : b(1150, 2500, 0.8)) * e; }; },
  daze: (k) => { const eek = k.take("yap-1", 1.04), w = twirl(k, 0.98, 640), a = pat(k, 105, 620, 0.4), b = pat(k, 130, 700, 0.5), m = k.take("whine-2", 0.95) ?? whine(k, 0.5, (q, s) => path(q, 0, 560, 0.35, 800, 1, 450) * k.tune * (1 + 0.04 * Math.sin(TAU * 6 * s)), 0.06); return (t) => (eek ? eek(t) * 0.4 : 0) + w(t) * 0.85 + a(t, 0.97, 1.8) + b(t, 1.06, 0.8) + m(t - 1.24) * 0.32 * env(t - 1.24, 0.5, 0.07, 0.24); },
  // ngủ: thở sâu và đều, hơi vào ngáy khe khẽ
  rest: (k) => { const real = k.loop("sleep"); if (real) return real; const b = breath(k), g = throat(k.rnd, 60, () => 92, () => M([330, 760, 1500, 2600], [1, 0.4, 0.1, 0.03], 0), { jit: 0.08, shim: 0.4, air: () => 0.2 }); return (t) => { const c = t % 3.2, i = puff(c, 0, 1.35, 0.9), o = puff(c, 1.5, 1.6, 0.6); return b(lerp(720, 520, c / 3.2), lerp(1600, 1050, c / 3.2), 0.5) * (0.5 * i + o) + g(t) * 0.12 * i ** 2; }; },
  coil: (k) => tumble(k, 760, 145),
  // nôn nóng: "ưm… ư ử" hai hơi, hơi sau cao dần và run lên, xin được phóng đi
  charge: (k) => { const x = k.take(k.v ? "whine-2" : "whine-1", 0.92), y = k.take(k.v ? "whine-4" : "whine-3"); if (x && y) return (t) => x(t) * 0.5 + y(t - 0.4) * env(t - 0.4, 0.68, 0.02, 0.1); const n = whine(k, 0.28, (q) => path(q, 0, 500, 0.5, 610, 1, 520)), m = whine(k, 0.6, (q, s) => path(q, 0, 540, 0.35, 660, 0.8, 850, 1, 760) * (1 + 0.014 * Math.sin(TAU * 8 * s) * q)); return (t) => n(t) * 0.55 * env(t, 0.28, 0.07, 0.12) + m(t - 0.38) * (0.8 + 0.2 * Math.sin(TAU * 8 * t) * smooth(0.5, 0.8, t)) * env(t - 0.38, 0.6, 0.13, 0.22); },
  // bực: "gừ" cụt, hoặc "ụp" ngậm miệng
  huff: (k) => { const real = k.v === 3 ? k.take("bark-4", 0.74) : null; if (real) return real; if (k.v % 2 === 0) { const g = k.v ? grr(k, 0.4, 270, 240, 180, 0.7) : grr(k, 0.4, 210, 290, 200, 0.5); return (t) => g(t) * path(t / 0.4, 0, 0.5, 0.3, 1, 0.7, 0.85, 1, 0.3) * env(t, 0.4, 0.035, 0.15); } const shut = k.take("bark-2", 0.8), mute = lowpass(); if (shut) return (t) => mute(shut(t), 1400) * 1.6; const lp = lowpass(), g = sing(k.rnd, 0.17, (q) => path(q, 0, 230, 0.3, 330, 1, 190), (q) => M([lerp(430, 520, q), 1050, 2300, 3600], [1, 0.3, 0.1, 0.04], -6), { rough: () => 0.45, air: () => 0.3, wild: () => 0.02 }); const e = slow((t) => path(t / 0.17, 0, 0.8, 0.25, 1, 1, 0)); return (t) => (g(t) * e(t) + lp(k.rnd(), 520) * 1.8 * knock(t, 0, 42, 0.006)) * smooth(0, 0.012, t); },
  // "ẳng!" mừng
  perk: (k) => { const real = k.v === 3 ? k.take("bark-5", 1.28) : k.take(`yap-${k.v + 1}`); if (real) return real; const y = (low: number, top: number, len: number) => { const x = sing(k.rnd, len, (q) => path(q, 0, low, 0.4, top, 1, low * 1.05), (q) => M([path(q, 0, 620, 0.4, 1250, 1, 700), 2100, 3500, 5200], [1, 0.6, 0.25, 0.1], -4, [360, 480, 800, 1200]), { air: (q) => 0.3 * Math.exp(-q * 6) + 0.05, wild: () => 0.006 }); return (t: number) => (t < 0 || t > len ? 0 : x(t) * env(t, len, 0.012, 0.06)); }, a = y(620 * k.tune, 980 * k.tune, 0.115), b = y(700, 1100, 0.1); return (t) => a(t) + (k.v >= 2 ? b(t - 0.17 + 0.03 * (k.v - 2)) * 0.8 : 0); },
  // chân sau gãi tai: phành phạch đều và nhanh, móng cào lông
  groom: (k) => { const lp = lowpass(), a = rub(k), p = pat(k, 120, 480); let was = 1, amp = 1, f = 1; return (t, u) => { const c = ((t + 0.18) * 7.003) % 1, e = env(t, k.d, 0.012, 0.3) * amp; if (c < was) { amp = 0.78 + 0.22 * k.rnd(); f = 1 + 0.12 * k.rnd(); } was = c; return (a(lerp(1100, 1700, c) * f, 1200) * puff(c, 0, 0.6, 0.6) * 0.9 + lp(k.rnd(), 520) * 1.8 * Math.min(1, c * 28) * Math.exp(-c * 9) + p(c / 7, 0, 0.3)) * e * (0.85 + 0.15 * Math.sin(9 * u)); }; },
  // chúi người mời chơi: rên vươn vai, rồi nhún hai cái kèm "rúp, rúp" nho nhỏ đúng lúc thân chạm đáy
  stretch: (k) => { const b = breath(k), m = whine(k, 0.45, (q) => path(q, 0, 520, 0.55, 720, 1, 480), 0.12), w = [k.take("bark-5", 0.88) ?? bark(k, 0.1, 520, 760), k.take("bark-4", 0.92) ?? bark(k, 0.11, 560, 840)], p = [bop(k, 280), bop(k, 260)]; return (t) => m(t) * 0.6 * env(t, 0.45, 0.04, 0.2) + b(620, 1400, 0.7) * 0.5 * puff(t, 0.18, 0.3) + w[0]!(t - 0.58) * 0.5 + w[1]!(t - 0.93) * 0.6 + p[0]!(t, 0.62, 0.5) + p[1]!(t, 0.97, 0.5); },
  leap: (k) => bound(k, 0.4, k.v === 1),
  pounce: (k) => bound(k, CONTACT_MS.pounce.dog / 1000, k.v === 1),
  // đánh hơi: chuỗi khịt hơn bốn nhịp mỗi giây, khớp nhịp mũi dí xuống, rồi một hơi phì
  sniff: (k) => {
    const b = breath(k), at = k.v === 0 ? [0, 0.233, 0.466, 0.7, 0.932] : [0, 0.233, 0.466, 0.932], nose = at.map((_, i) => k.take(i % 2 ? "sniff-2" : "sniff-1", 1 + 0.06 * k.rnd())), long = k.take("sniff-3", 1.05);
    if (long && nose.every((x) => x)) return (t) => { let y = long(t - 1.14) * 0.8; for (let i = 0; i < at.length; i++) y += nose[i]!(t - at[i]!) * (0.75 + 0.25 * Math.cos(2.4 * i)); return y; };
    return (t) => { let e = 0, o = 0; for (const q of at) { e += puff(t, q, 0.105, 0.75); o += puff(t, q + 0.095, 0.07); } return b(1050 * k.tune, 2500, 0.8) * (e + o * 0.35) + b(620, 1300, 0.4) * 0.5 * puff(t, 1.13, 0.26, 0.6); };
  },
  // dụi đầu: "ư… hừ" ấm trong mũi
  nuzzle: (k) => { const b = breath(k), m = k.take(k.v ? "whine-4" : "whine-3", k.v ? 0.92 : 0.86) ?? whine(k, 0.5, (q) => (k.v ? path(q, 0, 480, 0.4, 640, 1, 430) : path(q, 0, 430, 0.55, 600, 1, 520)), 0.07); return (t) => m(t) * 0.8 * env(t, 0.5, 0.025, 0.2) + b(680, 1500, 0.6) * 0.8 * puff(t, 0.5, 0.5, 0.6); },
  yawn: (k) => { const b = breath(k), m = sing(k.rnd, 0.8, (q) => path(q, 0, 400, 0.4, 560, 0.7, 660, 0.88, 1150, 1, 980), (q) => M([path(q, 0, 600, 0.4, 1080, 1, 760), path(q, 0, 1300, 0.4, 1750, 1, 1650), 3000, 4500], [1, 0.4, 0.14, 0.05], -8, [320, 420, 640, 950]), { air: (q) => 0.4 * (1 - q) + 0.04 }); const e = slow((t) => path(t / 0.8, 0, 0.3, 0.5, 0.7, 0.86, 1, 1, 0.3) * env(t, 0.8, 0.16, 0.12)); return (t) => b(820, 1900, 0.8) * 0.8 * puff(t, 0, 0.5, 0.4) + m(t - 0.28) * e(t - 0.28); },
  // chạy mệt: hồng hộc gấp rồi thưa, cuối cùng phì một hơi dài
  tired: (k) => { const b = breath(k), real = pants(k, [0, 0.23, 0.47, 0.73], (i) => 1 - 0.09 * i); if (real) return (t) => real(t) + b(600, 1350, 0.5) * puff(t, 1.05, 0.5, 0.6) * 0.8; return (t) => { let i = 0, o = 0; for (const [q, g] of [[0, 1], [0.23, 0.95], [0.47, 0.85], [0.73, 0.75]] as const) { o += puff(t, q, 0.13, 0.7) * g; i += puff(t, q + 0.12, 0.11) * 0.5 * g; } const e = puff(t, 1.05, 0.5, 0.6); return o + i > e ? b(o > i ? 760 : 1150, o > i ? 1650 : 2500, 0.85) * (o + i) : b(600, 1350, 0.5) * e * 0.9; }; },
};

/** Umbra: một giọt nhớt đen sống. Mọi tiếng đều từ ba chất: giọng bé, tối và tròn (imp); da nhớt ướt (bọt, giọt "bloop", vệt trượt);
 *  màng dính kéo căng (creak). Cuối cùng tất cả đi qua một bộ lọc mềm ở DARK Hz (xem voiceSteps) nên không tiếng nào gắt.
 *  Giọng: dây thanh cao vừa, khoang miệng nhỏ và tối, cổ họng ướt lọc xọc rất khẽ; trill: lưỡi rung "rrr" (lần mỗi giây, độ sâu). open 0 = "ư" chúm môi, 1 = "a" há to */
function imp(k: Kit, sec: number, pitch: (u: number, s: number) => number, open: Line, o: { air?: number; wob?: number; trill?: readonly [rate: number, deep: number] } = {}): (t: number) => number {
  const wob = o.wob ?? 0.012, x = sing(k.rnd, sec, (q, s) => pitch(q, s) * k.tune * 0.88 * (1 + wob * Math.sin(TAU * 7.5 * s)), (q) => { const a = open(q); return M([lerp(500, 1020, a), lerp(1150, 1850, a), 2600, 3600], [1, 0.22 + 0.45 * a, 0.05 + 0.06 * a, 0.01], -7.8, [260, 380, 650, 950]); }, { air: () => o.air ?? 0.03, sway: 0.009 });
  const [rate, deep] = o.trill ?? [0, 0];
  const wet = (t: number) => x(t) * (1 + 0.11 * Math.sin(TAU * 23 * t + 2.4 * Math.sin(TAU * 5 * t)));
  return rate ? (t) => wet(t) * trill(t, rate, deep) : wet;
}
/** một âm tiết nũng nịu bắt đầu ở giây `at`: bật nhanh và tròn, nửa sau nhả dần */
function syl(k: Kit, len: number, pitch: Line, open: Line, o: { air?: number } = {}): (t: number, at: number) => number {
  const m = imp(k, len, pitch, open, o);
  return (t, at) => { const q = t - at; return q < 0 || q > len ? 0 : m(q) * smooth(0, 0.016, q) * smooth(0, len * 0.5, len - q); };
}
/** "bloop": một giọt nhớt đặc, cao độ trượt từ `from` tới `to` trong `len` giây; trượt lên là giọt vỡ, trượt xuống là giọt rơi */
function gloop(k: Kit, at: number, len: number, from: number, to: number): Line {
  return (t) => { const q = t - at; if (q < 0 || q > len) return 0; const ph = TAU * k.tune * (from * q + ((to - from) * q * q) / (2 * len)); return (Math.sin(ph) + 0.14 * Math.sin(2 * ph)) * smooth(0, 0.007, q) * (1 - q / len) ** 2; };
}
/** da nhớt trượt: nhiễu trầm lượn chậm, dính bết từng chỗ, lẫn bọt nhỏ */
function slime(k: Kit, n: number, sec: number, lo = 360, hi = 1100, amp = 0.55) {
  const a = reso(), b = reso(), w = bubbles(k, scatter(k, n, 0.02, sec * 0.92, lo, hi, amp)); let stick = 1, to = 1, g = 0;
  return (t: number, f: number) => { if (g++ % 480 === 0) to = 0.45 + 0.55 * k.rnd(); stick += (to - stick) * 0.004; const x = k.rnd(); return (a(x, f * (0.75 + 0.5 * stick), f * 0.4) * 1.6 + b(x, f * 1.9, f * 0.9) * 0.22) * (0.3 + 0.7 * stick) + w(t); };
}
/** kéo màng dính: từng thớ bật ra nối nhau, càng căng càng nhanh */
function creak(k: Kit, from: number, to: number) { const a = reso(), b = reso(); let p = 0, amp = 1, mul = 1; return (u: number) => { p += (lerp(from, to, u * u) * mul) / R; if (p >= 1) { p -= 1; amp = 0.7 + 0.3 * k.rnd(); mul = 1 + 0.25 * k.rnd(); } const x = Math.exp(-p * 9) * amp * (0.5 + 0.8 * k.rnd()); return a(x, lerp(340, 800, u) * k.tune, 160) * 1.7 + b(x, lerp(850, 1750, u) * k.tune, 420) * 0.55; }; }
/** cả thân quật tới, đập "bạch" ở giây `land` rồi nhớt văng và chảy xuống */
function lash(k: Kit, land: number): Say { const a = rub(k), c = reso(), h = pat(k, 96, 560), s = slime(k, 8, 0.4, 320, 1050, 0.5), g = gloop(k, land + 0.004, 0.11, 300, 130), w = bubbles(k, [[land + 0.002, 260, 1], [land + 0.03, 470, 0.6], [land + 0.065, 760, 0.4], [land + 0.12, 980, 0.25]]); return (t) => a(360 + 6200 * t, 800) * puff(t, -0.03, land + 0.05, 1.5) + c(k.rnd(), 1300 * k.tune, 1100) * 1.4 * knock(t, land, 130, 0.0015) + h(t, land, 0.9) + g(t) * 0.5 + w(t) + s(t, 420) * 0.45 * puff(t, land + 0.02, 0.42, 0.6); }
/** năm câu gọi, mỗi chỗ hụt tiếng là ranh giới hai âm tiết: "mi… yaa!", "nyu! nyu!", "wee-u… uí?", "pi pi yaaa!", "a-wuu~" */
const CALLS: readonly { pitch: readonly number[]; open: readonly number[]; loud: readonly number[] }[] = [
  { pitch: [0, 620, 0.22, 700, 0.3, 700, 0.36, 800, 0.62, 1020, 1, 850], open: [0, 0.1, 0.12, 0.35, 0.29, 0.05, 0.48, 1, 0.75, 0.8, 1, 0.2], loud: [0, 0, 0.08, 0.8, 0.22, 0.65, 0.3, 0.06, 0.4, 0.9, 0.6, 1, 0.82, 0.6, 1, 0] },
  { pitch: [0, 760, 0.16, 940, 0.4, 800, 0.5, 800, 0.62, 860, 0.76, 1060, 1, 880], open: [0, 0.1, 0.18, 0.8, 0.44, 0.05, 0.68, 0.85, 1, 0.1], loud: [0, 0, 0.1, 1, 0.34, 0.6, 0.47, 0.05, 0.62, 1, 0.84, 0.75, 1, 0] },
  { pitch: [0, 700, 0.24, 990, 0.52, 730, 0.66, 700, 1, 1100], open: [0, 0.15, 0.24, 0.75, 0.55, 0.1, 0.86, 0.65, 1, 0.2], loud: [0, 0, 0.1, 0.85, 0.28, 1, 0.55, 0.3, 0.64, 0.25, 0.82, 0.95, 1, 0] },
  { pitch: [0, 880, 0.14, 990, 0.19, 990, 0.25, 990, 0.34, 1110, 0.39, 760, 0.46, 760, 0.62, 1140, 1, 780], open: [0, 0.3, 0.1, 0.5, 0.19, 0.05, 0.29, 0.6, 0.39, 0.05, 0.56, 1, 0.8, 0.7, 1, 0.1], loud: [0, 0, 0.06, 0.85, 0.14, 0.6, 0.19, 0.05, 0.25, 0.9, 0.33, 0.65, 0.39, 0.05, 0.5, 1, 0.74, 0.85, 1, 0] },
  { pitch: [0, 640, 0.3, 940, 0.5, 900, 0.76, 660, 1, 610], open: [0, 0.2, 0.3, 0.95, 0.55, 0.6, 0.8, 0.15, 1, 0], loud: [0, 0, 0.14, 0.8, 0.34, 1, 0.6, 0.65, 0.8, 0.5, 1, 0] },
];
const callEnv = (t: number, d: number) => env(t, d, 0.02, 0.1);
/** nhịp cười trong họng */
const CHUCKLE = [[0, 0.17], [0, 0.15, 0.29], [0, 0.13, 0.3, 0.43], [0, 0.21, 0.35]] as const;
/** một hơi thở lúc ngủ, đúng nhịp thân phập phồng trên hình */
const BREATH = TAU / VENOM_BREATH;
/** thân đáp xuống sau khi vồ chừng này giây kể từ lúc tua đập (brain.ts: vồ bay từ POUNCE_AT tới 0,86 của việc) */
const BODY_LAND = (0.86 - POUNCE_AT) * WHIM_SEC.stalk;
/** gợn cơ lúc chải mình đi qua giữa thân ở các giây này kể từ lúc tiếng vào (venom-pet.ts: ripple); đỉnh đầu là gợn đang dở */
const SWIPES = [0.15, 0.96, 1.96] as const;
const VENOM: Book = {
  // chạm: "bụp… blip" — giọt đặc bật ra ngay lúc bấm, chừng 60 ms sau tua chạm thì một giọt nhỏ vỡ vút lên. Năm biến thể là năm nốt ngũ cung nên bấm liên tiếp nghe như nghêu ngao
  tap: (k) => { const lp = lowpass(), c = reso(), f = [392, 440, 330, 494, 294][k.v]!, hit = gloop(k, TOUCH + 0.055, 0.1, f * 1.5, f * 2.4), w = bubbles(k, [[TOUCH + 0.1 + 0.008 * k.rnd(), f * 3, 0.1]]); return (t) => { const q = t - TOUCH; return Math.sin(TAU * f * k.tune * (q + 6 * q * q)) * knock(t, TOUCH, 34, 0.002) * 1.2 + lp(k.rnd(), 380) * 1.1 * knock(t, TOUCH, 90, 0.002) + c(k.rnd(), 950 * k.tune, 700) * 0.9 * knock(t, TOUCH + 0.056, 80, 0.004) + hit(t) * 0.34 + w(t); }; },
  // bị kéo: "chụt" bám vào con trỏ rồi "ưư-ế!" níu lại, màng nhớt căng dần
  grip: (k) => { const c = creak(k, 22, 56), s = slime(k, 4, 0.2, 320, 900, 0.3), m = imp(k, k.d, (q) => path(q, 0, 500, 0.62, 760 + 22 * k.v, 1, 660), (q) => 0.1 + 0.4 * q, { trill: [15, 0.22] }); return (t, u) => (m(t) * 0.72 + c(u) * 0.2 + s(t, 650) * 0.4 * puff(t, 0, 0.17, 0.5)) * env(t, k.d, 0.012, 0.15); },
  // gọi: ríu rít hai ba âm tiết, miệng há theo đúng câu đang kêu
  call: (k) => {
    const r = CALLS[k.v]!, m = imp(k, k.d, (q) => path(q, ...r.pitch), (q) => path(q, ...r.open), { air: 0.045 }), pop = gloop(k, 0, 0.07, 260, 520), w = bubbles(k, scatter(k, 3, k.d * 0.8, k.d * 0.97, 900, 1700, 0.11));
    const e = slow((t) => path(t / k.d, ...r.loud) * callEnv(t, k.d)); return (t) => m(t) * e(t) + pop(t) * 0.12 + w(t) * 0.35;
  },
  // được vuốt: gừ "prrr" ướt, phồng xẹp đúng nhịp thân đung đưa, lâu lâu sướng quá ngân "ư-í~" rồi "nyaa~"
  content: (k) => { const m = imp(k, k.d + 0.4, () => 300, () => 0.16, { trill: [19, 0.5], wob: 0.007 }), a = syl(k, 0.36, (q) => path(q, 0, 620, 0.45, 660, 1, 830), () => 0.18), b = syl(k, 0.52, (q) => path(q, 0, 830, 0.35, 960, 1, 660), (q) => path(q, 0, 0.2, 0.4, 0.55, 1, 0.1)), w = bubbles(k, scatter(k, 8, 0.2, k.d, 700, 1400, 0.08)); return (t) => m(t) * (0.55 + 0.45 * Math.sin(VENOM_SWAY * t - 1.1)) * 0.75 + a(t, 1.55) * 0.3 + b(t, 3.9) * 0.26 + w(t); },
  // chóng mặt: nhớt văng ra rồi bị hút về, "uê-oa" lảo đảo theo đúng hai vòng quay, "bẹp" xuống lúc 1,4 giây, rồi mếu khe khẽ
  daze: (k) => { const s = slime(k, 12, 1.75, 420, 1300, 0.25), h = pat(k, 120, 560), out = bubbles(k, scatter(k, 7, 0.02, 0.22, 500, 1500, 0.45)), back = bubbles(k, scatter(k, 6, 0.45, 0.82, 300, 800, 0.3)), w = bubbles(k, [[1.415, 380, 0.9], [1.45, 640, 0.5], [1.49, 980, 0.3]]), flop = gloop(k, 1.4, 0.16, 240, 110), turn = (s0: number) => TAU * 2 * smooth(0, 1.5, s0), spin = imp(k, 1.35, (q, s0) => path(q, 0, 900, 1, 540) * (1 + 0.18 * Math.sin(turn(s0))), (q) => 0.4 + 0.35 * Math.sin(TAU * 4 * q), { wob: 0.008 }), m = imp(k, 0.72, (q) => path(q, 0, 700, 0.3, 790, 1, 460), (q) => path(q, 0, 0.3, 0.35, 0.6, 1, 0.05), { wob: 0.045 }); return (t) => s(t, 560) * 0.3 * env(t, 1.45, 0.1, 0.3) + out(t) + back(t) + spin(t) * (0.5 + 0.1 * Math.cos(turn(t))) * env(t, 1.35, 0.1, 0.25) + h(t, 1.4, 0.9) + flop(t) * 0.5 + w(t) * 0.8 + m(t - 1.52) * 0.55 * env(t - 1.52, 0.72, 0.1, 0.4); },
  // ngủ: thở phì phò đúng nhịp vũng nhớt phồng xẹp, thở ra kèm tiếng huýt "píu~" bé tí, lâu lâu mớ "nhum…" trong miệng
  rest: (k) => { const b = breath(k), half = BREATH / 2, w = bubbles(k, scatter(k, 5, 0.8, k.d * 0.95, 600, 1200, 0.07)), mumble = syl(k, 0.46, (q) => path(q, 0, 500, 0.4, 610, 1, 440), (q) => path(q, 0, 0, 0.45, 0.35, 1, 0)); let ph = 0; return (t) => { const c = t % BREATH, i = puff(c, 0, half), o = puff(c, half + 0.05, half - 0.12, 0.65), f = lerp(980, 660, Math.min(1, Math.max(0, (c - half) / half))) * (1 + 0.012 * Math.sin(TAU * 6 * t)); ph += (TAU * f) / R; return b(lerp(660, 500, c / BREATH), lerp(1300, 950, c / BREATH), 0.4) * (0.06 + 0.5 * i + 0.62 * o) + Math.sin(ph) * 0.05 * o * o + mumble(t, BREATH + half + 0.25) * 0.09 + w(t); }; },
  // lăn: nhớt cuộn quện, mỗi vòng một lượt ướt
  coil: (k) => { const s = slime(k, 30, 2.1, 360, 1100, 0.4); return (t) => s(t, 600 + 240 * Math.sin(TAU * ROLL_RATE * t)) * (0.55 + 0.45 * Math.cos(TAU * ROLL_RATE * t)); },
  // lấy đà: "iiiii" run run cao dần, màng nhớt căng kin kít
  charge: (k) => { const c = creak(k, 18, 60), m = imp(k, k.d, (q) => lerp(470, 1040 + 60 * k.v, q * q), (q) => 0.08 + 0.35 * q, { trill: [14, 0.3] }); return (t, u) => (m(t) * 0.85 + c(u) * 0.18) * lerp(0.3, 1, u) * env(t, k.d, 0.08, 0.1); },
  // dỗi: "hứ!" phì một hơi rồi quay đi, rớt lại một giọt
  huff: (k) => { const b = breath(k), f = [660, 600, 740, 630][k.v]!, m = imp(k, 0.3, (q) => path(q, 0, f, 0.22, f * 1.28, 1, f * 0.64), (q) => path(q, 0, 0.5, 0.4, 0.35, 1, 0), { air: 0.08, trill: k.v % 2 ? [17, 0.4] : [0, 0] }), plup = gloop(k, 0.36, 0.09, 420 + 40 * k.v, 210), w = bubbles(k, scatter(k, 2, 0.25, 0.45, 700, 1200, 0.14)); return (t) => b(950 * k.tune, 1900, 0.6) * smooth(0, 0.012, t) * Math.exp(-t * 18) * 1.1 + m(t - 0.05) * env(t - 0.05, 0.3, 0.02, 0.14) + plup(t) * 0.22 + w(t); },
  // cười khúc khích: "hi hi hi", mỗi tiếng vút lên và cao hơn tiếng trước, thân nhún lõm bõm theo
  perk: (k) => { const at = CHUCKLE[k.v]!, hi = at.map((_, i) => imp(k, 0.15, (q) => (700 + 80 * i + 22 * k.v) * (1 + 0.22 * q), (q) => 0.55 - 0.3 * q, { air: 0.06 })), jig = at.map((q, i) => gloop(k, q, 0.06, 250 + 25 * i, 430 + 25 * i)), w = bubbles(k, scatter(k, 3, 0.05, 0.55, 900, 1600, 0.1)); return (t) => { let y = w(t); at.forEach((q, i) => { y += hi[i]!(t - q) * puff(t, q, 0.15, 0.55) * (1 - 0.1 * i) + jig[i]!(t) * 0.14; }); return y; }; },
  // chải mình: mỗi gợn cơ chạy dọc thân là một vệt nhớt lướt, vừa làm vừa ngân nga theo nhịp ấy
  groom: (k) => { const tune = ([[523, 659, 784], [587, 784, 659], [659, 523, 587]] as const)[k.v]!, s = slime(k, 14, k.d, 480, 1300, 0.22), hum = SWIPES.map((_, i) => syl(k, 0.5, (q) => path(q, 0, tune[i]!, 0.7, tune[i]!, 1, tune[i]! * 0.94), () => 0.1)); return (t) => { let e = 0, y = 0; SWIPES.forEach((at, i) => { e += puff(t, at - 0.34, 0.68); y += hum[i]!(t, at - 0.22); }); return (s(t, 480 + 420 * e) * 0.6 * (0.05 + e) + y * 0.34) * env(t, k.d, 0.08, 0.3); }; },
  // vươn vai: màng kéo căng theo thân vươn, "ưưm~a", rồi "blụp" bật về
  stretch: (k) => { const c = creak(k, 14, 38), m = imp(k, 0.95, (q) => path(q, 0, 470, 0.6, 820 + 40 * k.v, 1, 620), (q) => path(q, 0, 0.05, 0.65, 0.55, 1, 0.15), { air: 0.07, wob: 0.03 }), snap = gloop(k, 1.1, 0.13, 460 + 30 * k.v, 190), w = bubbles(k, [[1.12, 620, 0.4], [1.15, 980, 0.22]]); return (t) => (c(Math.min(1, t / 1.05)) * 0.2 * smooth(0, 0.4, t) * smooth(1.12, 0.98, t) + m(t - 0.08) * env(t - 0.08, 0.95, 0.3, 0.22) + snap(t) * 0.5 + w(t) * 0.5) * env(t, k.d, 0.08, 0.08); },
  // phóng đi: quật tới rồi "quii!" khoái chí
  leap: (k) => { const l = lash(k, 0.03), up = 1 + 0.05 * (k.v - 1.5), yay = syl(k, 0.24, (q) => path(q, 0, 720 * up, 0.7, 1150 * up, 1, 1200 * up), (q) => 0.2 + 0.6 * q); return (t, u) => l(t, u) * 0.75 + yay(t, 0.1 + 0.012 * k.v) * 0.34; },
  // vồ: tua đập "bạch" ngay, thân đáp "bộp" nhão sau đó, rồi "yay!" đắc ý
  pounce: (k) => { const l = lash(k, CONTACT_MS.pounce.venom / 1000), thud = gloop(k, BODY_LAND, 0.14, 250, 105), splat = slime(k, 0, 0.2), h = pat(k, 88, 500), w = bubbles(k, [[BODY_LAND + 0.012, 340, 0.55], [BODY_LAND + 0.045, 620, 0.3]]), yay = syl(k, 0.2, (q) => path(q, 0, 860 + 45 * k.v, 0.55, 1200 + 45 * k.v, 1, 1040), (q) => path(q, 0, 0.3, 0.5, 0.8, 1, 0.3)); return (t, u) => l(t, u) + h(t, BODY_LAND, 0.7) + thud(t) * 0.55 + splat(t, 520) * 0.45 * puff(t, BODY_LAND - 0.002, 0.16, 0.3) + w(t) + yay(t, BODY_LAND + 0.09) * 0.24; },
  // đánh hơi: "khịt khịt", lè lưỡi nếm "lép", rồi "hửm?"
  sniff: (k) => { const b = breath(k), lick = slime(k, 0, 0.2), tongue = gloop(k, 0.4 + 0.02 * k.v, 0.1, 330, 640 + 60 * k.v), m = imp(k, 0.24, (q) => path(q, 0, 570, 0.4, 590, 1, 910 + 60 * k.v), () => 0.12); return (t) => b(1150 * k.tune, 2200, 0.55) * (puff(t, 0, 0.13, 0.8) + puff(t, 0.19, 0.13, 0.8) * 0.85) + tongue(t) * 0.2 + lick(t, 850) * 0.3 * puff(t, 0.36, 0.17, 0.5) + m(t - 0.6) * 0.5 * env(t - 0.6, 0.24, 0.04, 0.1); },
  // cọ má: "nyuu~?" hỏi nũng, má nhớt miết nhóp nhép
  nuzzle: (k) => { const m = imp(k, k.d, (q) => path(q, 0, 520, 0.45, 710, 0.72, 630, 1, 900) * [1, 1.07, 0.94][k.v]!, (q) => path(q, 0, 0.05, 0.4, 0.42, 1, 0.14), { trill: [18, 0.3] }), rub2 = slime(k, 5, k.d, 500, 1100, 0.14); return (t) => (m(t) + rub2(t, 620) * 0.22 * (puff(t, 0.05, 0.5) + puff(t, 0.65, 0.55))) * env(t, k.d, 0.16, 0.4); },
  // ngáp: "oaaa~ư" đúng lúc miệng há to nhất rồi chép miệng khi ngậm lại
  yawn: (k) => { const b = breath(k), m = imp(k, 1.15, (q) => path(q, 0, 560, 0.35, 850 + 40 * k.v, 1, 420), (q) => path(q, 0, 0.15, 0.4, 0.95, 1, 0.02), { air: 0.09, wob: 0.012 }), smack = gloop(k, 1.33, 0.07, 480, 820 + 80 * k.v), w = bubbles(k, [[1.34, 900, 0.26], [1.37, 1300, 0.15]]); return (t) => b(650, 1400, 0.45) * 0.45 * puff(t, 0, 0.55) + m(t - 0.16) * env(t - 0.16, 1.15, 0.3, 0.45) + smack(t) * 0.2 + w(t); },
  // chạy mệt: "ha… ha" kèm tiếng rên bé xíu, mồ hôi nhớt nhỏ giọt
  tired: (k) => { const b = breath(k), m = imp(k, 0.4, (q) => lerp(720, 540, q), () => 0.3, { air: 0.16 }), shift = 0.05 * (k.v - 1), drip = [gloop(k, 0.82 + shift, 0.08, 620, 290), gloop(k, 1.66 - shift, 0.09, 520, 250)]; return (t) => { const o = puff(t, 0.05, 0.6, 0.6) + puff(t, 0.98 + shift, 0.75, 0.6) * 0.8, i = puff(t, 0.62, 0.34) * 0.5; return b(i > o ? 850 : 660, i > o ? 1700 : 1300, 0.5) * (o + i) + m(t - 0.14) * 0.22 * env(t - 0.14, 0.4, 0.1, 0.2) + m(t - 1.06 - shift) * 0.17 * env(t - 1.06 - shift, 0.4, 0.1, 0.2) + drip[0]!(t) * 0.09 + drip[1]!(t) * 0.07; }; },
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
/** tiếng nền lấy thẳng từ vòng lặp thu sẵn nào */
const RING: Partial<Record<SymbiKind, Partial<Record<Voice, string>>>> = { cat: { content: "purr", rest: "sleep" }, dog: { content: "pant", rest: "sleep" } };
/** Hz, góc lọc mềm của mọi tiếng Umbra */
const DARK = 3000;
/** mẫu mỗi lát: dưới 1 ms máy */
const SLICE = 512;

/** Tính một tiếng theo từng lát; giá trị trả về là mẫu âm -1..1. Cùng (kind, voice, variant) luôn ra cùng một mẫu. */
export function* voiceSteps(kind: SymbiKind, voice: Voice, variant: number, bank?: TakeBank): Generator<void, Float32Array, void> {
  const c = variantsOf(kind, voice), v = ((variant % c) + c) % c, solo = soloOf(kind, voice, v), real = solo !== null && !!bank?.has(solo[0]);
  const bed = BEDS.has(voice), ring = bed ? RING[kind]?.[voice] : undefined, taped = !!ring && !!bank?.has(ring);
  const d = taped ? takeSec(kind, ring) : real ? takeSec(kind, solo[0]) / solo[1] : DUR[kind][voice] * (voice !== "call" || kind === "dog" ? 1 : STRETCH[v]!), wet = bed ? 0 : real ? ROOM.take : SPOKEN.has(voice) ? ROOM.voice : ROOM.touch, n = Math.floor((d + (wet ? 0.16 : 0.03)) * R), out = new Float32Array(n);
  const take = (name: string, speed?: number, loop?: boolean) => { const t = bank?.get(name); return t ? playTake(t, speed, loop) : null; };
  const say = BOOKS[kind][voice]({ v, d, tune: (voice === "tap" ? [1, 0.98, 1.03, 0.99, 1.02] : [1, 0.93, 1.07, 0.97, 1.03])[v]!, take, loop: (name) => take(name, 1, true), rnd: random(7919 * (v + 1) + VOICES.indexOf(voice) * 104_729 + ORDER[kind] * 3571) });
  const want = TRIM[kind]?.[voice] ?? LOUD[voice];
  // Umbra đi thêm qua một bộ lọc mềm: bọt, hơi và tiếng đập không bao giờ chói
  const dark = kind === "venom" ? lowpass() : null, heard: Say = dark ? (t, u) => dark(say(t, u), DARK) : say;
  if (bed) return yield* circle(heard, Math.round(d * R), taped, want);
  let hp = 0, prev = 0;
  // vòng lặp nặng nằm ở hàm thường cho máy tối ưu, hàm sinh chỉ lo nhường lượt
  const fill = (from: number, to: number) => { for (let i = from; i < to; i++) { const t = i / R, x = t <= d ? heard(t, t / d) : 0; hp = 0.992 * (hp + x - prev); prev = x; out[i] = hp; } };
  for (let i = 0; i < n; i += SLICE) { fill(i, Math.min(n, i + SLICE)); yield; }
  // vang phòng: ba dội, mỗi dội được nhòe thành một vệt mờ để tiếng bật khô không nghe thành "tách tách tách"
  if (wet) { const soft = lowpass(), blur = [smear(149, 0.62), smear(263, 0.58), smear(431, 0.5)], w = (i: number, ms: number) => (i > ms * 32 ? out[i - ms * 32]! : 0); const echo = (from: number, to: number) => { for (let i = from; i < to; i++) out[i] = out[i]! + soft(blur[2]!(blur[1]!(blur[0]!(w(i, 19) * 0.12 + w(i, 31) * 0.1 + w(i, 47) * 0.08))), 2600) * wet; }; for (let i = 0; i < n; i += SLICE * 8) { echo(i, Math.min(n, i + SLICE * 8)); yield; } }
  // cân độ lớn theo đoạn to nhất (tai nghe âm trầm kém hơn nên tính nhẹ hơn), rồi chặn đỉnh mềm
  return level(out, want);
}
/** Vòng kín của tiếng nền, tính theo lát. Bản thu đã là vòng kín thì chỉ đọc trọn một vòng; tổng hợp thì tính dư 0,3 giây rồi trộn chéo phần dư vào đầu.
 *  Cân theo độ to trung bình cả vòng, và dịch đầu vòng tới chỗ sóng cắt không gần nhất. */
function* circle(say: Say, n: number, taped: boolean, want: number): Generator<void, Float32Array, void> {
  const lead = taped ? 2048 : 0, over = taped ? 0 : Math.floor(R * 0.3), x = new Float32Array(n + over); let hp = 0, prev = 0;
  const fill = (from: number, to: number) => { for (let i = from; i < to; i++) { const t = i / R, y = say(t, i / n); hp = 0.992 * (hp + y - prev); prev = y; if (i >= 0) x[i] = hp; } };
  for (let i = -lead; i < n + over; i += SLICE) { fill(i, Math.min(n + over, i + SLICE)); yield; }
  for (let i = 0; i < over; i++) { const q = i / over; x[i] = x[i]! * Math.sqrt(q) + x[n + i]! * Math.sqrt(1 - q); }
  yield;
  const dull = 1 - Math.exp((-TAU * 500) / R); let low = 0, q = 0, best = Infinity, from = 0;
  for (let i = 0; i < n; i++) { low += dull * (x[i]! - low); q += (x[i]! - low) ** 2; } const gain = want / Math.sqrt(q / n || 1);
  yield;
  for (let i = 0; i < R * 0.02; i++) { const s = Math.abs(x[i]!) + Math.abs(x[(i - 1 + n) % n]!); if (s < best) { best = s; from = i; } }
  const out = new Float32Array(n); for (let i = 0; i < n; i++) { const y = x[(from + i) % n]! * gain, a = Math.abs(y); out[i] = a < 0.5 ? y : Math.sign(y) * (0.5 + 0.35 * Math.tanh((a - 0.5) / 0.35)); }
  return out;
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
  cat: { daze: [[0, 0.3, 0.45], [1.22, 0.46, 0.55]], huff: [[0, 0.38, 0.8]], stretch: [[0, 0.6, 0.35]], nuzzle: [[0, 0.38, 0.3]], yawn: [[0.05, 1.2, 1]], perk: [[0, 0.25, 0.5]] },
  dog: { daze: [[0, 0.2, 0.4], [1.24, 0.5, 0.45]], huff: [[0, 0.2, 0.45]], charge: [[0, 0.3, 0.2], [0.4, 0.6, 0.35]], stretch: [[0.58, 0.14, 0.5], [0.93, 0.16, 0.6]], nuzzle: [[0, 0.5, 0.15]], yawn: [[0, 1.15, 1]], tired: [0, 0.23, 0.47, 0.73, 1.05].map((q) => [q, 0.2, 0.7] as const) },
  venom: { daze: [[1.52, 0.72, 0.6]], huff: [[0, 0.5, 0.8]], content: [[1.55, 0.36, 0.3], [3.9, 0.52, 0.45]], stretch: [[0.15, 0.9, 0.55]], charge: [[0.5, 0.65, 0.4]], nuzzle: [[0.2, 0.9, 0.3]], yawn: [[0.2, 1.2, 1]], tired: [[0.05, 0.6, 0.45], [0.98, 0.75, 0.4]] },
};
/** Độ mở miệng 0..1 theo giây kể từ lúc tiếng bắt đầu, khớp với âm thanh của đúng biến thể đó; ngoài tiếng là 0. Người vẽ dùng để miệng nhép theo tiếng. */
export function mouthOf(kind: SymbiKind, voice: Voice, variant: number): (sec: number) => number {
  const c = variantsOf(kind, voice), v = ((variant % c) + c) % c, solo = soloOf(kind, voice, v), clip = (name: string, speed: number, at = 0) => (t: number) => takeMouth(kind, name, (t - at) * speed);
  if (voice === "content" && kind === "cat") return () => 0;
  // thở vui thì miệng cứ há, nhấp nhô rất nhẹ: thở hơn tám nhịp mỗi giây mà đóng mở theo từng nhịp thì hàm giật
  if (voice === "content" && kind === "dog") return (t) => (t <= 0 || t >= 4.8 ? 0 : env(t, 4.8, 0.2, 0.4) * (0.5 + 0.1 * Math.sin(TAU * 2.1 * t)));
  if (solo) return clip(solo[0], solo[1]);
  if (kind === "dog" && voice === "call") { const [x, y, speed] = BARKS[v]!, a = clip(x, 1), b = clip(y, speed, 0.38); return (t) => Math.max(a(t), b(t)); }
  if (kind === "venom" && voice === "call") { const s = CALLS[v]!, d = DUR.venom.call * STRETCH[v]!; return (t) => (t <= 0 || t >= d ? 0 : Math.min(1, Math.max(0, (0.45 * path(t / d, ...s.open) + 0.55 * path(t / d, ...s.loud)) * callEnv(t, d)))); }
  const beats = kind === "venom" && voice === "perk" ? CHUCKLE[v]!.map((q) => [q, 0.15, 0.5] as const) : JAW[kind][voice] ?? [];
  // tiếng gừ của Umbra là vòng lặp, vào ở chỗ bất kỳ: miệng tính theo chỗ trong vòng
  const ring = kind === "venom" && voice === "content" ? DUR.venom.content : Infinity;
  return (t) => { let m = 0; for (const [at, len, wide] of beats) m = Math.max(m, puff(t % ring, at, len, 0.8) * wide); return m; };
}

/** Nền của tiếng vuốt chuột, nối vòng êm: mèo mịn như lụa, chó xốp như lông, Umbra trong và lách tách bọt. Bộ lọc sống bên ngoài lo độ to và độ sáng. */
export function* windSteps(kind: SymbiKind): Generator<void, Float32Array, void> {
  const sec = 2.5, m = Math.floor(R * 0.08), n = Math.floor(sec * R), x = new Float32Array(n + m), rnd = random(90_001 + ORDER[kind] * 7717), k: Kit = { v: 0, d: sec, tune: 1, rnd, take: () => null, loop: () => null }, w = kind === "venom" ? bubbles(k, scatter(k, 34, 0.09, sec - 0.02, 420, 1400, 0.8)) : null;
  let a = 0, b = 0, c = 0, g = 1, to = 1, sum = 0; const deep = kind === "venom" ? 0.45 : kind === "dog" ? 0.22 : 0.12;
  for (let i = 0; i < n + m; i++) { if (i % 8192 === 8191) yield; const z = rnd(); a = 0.997 * a + z * 0.03; b = 0.963 * b + z * 0.08; c = 0.57 * c + z * 0.3; if (i % 1600 === 0) to = 1 + deep * rnd(); g += (to - g) * 0.0016; x[i] = (a * 0.6 + b + c) * g + (w ? w(i / R) * 1.3 : 0); }
  for (let i = 0; i < m; i++) { const q = i / m; x[i] = x[i]! * Math.sqrt(q) + x[n + i]! * Math.sqrt(1 - q); }
  yield;
  const out = x.slice(0, n); for (const y of out) sum += y * y; const s = 0.2 / Math.sqrt(sum / n); for (let i = 0; i < n; i++) out[i] = out[i]! * s; return out;
}
