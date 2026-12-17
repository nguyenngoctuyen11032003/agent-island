import { WCAG_AA_LARGE, WCAG_AA_NORMAL } from "./ent-types";

/**
 * Màu theo ảnh bìa + bảo đảm tương phản WCAG 2.x (logic thuần, không DOM/canvas: renderer đưa pixel RGBA vào).
 * Công thức: https://www.w3.org/TR/WCAG21/#dfn-relative-luminance và #dfn-contrast-ratio.
 */

export type RGB = readonly [number, number, number];
export interface ArtTheme {
  /** Màu nhấn (sóng âm, thanh tiến độ, nút): đạt ≥ 3:1 trên `deep` (thành phần đồ họa/chữ lớn). */
  accent: string;
  /** Nền tối của island: đủ tối để chữ sáng đạt AA. */
  deep: string;
  /** Quầng sáng (rgba, có độ trong suốt), không dùng để đặt chữ. */
  glow: string;
  /** Màu chữ: đạt ≥ 4,5:1 trên `deep`. */
  text: string;
}

const clamp255 = (n: number) => Math.max(0, Math.min(255, Math.round(n)));

export function hexToRgb(hex: string): RGB {
  let h = String(hex ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(h)) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) return [0, 0, 0];
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(rgb: RGB): string {
  return "#" + rgb.map((v) => clamp255(v).toString(16).padStart(2, "0")).join("");
}

const toRgb = (c: string | RGB): RGB => (typeof c === "string" ? hexToRgb(c) : c);

/** Độ sáng tương đối 0 (đen) .. 1 (trắng). Nhận "#rgb"/"#rrggbb" hoặc [r,g,b] 0..255. */
export function relativeLuminance(c: string | RGB): number {
  const [r, g, b] = toRgb(c).map((v) => {
    const s = clamp255(v) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Tỷ lệ tương phản 1..21 (không phụ thuộc thứ tự hai màu). */
export function contrastRatio(a: string | RGB, b: string | RGB): number {
  const la = relativeLuminance(a), lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Trộn `from` về phía `to` ít nhất có thể để đạt `min` so với `ref`; undefined nếu cả đoạn không đạt. */
function minimalShift(from: RGB, to: RGB, ref: RGB, min: number): RGB | undefined {
  const at = (k: number) => mix(from, to, k / 255).map(clamp255) as unknown as RGB;
  if (contrastRatio(at(255), ref) < min) return undefined;
  let lo = 0, hi = 255;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (contrastRatio(at(mid), ref) >= min) hi = mid; else lo = mid + 1;
  }
  return at(lo);
}

/** Chỉnh `moving` (sáng hơn hoặc tối hơn, đổi ít nhất, giữ sắc độ) để tương phản với `fixed` ≥ `min`. */
function adjust(moving: string, fixed: string, min: number): string {
  const m = hexToRgb(moving), f = hexToRgb(fixed);
  const target = Math.min(21, Math.max(1, min));
  if (contrastRatio(m, f) >= target) return rgbToHex(m);
  const WHITE: RGB = [255, 255, 255], BLACK: RGB = [0, 0, 0];
  // Ưu tiên hướng ra xa nền (nền tối → làm sáng; nền sáng → làm tối); không đạt thì thử hướng còn lại.
  const lightFirst = relativeLuminance(f) < 0.18;
  const order = lightFirst ? [WHITE, BLACK] : [BLACK, WHITE];
  for (const to of order) {
    const r = minimalShift(m, to, f, target);
    if (r) return rgbToHex(r);
  }
  // Không màu nào đạt (ví dụ nền xám giữa, min quá cao): trả trắng/đen tốt hơn.
  return contrastRatio(WHITE, f) >= contrastRatio(BLACK, f) ? "#ffffff" : "#000000";
}

/** Chỉnh màu CHỮ `fg` tối thiểu để tương phản với nền `bg` ≥ `min` (mặc định AA thường 4,5). Trả hex. */
export function ensureContrast(fg: string, bg: string, min: number = WCAG_AA_NORMAL): string {
  return adjust(fg, bg, min);
}

/** Ngược lại: giữ chữ `fg`, chỉnh NỀN `bg` tối thiểu cho đạt `min`. Trả hex. */
export function ensureContrastBg(fg: string, bg: string, min: number = WCAG_AA_NORMAL): string {
  return adjust(bg, fg, min);
}

// ---------------------------------------------------------------- Màu chủ đạo từ pixel

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const hh = (((h % 360) + 360) % 360) / 360;
  const ss = Math.max(0, Math.min(1, s)), ll = Math.max(0, Math.min(1, l));
  if (ss === 0) return [ll * 255, ll * 255, ll * 255].map(clamp255) as unknown as RGB;
  const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss, p = 2 * ll - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p;
  };
  return [f(hh + 1 / 3) * 255, f(hh) * 255, f(hh - 1 / 3) * 255].map(clamp255) as unknown as RGB;
}

const MAX_SAMPLES = 4096;

/**
 * Màu chủ đạo (hex) của ảnh RGBA: lượng tử hóa 5 bit/kênh, bỏ pixel gần trong suốt (alpha < 128),
 * gần xám (bão hòa < 0,18) và quá tối/quá sáng; mỗi pixel nặng hơn theo độ bão hòa.
 * Trả null khi không còn pixel "có màu" (ảnh đơn sắc/xám/trong suốt): người gọi dùng màu trung tính.
 */
export function dominantColor(pixels: ArrayLike<number>, w: number, h: number): string | null {
  const width = Math.max(0, Math.floor(Number(w) || 0)), height = Math.max(0, Math.floor(Number(h) || 0));
  const n = Math.min(width * height, Math.floor(pixels.length / 4));
  if (n <= 0) return null;
  const step = Math.max(1, Math.floor(n / MAX_SAMPLES));
  const buckets = new Map<number, { w: number; r: number; g: number; b: number }>();
  for (let i = 0; i < n; i += step) {
    const o = i * 4;
    if ((pixels[o + 3] ?? 0) < 128) continue;
    const r = clamp255(pixels[o]!), g = clamp255(pixels[o + 1]!), b = clamp255(pixels[o + 2]!);
    const [, s, l] = rgbToHsl(r, g, b);
    if (s < 0.18 || l < 0.08 || l > 0.95) continue;
    const wt = s * (1 - Math.abs(2 * l - 1)) + 0.05;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const e = buckets.get(key);
    if (e) { e.w += wt; e.r += r * wt; e.g += g * wt; e.b += b * wt; } else buckets.set(key, { w: wt, r: r * wt, g: g * wt, b: b * wt });
  }
  let best: { w: number; r: number; g: number; b: number } | undefined;
  for (const e of buckets.values()) if (!best || e.w > best.w) best = e;
  if (!best) return null;
  return rgbToHex([best.r / best.w, best.g / best.w, best.b / best.w]);
}

/** Màu trung tính (xám xanh) khi ảnh không có màu nổi bật. */
const NEUTRAL: readonly [number, number] = [220, 0.1];

/**
 * Bảng màu cho island từ pixel ảnh bìa. LUÔN đạt: `text` trên `deep` ≥ 4,5:1 và `accent` trên `deep` ≥ 3:1.
 * Pixel là RGBA phẳng (như ImageData.data) kích thước w×h.
 */
export function artTheme(pixels: ArrayLike<number>, w: number, h: number): ArtTheme {
  const dom = dominantColor(pixels, w, h);
  const [hue, sat] = dom ? rgbToHsl(...hexToRgb(dom)) : NEUTRAL;
  const s = Math.max(sat, dom ? 0.55 : NEUTRAL[1]);
  let deep = rgbToHex(hslToRgb(hue, Math.min(0.6, sat * 0.7), 0.14));
  let accent = rgbToHex(hslToRgb(hue, s, 0.68));
  let text = rgbToHex(hslToRgb(hue, Math.min(0.5, sat), 0.95));
  const glow = (([r, g, b]) => `rgba(${r}, ${g}, ${b}, 0.45)`)(hslToRgb(hue, s, 0.55));
  text = ensureContrast(text, deep, WCAG_AA_NORMAL);
  accent = ensureContrast(accent, deep, WCAG_AA_LARGE);
  // Phòng hờ (không xảy ra với nền l=0,14): nếu chữ vẫn chưa đạt thì tối nền thêm thay vì để vi phạm.
  if (contrastRatio(text, deep) < WCAG_AA_NORMAL) deep = ensureContrastBg(text, deep, WCAG_AA_NORMAL);
  if (contrastRatio(accent, deep) < WCAG_AA_LARGE) accent = ensureContrast(accent, deep, WCAG_AA_LARGE);
  return { accent, deep, glow, text };
}
