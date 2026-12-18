/**
 * Mô hình chuyển động của QUẢ CẦU TRÒ CHUYỆN (thuần, không DOM, không Web Audio — kiểm thử được).
 *  - bandsFromSpectrum: phổ FFT (byte 0..255) -> mức tổng + 3 băng tần (thấp/trung/cao) + N thanh phổ log.
 *  - Smoother: làm mượt attack nhanh / release chậm (theo hằng thời gian, độc lập tốc độ khung hình).
 *  - OrbDynamics: trạng thái (nghỉ/nghe/nghĩ/nói/lỗi) -> tham số hình dạng, nội suy MƯỢT giữa các trạng thái.
 *  - simulatedSpeech: đường bao nhịp âm tiết GIẢ LẬP — chỉ dùng khi giọng đọc đi qua speechSynthesis của hệ điều hành
 *    (không tách được luồng âm thanh ra để phân tích). Đường Piper (<audio>) dùng phổ THẬT, xem renderer/orbAudio.ts.
 */
export type OrbMode = "idle" | "listening" | "thinking" | "speaking" | "error";
export const ORB_MODES: readonly OrbMode[] = ["idle", "listening", "thinking", "speaking", "error"];
export const ORB_BARS = 48;

export interface Bands { level: number; low: number; mid: number; high: number }

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

/**
 * Phổ byte (AnalyserNode.getByteFrequencyData) -> băng tần. Thấp 80–300 Hz (nền giọng), trung 300–2000 Hz (nguyên âm),
 * cao 2–6 kHz (phụ âm xát). Biên độ lấy trung bình rồi nén (căn bậc ~0,7) để giọng nói thường cũng đủ "đầy".
 * `bars` (nếu có) nhận ORB_BARS thanh cách đều theo thang log 80 Hz..7 kHz.
 */
export function bandsFromSpectrum(spec: ArrayLike<number>, sampleRate: number, fftSize: number, bars?: Float32Array, out: Bands = { level: 0, low: 0, mid: 0, high: 0 }): Bands {
  const hz = sampleRate / fftSize;
  const nyq = Math.floor(fftSize / 2);
  const avg = (f0: number, f1: number) => {
    const a = Math.max(1, Math.floor(f0 / hz)), b = Math.min(nyq - 1, Math.max(a, Math.ceil(f1 / hz)));
    let s = 0;
    for (let i = a; i <= b; i++) s += spec[i] ?? 0;
    return s / (b - a + 1) / 255;
  };
  const shape = (v: number) => clamp01(Math.pow(v, 0.7) * 1.25);
  out.low = shape(avg(80, 300));
  out.mid = shape(avg(300, 2000));
  out.high = shape(avg(2000, Math.min(6000, sampleRate / 2 - hz)));
  out.level = clamp01(out.low * 0.35 + out.mid * 0.5 + out.high * 0.15);
  if (bars) {
    const lo = 80, hi = Math.min(7000, sampleRate / 2 - hz);
    const r = Math.pow(hi / lo, 1 / bars.length);
    for (let i = 0; i < bars.length; i++) bars[i] = shape(avg(lo * Math.pow(r, i), lo * Math.pow(r, i + 1)));
  }
  return out;
}

/** Mức RMS thô (0..1, ví dụ từ LevelGate) -> băng tần xấp xỉ khi không có phân tích phổ. */
export function bandsFromLevel(level: number, out: Bands = { level: 0, low: 0, mid: 0, high: 0 }): Bands {
  const l = clamp01(level);
  out.level = l; out.low = l; out.mid = l * 0.8; out.high = l * 0.55;
  return out;
}

/**
 * Cổng ồn nền thích nghi cho từng kênh: nền = giá trị nhỏ nhất gần đây (tụt nhanh, nhích lên chậm ~8 s) nên tiếng quạt/hiss của mic
 * không làm quả cầu rung khi im lặng, còn giọng nói vẫn nổi lên đủ biên độ. Trả giá trị đã trừ nền và giãn lại về 0..1.
 */
export class NoiseFloor {
  private f: Float32Array;
  constructor(n: number, private rise = 0.12, private margin = 0.03) { this.f = new Float32Array(n).fill(-1); }
  gate(i: number, v: number, dt: number): number {
    let f = this.f[i]!;
    if (f < 0) f = v; // mẫu đầu tiên làm nền ban đầu
    this.f[i] = v < f ? v : f + (v - f) * Math.min(1, this.rise * dt);
    const base = this.f[i]! + this.margin;
    return v <= base ? 0 : clamp01((v - base) / (1 - base));
  }
  floor(i: number) { return this.f[i]!; }
}

/** Làm mượt theo hằng thời gian: tăng nhanh (attack), giảm chậm (release). tau tính bằng giây. */
export class Smoother {
  v = 0;
  constructor(private attack = 0.03, private release = 0.28) {}
  step(target: number, dt: number): number {
    const tau = target > this.v ? this.attack : this.release;
    this.v += (target - this.v) * (1 - Math.exp(-dt / Math.max(1e-4, tau)));
    return this.v;
  }
  reset(v = 0) { this.v = v; }
}

/** Đường bao giọng nói GIẢ LẬP (nhịp âm tiết ~4,5 Hz, ngắt câu chậm) — xác định theo thời gian t (giây). Luôn trong 0..1. */
export function simulatedSpeech(t: number, out: Bands = { level: 0, low: 0, mid: 0, high: 0 }): Bands {
  const syl = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 4.4 + Math.sin(t * 1.3) * 1.5);
  const word = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI * 1.1 + 0.8);
  const phrase = 0.55 + 0.45 * Math.sin(t * 2 * Math.PI * 0.23);
  const env = clamp01(Math.pow(syl, 1.4) * (0.45 + 0.55 * word) * (0.6 + 0.4 * phrase) * 1.05);
  out.level = env;
  out.low = clamp01(env * (0.8 + 0.2 * Math.sin(t * 5.1)));
  out.mid = clamp01(env * (0.75 + 0.25 * Math.sin(t * 7.3 + 1)));
  out.high = clamp01(env * env * (0.6 + 0.4 * Math.sin(t * 11.7 + 2)));
  return out;
}

export interface Ring { age: number; power: number }
export interface OrbParams {
  mode: OrbMode;
  /** Trọng số trộn hiện tại của từng trạng thái (tổng = 1) — để vẽ/thử nghiệm. */
  w: Record<OrbMode, number>;
  /** Bán kính thân cầu so với nửa kích thước khung (0..1). */
  radius: number;
  /** Biên độ méo viền theo hài bậc 2, 3, 5, 8 (tỉ lệ bán kính) và pha tương ứng. */
  amp: [number, number, number, number];
  phase: [number, number, number, number];
  glow: number;
  core: number;
  /** Góc xoay tích lũy của lớp xoáy bên trong / hạt. */
  swirl: number;
  particleSpin: number;
  particleDrift: number;
  /** Mức bung hạt ra ngoài (0 quanh thân, 1 bắn ra). */
  particleOut: number;
  /** Độ sáng của vòng phổ (0 ẩn). */
  barGain: number;
  /** Độ nhạt/bão hòa của màu (1 đầy đủ, thấp = mờ khi lỗi). */
  vivid: number;
  alpha: number;
  /** Nháy sáng ngắn (ngắt lời, đổi trạng thái), tự tắt dần. */
  flash: number;
  rings: Ring[];
  bars: Float32Array;
  level: number;
}

const FAST_TAU = 0.07, NORMAL_TAU = 0.26;
const MAX_RINGS = 5;

/**
 * Động lực học của quả cầu. `step(dt, bands, bars?)` trả về tham số vẽ (đối tượng dùng lại, không cấp phát mỗi khung).
 * Mọi tham số = trộn có trọng số của đích từng trạng thái; trọng số đổi theo hằng thời gian nên chuyển trạng thái liền mạch.
 */
export class OrbDynamics {
  private mode: OrbMode = "idle";
  private tau = NORMAL_TAU;
  private t = 0;
  private pulseT = 0;
  private lastRing = -9;
  private prevLevel = 0;
  private sm = { level: new Smoother(0.04, 0.32), low: new Smoother(0.045, 0.34), mid: new Smoother(0.04, 0.28), high: new Smoother(0.02, 0.2) };
  private barSm: Smoother[] = Array.from({ length: ORB_BARS }, () => new Smoother(0.02, 0.18));
  private readonly p: OrbParams = {
    mode: "idle", w: { idle: 1, listening: 0, thinking: 0, speaking: 0, error: 0 }, radius: 0.6, amp: [0, 0, 0, 0], phase: [0, 0, 0, 0], glow: 0.3, core: 0.3, swirl: 0,
    particleSpin: 0, particleDrift: 0, particleOut: 0, barGain: 0, vivid: 1, alpha: 1, flash: 0, rings: [], bars: new Float32Array(ORB_BARS), level: 0,
  };

  get state(): OrbMode { return this.mode; }

  /** Đổi trạng thái. `snap` (ngắt lời): chuyển nhanh + nháy sáng. */
  setMode(m: OrbMode, snap = false) {
    if (m === this.mode) return;
    this.mode = m;
    this.tau = snap ? FAST_TAU : NORMAL_TAU;
    this.p.flash = snap ? 1 : Math.max(this.p.flash, 0.35);
    this.pulseT = 0;
  }
  /** Nháy sáng + vòng sóng ngay (ví dụ vừa nghe thấy từ mới / nhịp từ của giọng đọc). */
  kick(power = 0.8) { this.spawnRing(power); this.p.flash = Math.max(this.p.flash, 0.5 * power); }

  private spawnRing(power: number) {
    const r = this.p.rings;
    if (r.length >= MAX_RINGS) r.shift();
    r.push({ age: 0, power: clamp01(power) });
    this.lastRing = this.t;
  }

  step(dt: number, bands: Bands, spectrum?: ArrayLike<number>): OrbParams {
    dt = Math.min(0.1, Math.max(0.001, dt));
    this.t += dt;
    const p = this.p, m = this.mode;
    // 1) trọng số trạng thái
    const k = 1 - Math.exp(-dt / this.tau);
    let sum = 0;
    for (const s of ORB_MODES) { p.w[s] += ((s === m ? 1 : 0) - p.w[s]) * k; sum += p.w[s]; }
    for (const s of ORB_MODES) p.w[s] /= sum || 1;
    p.mode = m;
    // 2) mức âm đã làm mượt (nghe/nói mới dùng âm; còn lại coi như im)
    const live = m === "listening" || m === "speaking";
    const lv = this.sm.level.step(live ? bands.level : 0, dt);
    const lo = this.sm.low.step(live ? bands.low : 0, dt), mi = this.sm.mid.step(live ? bands.mid : 0, dt), hi = this.sm.high.step(live ? bands.high : 0, dt);
    p.level = lv;
    for (let i = 0; i < ORB_BARS; i++) p.bars[i] = this.barSm[i]!.step(live && spectrum ? (spectrum[i] ?? 0) : 0, dt);
    // 3) nhịp
    this.pulseT += dt;
    const breath = 0.5 + 0.5 * Math.sin(this.t * 2 * Math.PI * 0.32);
    const pulse = 0.5 + 0.5 * Math.sin(this.pulseT * 2 * Math.PI * 0.9);
    const { idle, listening, thinking, speaking, error } = p.w;
    // 4) đích từng trạng thái, trộn theo trọng số
    p.radius = idle * (0.58 + 0.025 * breath) + listening * (0.58 + 0.11 * lv) + thinking * (0.56 + 0.03 * pulse) + speaking * (0.6 + 0.13 * lv) + error * 0.5;
    const a2 = idle * 0.014 + listening * (0.03 + 0.16 * lo) + thinking * 0.03 + speaking * (0.05 + 0.2 * lo) + error * 0.004;
    const a3 = idle * 0.01 + listening * (0.025 + 0.13 * mi) + thinking * (0.045 + 0.02 * pulse) + speaking * (0.045 + 0.17 * mi) + error * 0.003;
    const a5 = idle * 0.006 + listening * (0.012 + 0.1 * hi) + thinking * 0.02 + speaking * (0.02 + 0.13 * hi) + error * 0.002;
    const a8 = listening * 0.05 * hi + speaking * 0.08 * hi + thinking * 0.012;
    p.amp[0] = a2; p.amp[1] = a3; p.amp[2] = a5; p.amp[3] = a8;
    const spin = idle * 0.18 + listening * (0.35 + 1.1 * lv) + thinking * 2.1 + speaking * (0.5 + 1.8 * lv) + error * 0.04;
    p.phase[0] += dt * (0.6 + spin * 0.5); p.phase[1] += dt * -(0.8 + spin * 0.6); p.phase[2] += dt * (1.3 + spin); p.phase[3] += dt * -(2 + spin * 1.4);
    p.swirl += dt * spin;
    p.particleSpin += dt * (0.12 + spin * 0.55);
    p.particleOut = speaking * (0.35 + 0.65 * lv) + listening * 0.1 * lv;
    p.particleDrift += dt * (0.05 + 0.35 * speaking + 0.15 * listening + 0.1 * thinking) * (1 + 1.5 * lv);
    p.glow = idle * (0.3 + 0.08 * breath) + listening * (0.45 + 0.55 * lv) + thinking * (0.5 + 0.3 * pulse) + speaking * (0.55 + 0.45 * lv) + error * 0.1;
    p.core = idle * 0.3 + listening * (0.35 + 0.6 * lv) + thinking * (0.5 + 0.35 * pulse) + speaking * (0.5 + 0.5 * lv) + error * 0.08;
    p.barGain = listening * 0.9 + speaking * 1;
    p.vivid = 1 - error * 0.75;
    p.alpha = 1 - error * 0.45;
    // 5) vòng sóng: lan theo âm (tăng đột ngột) khi nghe/nói; xung đều khi nghĩ
    if (live && lv > 0.22 && lv > this.prevLevel + 0.035 && this.t - this.lastRing > 0.2) this.spawnRing(0.4 + 0.6 * lv);
    else if (m === "thinking" && this.t - this.lastRing > 1.15) this.spawnRing(0.35);
    this.prevLevel += (lv - this.prevLevel) * Math.min(1, dt * 8);
    for (let i = p.rings.length - 1; i >= 0; i--) { const r = p.rings[i]!; r.age += dt / (m === "speaking" ? 1.0 : 1.4); if (r.age >= 1) p.rings.splice(i, 1); }
    p.flash = Math.max(0, p.flash - dt * 2.4);
    return p;
  }
}

/** Biên độ méo viền tại góc `a` (radian): tổng các hài. Dùng chung cho vẽ và kiểm thử (luôn giữ viền lồi, > 0). */
export function rimRadius(p: Pick<OrbParams, "radius" | "amp" | "phase">, a: number): number {
  const r = 1 + p.amp[0] * Math.sin(2 * a + p.phase[0]) + p.amp[1] * Math.sin(3 * a + p.phase[1]) + p.amp[2] * Math.sin(5 * a + p.phase[2]) + p.amp[3] * Math.sin(8 * a + p.phase[3]);
  return p.radius * Math.min(1.28, Math.max(0.6, r));
}

/** Phase của màn trò chuyện -> trạng thái quả cầu. `error` (không mic/ lỗi) thắng mọi thứ. */
export function orbModeOf(phase: "listening" | "transcribing" | "thinking" | "speaking" | "waiting", error = false): OrbMode {
  if (error) return "error";
  if (phase === "listening") return "listening";
  if (phase === "speaking") return "speaking";
  if (phase === "thinking" || phase === "transcribing") return "thinking";
  return "idle";
}
