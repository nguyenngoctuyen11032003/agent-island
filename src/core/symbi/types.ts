// Thú cưng theo chuột (Mực, mèo đen) và con trỏ mực: kiểu, cài đặt, bảng màu. Không phụ thuộc Electron hay DOM.

export const SYMBI_ENERGIES = ["white", "gold", "green", "blue", "violet", "red"] as const;
export const SYMBI_SOUNDS = ["off", "subtle", "full"] as const;
export const SYMBI_MODES = ["follow", "corner"] as const;
export const SYMBI_KINDS = ["ink", "cat"] as const;
export type SymbiEnergy = (typeof SYMBI_ENERGIES)[number];
export type SymbiSound = (typeof SYMBI_SOUNDS)[number];
export type SymbiKind = (typeof SYMBI_KINDS)[number];
export type SymbiMode = (typeof SYMBI_MODES)[number];

export interface SymbiSettings {
  /** đổi bộ con trỏ Windows sang con trỏ mực */
  cursor: boolean;
  /** hiện thú cưng trên màn hình */
  pet: boolean;
  /** nhân vật */
  kind: SymbiKind;
  /** đi theo chuột, hoặc nằm ở góc dưới phải màn hình */
  mode: SymbiMode;
  /** cỡ sinh vật (%) */
  size: number;
  tendrils: number;
  energy: SymbiEnergy;
  sound: SymbiSound;
  /** số giây không dùng chuột thì ngủ */
  sleepSec: number;
  hideFullscreen: boolean;
}
export const SYMBI_LIMITS = { size: [50, 200], tendrils: [4, 10], sleepSec: [10, 300] } as const;
export const DEFAULT_SYMBI: SymbiSettings = { cursor: false, pet: false, kind: "ink", mode: "follow", size: 100, tendrils: 8, energy: "blue", sound: "off", sleepSec: 30, hideFullscreen: true };

export type SymbiAct = "idle" | "move" | "run" | "grip" | "charge" | "scroll" | "load" | "roar" | "purr" | "dizzy" | "rest" | "sleep" | "wake";
export type SymbiButton = "left" | "right" | "middle";
export type SymbiShape = "arrow" | "text" | "wait" | "hidden";
/** các tương tác bấm thử được trong Cài đặt */
export const SYMBI_DEMOS = ["move", "left", "right", "middle", "grip", "charge", "scroll", "load", "roar", "purr", "dizzy", "sleep"] as const;
export type SymbiDemo = (typeof SYMBI_DEMOS)[number];

/** Một khung: não (main) tính, lớp phủ vẽ. Toạ độ là DIP trên màn hình. */
export interface SymbiFrame {
  dt: number;
  x: number; y: number; vx: number; vy: number;
  /** con trỏ */
  cx: number; cy: number;
  act: SymbiAct;
  /** giây kể từ khi vào `act` */
  at: number;
  /** 0 = tan hết, 1 = đủ hình */
  life: number;
  /** 0 = xúc tu duỗi, 1 = thu hết */
  curl: number;
  /** 0 = cỡ thường, 1 = nép nhỏ nhất (đang gõ chữ, có menu) */
  small: number;
  /** tốc độ cuộn có dấu, vòng/giây */
  spin: number;
  /** 0..1 khi nhấn giữ */
  charge: number;
  hits: SymbiButton[];
  /** giảm chuyển động */
  calm: boolean;
}

export type Rgb = readonly [number, number, number];
/** thân, ánh bóng, và màu năng lượng (sáng, đậm) */
export const SYMBI_INK: Rgb = [6, 7, 10];
export const SYMBI_SHEEN: Rgb = [58, 64, 80];
/** Mực: chàm đậm, chàm, bụng xanh ngọc, ánh bóng */
export const MUC_DEEP: Rgb = [26, 20, 62];
export const MUC_BODY: Rgb = [72, 56, 150];
export const MUC_BELLY: Rgb = [36, 128, 152];
export const MUC_GLOSS: Rgb = [206, 200, 255];
export const SYMBI_TOOTH: Rgb = [250, 250, 244];
export const SYMBI_MAW: Rgb = [74, 10, 18];
export const SYMBI_TONGUE: Rgb = [226, 58, 76];
export const SYMBI_ENERGY: Record<SymbiEnergy, { light: Rgb; deep: Rgb }> = {
  white: { light: [244, 247, 252], deep: [150, 162, 184] },
  gold: { light: [255, 226, 128], deep: [246, 160, 32] },
  green: { light: [204, 255, 184], deep: [70, 204, 92] },
  blue: { light: [196, 236, 255], deep: [44, 150, 255] },
  violet: { light: [232, 214, 255], deep: [146, 84, 255] },
  red: { light: [255, 222, 214], deep: [255, 62, 62] },
};

const num = (v: unknown, lo: number, hi: number, fb: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fb);
const one = <T extends string>(v: unknown, all: readonly T[], fb: T): T => (all.includes(v as T) ? (v as T) : fb);
const flag = (v: unknown, fb: boolean) => (typeof v === "boolean" ? v : fb);

/** Dữ liệu chưa tin cậy (tệp cài đặt, renderer) thành cài đặt hợp lệ. */
export function normalizeSymbi(raw: unknown, fb: SymbiSettings = DEFAULT_SYMBI): SymbiSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    cursor: flag(r.cursor, fb.cursor), pet: flag(r.pet, fb.pet), kind: one(r.kind, SYMBI_KINDS, fb.kind), mode: one(r.mode, SYMBI_MODES, fb.mode),
    size: num(r.size, ...SYMBI_LIMITS.size, fb.size), tendrils: num(r.tendrils, ...SYMBI_LIMITS.tendrils, fb.tendrils),
    energy: one(r.energy, SYMBI_ENERGIES, fb.energy), sound: one(r.sound, SYMBI_SOUNDS, fb.sound),
    sleepSec: num(r.sleepSec, ...SYMBI_LIMITS.sleepSec, fb.sleepSec), hideFullscreen: flag(r.hideFullscreen, fb.hideFullscreen),
  };
}
