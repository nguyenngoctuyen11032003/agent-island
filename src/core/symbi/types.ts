// Thú cưng theo chuột (Venom, mèo đen, chó con) và con trỏ mực: kiểu, cài đặt, bảng màu. Không phụ thuộc Electron hay DOM.

export const SYMBI_ENERGIES = ["white", "gold", "green", "blue", "violet", "red"] as const;
export const SYMBI_SOUNDS = ["off", "subtle", "full"] as const;
export const SYMBI_MODES = ["follow", "corner"] as const;
export const SYMBI_KINDS = ["venom", "cat", "dog"] as const;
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
export const DEFAULT_SYMBI: SymbiSettings = { cursor: false, pet: false, kind: "venom", mode: "follow", size: 100, tendrils: 8, energy: "white", sound: "off", sleepSec: 30, hideFullscreen: true };

export type SymbiAct = "idle" | "move" | "run" | "grip" | "charge" | "scroll" | "load" | "roar" | "purr" | "dizzy" | "rest" | "sleep" | "wake";
/** việc tự làm lúc rảnh: nhìn quanh, chải chuốt (mèo liếm chân, chó gãi tai, Venom gợn mình), vươn vai (chó: chúi mời chơi), rình rồi vồ, đánh hơi, cọ vào con trỏ, ngáp */
export const SYMBI_WHIMS = ["gaze", "groom", "stretch", "stalk", "sniff", "nuzzle", "yawn"] as const;
export type SymbiWhim = (typeof SYMBI_WHIMS)[number];
/** giây của từng việc */
export const WHIM_SEC: Record<SymbiWhim, number> = { gaze: 2.4, groom: 3, stretch: 2.2, stalk: 2.1, sniff: 1.9, nuzzle: 2.6, yawn: 1.7 };
/** rình tới mốc này thì vồ */
export const POUNCE_AT = 0.66;
export type SymbiButton = "left" | "right" | "middle";
export type SymbiShape = "arrow" | "text" | "wait" | "hidden";
/** các tương tác bấm thử được trong Cài đặt */
export const SYMBI_DEMOS = ["move", "left", "right", "middle", "grip", "charge", "scroll", "load", "roar", "purr", "dizzy", "sleep", "play"] as const;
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
  /** việc đang tự làm khi `act` là idle, và tiến độ 0..1 của nó */
  whim: SymbiWhim | null; wu: number;
  /** điểm đang để mắt tới (con trỏ, hoặc chỗ khác khi nhìn quanh) */
  gx: number; gy: number;
  /** thể lực 0..1 (chạy nhiều thì tụt, nghỉ thì hồi), gắn bó 0..1 (được vuốt ve thì tăng), cảnh giác 0..1 (bị bấm dồn thì tăng) */
  energy: number; bond: number; wary: number;
}

export type Rgb = readonly [number, number, number];
export const SYMBI_INK: Rgb = [6, 7, 10];
export const SYMBI_SHEEN: Rgb = [58, 64, 80];
/** Venom: đen tuyền, vệt bóng, viền tách nền (cùng tông với tua ở đảo thu nhỏ) */
export const VENOM_BLACK: Rgb = [4, 4, 6];
export const VENOM_GLOSS: Rgb = [226, 230, 238];
export const VENOM_RIM: Rgb = [150, 156, 172];
/** mèo đen, chó con: màu lông, viền nhãn dán */
export const STICKER: Rgb = [248, 248, 244];
export const PUP_COAT: Rgb = [214, 148, 84];
export const PUP_SHADE: Rgb = [186, 118, 60];
export const PUP_EAR: Rgb = [122, 74, 44];
export const PUP_CREAM: Rgb = [255, 240, 216];
export const PUP_LINE: Rgb = [74, 42, 26];
/** lời trong bong bóng khi kêu */
export const PET_SAYS: Record<SymbiKind, { vi: string; en: string }> = { venom: { vi: "", en: "" }, cat: { vi: "Meo!", en: "Meow!" }, dog: { vi: "Gâu!", en: "Woof!" } };
/** màu mặc định hợp với từng nhân vật */
export const SYMBI_NATURAL: Record<SymbiKind, SymbiEnergy> = { venom: "white", cat: "gold", dog: "gold" };
/** con trỏ mực: chàm đậm, chàm */
export const MUC_DEEP: Rgb = [26, 20, 62];
export const MUC_BODY: Rgb = [72, 56, 150];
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
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  // bản trước gọi Venom là "ink" và tô xanh: đổi sang tên mới, màu xanh mặc định cũ thành mắt trắng
  const r = src.kind === "ink" ? { ...src, kind: "venom", energy: src.energy === "blue" || src.energy === undefined ? "white" : src.energy } : src;
  return {
    cursor: flag(r.cursor, fb.cursor), pet: flag(r.pet, fb.pet), kind: one(r.kind, SYMBI_KINDS, fb.kind), mode: one(r.mode, SYMBI_MODES, fb.mode),
    size: num(r.size, ...SYMBI_LIMITS.size, fb.size), tendrils: num(r.tendrils, ...SYMBI_LIMITS.tendrils, fb.tendrils),
    energy: one(r.energy, SYMBI_ENERGIES, fb.energy), sound: one(r.sound, SYMBI_SOUNDS, fb.sound),
    sleepSec: num(r.sleepSec, ...SYMBI_LIMITS.sleepSec, fb.sleepSec), hideFullscreen: flag(r.hideFullscreen, fb.hideFullscreen),
  };
}
