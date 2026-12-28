// Thú cưng theo chuột (Umbra, mèo đen, chó con): kiểu, cài đặt, bảng màu. Không phụ thuộc Electron hay DOM.

export const SYMBI_ENERGIES = ["white", "gold", "green", "blue", "violet", "red"] as const;
export const SYMBI_SOUNDS = ["off", "subtle", "full"] as const;
export const SYMBI_MODES = ["follow", "corner"] as const;
export const SYMBI_KINDS = ["venom", "cat", "dog"] as const;
export type SymbiEnergy = (typeof SYMBI_ENERGIES)[number];
export type SymbiSound = (typeof SYMBI_SOUNDS)[number];
export type SymbiKind = (typeof SYMBI_KINDS)[number];
export type SymbiMode = (typeof SYMBI_MODES)[number];

export interface SymbiSettings {
  /** hiện thú cưng trên màn hình */
  pet: boolean;
  /** thú cưng làm con trỏ: con trỏ Windows thành bóng nhỏ mờ, thú cưng bám sát điểm trỏ (tên khóa giữ từ bản đầu, khi công tắc này giấu hẳn con trỏ) */
  hideCursor: boolean;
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
export const DEFAULT_SYMBI: SymbiSettings = { pet: false, hideCursor: false, kind: "venom", mode: "follow", size: 100, tendrils: 8, energy: "white", sound: "off", sleepSec: 30, hideFullscreen: true };

/** tỉ lệ của thú cưng trên màn hình (1 = cỡ 100%) */
export const petScale = (s: Pick<SymbiSettings, "size">): number => s.size / 100;

export type SymbiAct = "idle" | "move" | "run" | "grip" | "charge" | "scroll" | "load" | "roar" | "purr" | "dizzy" | "rest" | "sleep" | "wake";
/** việc tự làm lúc rảnh: nhìn quanh, chải chuốt (mèo liếm chân, chó gãi tai, Umbra gợn mình), vươn vai (chó: chúi mời chơi), rình rồi vồ, đánh hơi, cọ vào con trỏ, ngáp */
export const SYMBI_WHIMS = ["gaze", "groom", "stretch", "stalk", "sniff", "nuzzle", "yawn"] as const;
export type SymbiWhim = (typeof SYMBI_WHIMS)[number];
/** giây của từng việc */
export const WHIM_SEC: Record<SymbiWhim, number> = { gaze: 2.4, groom: 3, stretch: 2.2, stalk: 2.1, sniff: 1.9, nuzzle: 2.6, yawn: 1.7 };
/** rad/giây: nhịp thở lúc ngủ và nhịp đung đưa khi được vuốt của Umbra. Hình (venom-pet.ts) và tiếng (voice.ts) dùng chung để khớp nhau */
export const VENOM_BREATH = 1.5, VENOM_SWAY = 4.4;
/** rình tới mốc này thì vồ */
export const POUNCE_AT = 0.66;
/** nhấn giữ dồn được chừng này sức (`charge`) thì buông tay mới bật nhảy: bấm chậm tay không làm nó nhảy */
export const LEAP_CHARGE = 0.1;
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
  /** con trỏ đang ở ô chữ hoặc bị ẩn vì gõ phím */
  typing: boolean;
  /** tốc độ cuộn có dấu, vòng/giây */
  spin: number;
  /** 0..1 khi nhấn giữ */
  charge: number;
  /** các nút vừa bấm, ở đúng khung bắt đầu vỗ. Umbra còn ở xa thì giữ lại tới khi chạy tới nơi (tối đa chừng 0,45 giây); mèo, chó vỗ ngay */
  hits: SymbiButton[];
  /** mèo, chó: tiếng vỗ đợi khung bàn chân vỗ (`hits`); không có thì kêu ngay lúc bấm */
  paws?: boolean;
  /** giảm chuyển động */
  calm: boolean;
  /** việc đang tự làm khi `act` là idle, và tiến độ 0..1 của nó */
  whim: SymbiWhim | null; wu: number;
  /** đang tránh menu chuột phải */
  aside?: boolean;
  /** điểm đang để mắt tới (con trỏ, hoặc chỗ khác khi nhìn quanh) */
  gx: number; gy: number;
  /** thể lực 0..1 (chạy nhiều thì tụt, nghỉ thì hồi), gắn bó 0..1 (được vuốt ve thì tăng), cảnh giác 0..1 (bị bấm dồn thì tăng) */
  energy: number; bond: number; wary: number;
  /** nét tâm trạng để hình thể hiện, đều 0..1: heed = đã để ý con trỏ (tai, mắt, tua hướng theo) mà thân chưa đi; huff = vừa bị chọc giận, đang quay đi;
   *  glee = mức vui; quiet = nép lại, yên lặng (đang gõ chữ, có menu, làm việc liên tục) */
  heed: number; huff: number; glee: number; quiet: number;
}

export type Rgb = readonly [number, number, number];
export const SYMBI_INK: Rgb = [6, 7, 10];
export const SYMBI_SHEEN: Rgb = [58, 64, 80];
/** Umbra: đen tuyền, vệt bóng, viền tách nền (cùng tông với tua ở đảo thu nhỏ) */
export const VENOM_BLACK: Rgb = [4, 4, 6];
export const VENOM_GLOSS: Rgb = [226, 230, 238];
export const VENOM_RIM: Rgb = [150, 156, 172];
/** mèo đen, chó con: màu lông, viền nhãn dán */
export const STICKER: Rgb = [248, 248, 244];
/** lời trong bong bóng khi kêu */
export const PET_SAYS: Record<SymbiKind, { vi: string; en: string }> = { venom: { vi: "", en: "" }, cat: { vi: "Meo!", en: "Meow!" }, dog: { vi: "Gâu!", en: "Woof!" } };
/** màu mặc định hợp với từng nhân vật */
export const SYMBI_NATURAL: Record<SymbiKind, SymbiEnergy> = { venom: "white", cat: "gold", dog: "gold" };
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

/** thú cưng đang làm con trỏ: phải bật và đi theo chuột; nằm góc màn hình thì con trỏ Windows giữ nguyên */
export const petAsCursor = (s: SymbiSettings): boolean => s.pet && s.hideCursor && s.mode === "follow";

/** Dữ liệu chưa tin cậy (tệp cài đặt, renderer) thành cài đặt hợp lệ. */
export function normalizeSymbi(raw: unknown, fb: SymbiSettings = DEFAULT_SYMBI): SymbiSettings {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  // bản trước gọi Venom là "ink" và tô xanh: đổi sang tên mới, màu xanh mặc định cũ thành mắt trắng
  const r = src.kind === "ink" ? { ...src, kind: "venom", energy: src.energy === "blue" || src.energy === undefined ? "white" : src.energy } : src;
  return {
    pet: flag(r.pet, fb.pet), hideCursor: flag(r.hideCursor, fb.hideCursor), kind: one(r.kind, SYMBI_KINDS, fb.kind), mode: one(r.mode, SYMBI_MODES, fb.mode),
    size: num(r.size, ...SYMBI_LIMITS.size, fb.size), tendrils: num(r.tendrils, ...SYMBI_LIMITS.tendrils, fb.tendrils),
    energy: one(r.energy, SYMBI_ENERGIES, fb.energy), sound: one(r.sound, SYMBI_SOUNDS, fb.sound),
    sleepSec: num(r.sleepSec, ...SYMBI_LIMITS.sleepSec, fb.sleepSec), hideFullscreen: flag(r.hideFullscreen, fb.hideFullscreen),
  };
}
