/**
 * Mô hình hoạt ảnh của Orb (THUẦN, không DOM/đồng hồ/ngẫu nhiên): từ `OrbProps` ra tham số hoạt ảnh, và hàm tính phép biến đổi
 * theo thời gian cho phần chạy bằng JS (nghe/nói). Mọi thứ chỉ là transform/opacity.
 *
 *  - Nghỉ: thở rất chậm (CSS, chạy trên compositor, gần như không tốn CPU).
 *  - Thông báo (attention 1–4): vòng sóng lan ra + nhịp đập tăng theo mức khẩn; mức 3 sang màu cảnh báo, mức 4 sang màu nguy hiểm.
 *  - Nghe: khối cầu co giãn nhẹ theo mức mic (`level`).
 *  - Nói: rìa biến dạng theo nhịp âm tiết (các lớp "giọt" co giãn lệch pha nên đường viền hợp lại lượn sóng).
 *  - Nghĩ: các lớp bên trong xoáy chậm.
 *  - Giảm chuyển động: KHÔNG có chuyển động; trạng thái thể hiện bằng độ sáng + độ dày viền.
 */
import type { SmartAssistantState, SmartMode } from "../../core/smart-types";

export interface OrbProps {
  mode: SmartMode;
  assistant: SmartAssistantState;
  /** 0..1 */
  level: number;
  attention: 0 | 1 | 2 | 3 | 4;
  reducedMotion: boolean;
}

export type OrbMotion = "rest" | "listen" | "speak" | "think";
export type OrbTone = "accent" | "warn" | "danger";

export interface OrbParams {
  visible: boolean;
  motion: OrbMotion;
  attention: 0 | 1 | 2 | 3 | 4;
  tone: OrbTone;
  /** Có chuyển động không (false khi giảm chuyển động). */
  animated: boolean;
  /** Chu kỳ thở (ms) và biên độ scale; 0 = không thở. */
  breathMs: number;
  breathAmp: number;
  /** Vòng sóng lan ra: chu kỳ (ms), 0 = không có. */
  rippleMs: number;
  /** Nhịp đập khi có thông báo: chu kỳ (ms) và biên độ scale. */
  pulseMs: number;
  pulseAmp: number;
  /** Chu kỳ xoay của các lớp bên trong (ms), 0 = đứng yên. */
  swirlMs: number;
  /** Quầng sáng (0..1), vòng sáng mảnh (0..1), độ sáng lõi (0..1). */
  glow: number;
  ring: number;
  core: number;
  /** Độ dày viền (px): chỉ thay đổi khi giảm chuyển động. */
  ringWidth: number;
  /** Cần vòng lặp JS (nghe/nói). */
  loop: boolean;
  /** Số khung hình tối đa/giây của vòng lặp JS. */
  fps: number;
  /** Hệ số co giãn theo mức mic khi nghe; biên độ biến dạng rìa khi nói. */
  levelGain: number;
  waveAmp: number;
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Mức mic thô → mức nhìn thấy (mic thường chỉ lên tới ~0,3: nâng nhẹ để chuyển động rõ mà không giật). */
export const shapeLevel = (level: number) => Math.pow(clamp01(level), 0.7);

const RIPPLE_MS = [0, 5200, 3400, 2200, 1300] as const;
const PULSE_AMP = [0, 0.016, 0.032, 0.056, 0.08] as const;
const TONE: readonly OrbTone[] = ["accent", "accent", "accent", "warn", "danger"];

export const ORB_FPS = 30;

export function orbParams(p: OrbProps): OrbParams {
  const attention = (p.attention >= 0 && p.attention <= 4 ? Math.round(p.attention) : 0) as OrbParams["attention"];
  const motion: OrbMotion = p.assistant === "listening" ? "listen" : p.assistant === "speaking" ? "speak" : p.assistant === "thinking" ? "think" : "rest";
  const lv = shapeLevel(p.level);
  const animated = !p.reducedMotion;
  const tone = TONE[attention] ?? "accent";
  const base = {
    visible: p.mode === "orb", motion, attention, tone, animated,
    breathMs: 0, breathAmp: 0, rippleMs: 0, pulseMs: 0, pulseAmp: 0, swirlMs: 0,
    glow: 0.42 + 0.06 * attention, ring: 0.5 + 0.07 * attention, core: 0.5, ringWidth: 1,
    loop: false, fps: ORB_FPS, levelGain: 0, waveAmp: 0,
  } satisfies OrbParams;

  if (!animated) {
    // Tĩnh: sáng + viền thay cho chuyển động.
    const act = motion === "listen" ? 0.55 + 0.4 * lv : motion === "speak" ? 0.92 : motion === "think" ? 0.74 : 0.5;
    return {
      ...base,
      glow: clamp01(0.36 + 0.1 * attention + (motion === "rest" ? 0 : 0.2)),
      ring: clamp01(0.5 + 0.1 * attention + (motion === "rest" ? 0 : 0.14)),
      core: clamp01(act),
      ringWidth: 1 + (attention >= 3 ? 1 : 0) + (attention >= 4 ? 1 : 0) + (motion === "speak" ? 1 : 0),
    };
  }

  const out: OrbParams = { ...base, breathMs: 5600, breathAmp: 0.035, swirlMs: 30000 };
  if (attention > 0) { out.rippleMs = RIPPLE_MS[attention]!; out.pulseMs = RIPPLE_MS[attention]!; out.pulseAmp = PULSE_AMP[attention]!; }
  if (motion === "listen") {
    out.loop = true; out.levelGain = 0.15; out.breathMs = 7000; out.breathAmp = 0.015; out.glow = clamp01(out.glow + 0.16); out.core = 0.6; out.swirlMs = 30000;
  } else if (motion === "speak") {
    out.loop = true; out.waveAmp = 0.1; out.breathMs = 0; out.breathAmp = 0; out.glow = clamp01(out.glow + 0.24); out.core = 0.8; out.swirlMs = 16000;
  } else if (motion === "think") {
    out.swirlMs = 2800; out.breathMs = 4200; out.breathAmp = 0.02; out.glow = clamp01(out.glow + 0.14); out.core = 0.68;
  }
  return out;
}

/** Số lớp "giọt" tạo rìa hữu cơ. */
export const BLOBS = 4;
export interface BlobXf { sx: number; sy: number; rot: number }
export interface FrameXf {
  /** Co giãn của cả khối theo mức mic (nghe). */
  body: number;
  /** Độ sáng lõi 0..1. */
  core: number;
  blobs: BlobXf[];
}

const TAU = Math.PI * 2;
const PERIOD = [880, 1130, 760, 1010] as const;
const PHASE = [0, 1.7, 3.3, 4.9] as const;

/** Nhịp giọng nói giả lập (không có tín hiệu âm thanh của giọng đọc ở đây): cụm câu chậm × âm tiết ~4,6 Hz, luôn trong 0..1. */
export function speechEnvelope(tMs: number): number {
  const phrase = 0.5 + 0.5 * Math.sin((TAU * tMs) / 2300 + 1.1);
  const syll = Math.abs(Math.sin((Math.PI * tMs) / 217));
  return clamp01(0.28 + 0.72 * phrase * (0.5 + 0.5 * syll));
}

/** Phép biến đổi của khung hình tại thời điểm `tMs` (ms từ lúc bắt đầu vòng lặp). `level` là mức mic ĐÃ làm mượt (0..1). */
export function frameTransforms(p: OrbParams, tMs: number, level: number): FrameXf {
  const lv = shapeLevel(level);
  const blobs: BlobXf[] = [];
  const speak = p.motion === "speak";
  // Khi nói, biên độ theo nhịp âm tiết; khi nghe, rìa chỉ lay nhẹ theo mức mic.
  const amp = speak ? p.waveAmp * speechEnvelope(tMs) : p.motion === "listen" ? 0.04 * lv : 0;
  for (let i = 0; i < BLOBS; i++) {
    const per = PERIOD[i]! * (speak ? 1 : 2.4);
    const ph = PHASE[i]!;
    blobs.push({
      sx: 1 + amp * Math.sin((TAU * tMs) / per + ph),
      sy: 1 + amp * Math.cos((TAU * tMs) / (per * 0.87) + ph * 1.7),
      rot: amp * 90 * Math.sin((TAU * tMs) / (per * 1.3) + ph * 0.6),
    });
  }
  const body = p.motion === "listen" ? 1 + p.levelGain * lv : speak ? 1 + 0.025 * speechEnvelope(tMs) : 1;
  const core = clamp01(p.motion === "listen" ? lerp(p.core, 1, lv) : speak ? lerp(p.core, 1, speechEnvelope(tMs) * 0.6) : p.core);
  return { body, core, blobs };
}

/** Làm mượt mức mic: lên nhanh (≈60 ms), xuống chậm (≈240 ms). Bước thời gian dài vẫn ổn định (không vượt quá đích). */
export function followLevel(prev: number, target: number, dtMs: number): number {
  const t = clamp01(target), dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
  const tau = t > prev ? 60 : 240;
  const k = 1 - Math.exp(-dt / tau);
  return clamp01(prev + (t - prev) * k);
}

/**
 * Mức khẩn của thông báo để Orb gợn, suy từ snapshot khi main chưa báo: có yêu cầu quyền chờ → 4; thông báo đang bung
 * (trọng tài `notice`) → mức ưu tiên của hoạt động chính (tối thiểu 1); còn lại 0 (hoạt động nền không làm Orb gợn mãi).
 */
export function attentionOf(i: { permissionsPending: number; arbMode?: "none" | "compact" | "notice"; primaryPriority?: number }): OrbProps["attention"] {
  if (i.permissionsPending > 0) return 4;
  if (i.arbMode === "notice") {
    const p = Math.round(i.primaryPriority ?? 1);
    return (p >= 4 ? 4 : p <= 1 ? 1 : p) as OrbProps["attention"];
  }
  return 0;
}

/** Nhãn trạng thái cho aria-label / tooltip (khóa, chuỗi nằm ở labels.ts). */
export type OrbStatusKey = "idle" | "listening" | "speaking" | "thinking";
export const statusKeyOf = (a: SmartAssistantState): OrbStatusKey => (a === "listening" ? "listening" : a === "speaking" ? "speaking" : a === "thinking" ? "thinking" : "idle");

/** CSS biến (chuỗi) của tham số: Orb đặt lên phần tử gốc; CSS đọc ra. Tất cả số, không màu/px cứng. */
export function paramVars(p: OrbParams): Record<string, string> {
  const ms = (v: number) => `${Math.round(v)}ms`;
  return {
    "--sorb-breath": ms(p.breathMs), "--sorb-breath-amp": String(p.breathAmp),
    "--sorb-ripple": ms(p.rippleMs), "--sorb-pulse": ms(p.pulseMs), "--sorb-pulse-amp": String(p.pulseAmp),
    "--sorb-swirl": ms(p.swirlMs), "--sorb-glow": String(round3(p.glow)), "--sorb-ring": String(round3(p.ring)),
    "--sorb-core": String(round3(p.core)), "--sorb-ring-w": `${p.ringWidth}px`,
  };
}
const round3 = (v: number) => Math.round(v * 1000) / 1000;
