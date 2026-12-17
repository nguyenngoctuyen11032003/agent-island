// Độ tương phản WCAG cho giao diện tô theo màu bìa (M5-ui). Hàm thuần, không phụ thuộc DOM.
// DỰ PHÒNG: khi src/core/art-contrast.ts (agent media) có trên main, người tích hợp đổi import của MediaTab.tsx sang bản core (xem NOTES/ent-ui.md).
import { WCAG_AA_LARGE, WCAG_AA_NORMAL } from "../../core/ent-types";

export interface RGB { r: number; g: number; b: number }

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Đọc "#rgb", "#rrggbb", "rgb(r g b)" / "rgb(r, g, b)" và "hsl(h s% l% [/ a])" / "hsl(h, s%, l%)". Không đọc được → null. */
export function parseColor(input: string): RGB | null {
  const s = String(input ?? "").trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) { const h = m[1]!; return { r: parseInt(h[0]! + h[0]!, 16), g: parseInt(h[1]! + h[1]!, 16), b: parseInt(h[2]! + h[2]!, 16) }; }
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
  if (m) { const h = m[1]!; return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) }; }
  m = /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/.exec(s);
  if (m) return { r: clamp(Math.round(+m[1]!), 0, 255), g: clamp(Math.round(+m[2]!), 0, 255), b: clamp(Math.round(+m[3]!), 0, 255) };
  m = /^hsla?\(\s*(-?\d+(?:\.\d+)?)(?:deg)?[\s,]+(\d+(?:\.\d+)?)%[\s,]+(\d+(?:\.\d+)?)%(?:\s*[,/]\s*[\d.]+%?)?\s*\)$/.exec(s);
  if (m) return hslToRgb(+m[1]!, +m[2]! / 100, +m[3]! / 100);
  return null;
}

export function hslToRgb(h: number, s: number, l: number): RGB {
  const hh = ((h % 360) + 360) % 360, ss = clamp(s, 0, 1), ll = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * ll - 1)) * ss, x = c * (1 - Math.abs(((hh / 60) % 2) - 1)), m = ll - c / 2;
  const [r, g, b] = hh < 60 ? [c, x, 0] : hh < 120 ? [x, c, 0] : hh < 180 ? [0, c, x] : hh < 240 ? [0, x, c] : hh < 300 ? [x, 0, c] : [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

export function rgbToHsl({ r, g, b }: RGB): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}

export const toHex = ({ r, g, b }: RGB): string => `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("")}`;

/** Độ sáng tương đối theo WCAG 2.x (0 đen … 1 trắng). */
export function luminance({ r, g, b }: RGB): number {
  const f = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** Tỉ lệ tương phản 1..21. Màu không đọc được → 1 (coi như không đạt). */
export function contrastRatio(a: string | RGB, b: string | RGB): number {
  const x = typeof a === "string" ? parseColor(a) : a, y = typeof b === "string" ? parseColor(b) : b;
  if (!x || !y) return 1;
  const la = luminance(x), lb = luminance(y);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Trả về màu gần `fg` nhất (giữ sắc độ, chỉ đổi độ sáng) sao cho tương phản với `bg` ≥ `min`. Đã đạt thì giữ nguyên (dạng #rrggbb).
 * Không tìm được trong dải độ sáng thì dùng trắng/đen, cái nào tương phản hơn. Màu không đọc được → trắng hoặc đen theo nền.
 */
export function ensureContrast(fg: string, bg: string, min: number = WCAG_AA_NORMAL): string {
  const back = parseColor(bg) ?? { r: 0, g: 0, b: 0 };
  const front = parseColor(fg);
  const lightBg = luminance(back) > 0.179;
  const fallback = () => (contrastRatio("#ffffff", back) >= contrastRatio("#000000", back) ? "#ffffff" : "#000000");
  if (!front) return fallback();
  if (contrastRatio(front, back) >= min) return toHex(front);
  const [h, s, l] = rgbToHsl(front);
  const dir = lightBg ? -1 : 1;
  for (let step = 1; step <= 100; step++) {
    const nl = l + dir * step * 0.01;
    if (nl < 0 || nl > 1) break;
    const c = hslToRgb(h, s, nl);
    if (contrastRatio(c, back) >= min) return toHex(c);
  }
  return fallback();
}

/** Màu bìa như `ArtColor` của art.ts (chỉ cần accent/deep, dạng chuỗi CSS). */
export interface ArtLike { accent: string; deep: string }

export interface ArtTheme {
  /** Nền dùng để tính (màu sáng hơn trong deep và nền thẻ: đạt ở nền sáng nhất thì đạt ở mọi nền giữa). */
  bg: string;
  /** Chữ chính (thời gian, tên). ≥ 4,5. */
  text: string;
  /** Chữ phụ (nghệ sĩ, nhãn). ≥ 4,5. */
  sub: string;
  /** Thanh tiến trình / sóng: phần tô ≥ 3 (thành phần giao diện, WCAG 1.4.11). */
  bar: string;
  /** Phần thanh chưa chạy (nền thanh), tương phản ≥ 1,3 với nền để thấy được. */
  track: string;
  /** Màu chữ đặt TRÊN phần tô `bar` (nút/chip đang chọn): trắng hoặc đen, luôn ≥ 4,5 với `bar`. */
  onBar: string;
  /** Tất cả cặp đều đạt ngưỡng. */
  ok: boolean;
}

/** Nền thẻ mặc định của island (--card trong island.css). */
export const CARD_BG = "#131318";

/** Bảng màu chữ/thanh theo bìa, luôn đạt WCAG AA trên nền thẻ tô (deep) và nền thẻ gốc. */
export function artTheme(col: ArtLike | null | undefined, card: string = CARD_BG): ArtTheme {
  const deep = col ? parseColor(col.deep) : null, base = parseColor(card) ?? { r: 19, g: 19, b: 24 };
  const bgRgb = deep && luminance(deep) > luminance(base) ? deep : base;
  const bg = toHex(bgRgb);
  const accent = col?.accent ?? "#ffffff";
  const text = ensureContrast("#f2f2f5", bg, WCAG_AA_NORMAL);
  const sub = ensureContrast(accent, bg, WCAG_AA_NORMAL);
  const bar = ensureContrast(accent, bg, WCAG_AA_LARGE);
  const [h, s] = rgbToHsl(parseColor(accent) ?? { r: 255, g: 255, b: 255 });
  const track = toHex(hslToRgb(h, Math.min(s, 0.3), luminance(bgRgb) > 0.5 ? 0.78 : 0.22));
  const onBar = contrastRatio("#000000", bar) >= contrastRatio("#ffffff", bar) ? "#000000" : "#ffffff";
  const ok = contrastRatio(text, bg) >= WCAG_AA_NORMAL && contrastRatio(sub, bg) >= WCAG_AA_NORMAL && contrastRatio(bar, bg) >= WCAG_AA_LARGE && contrastRatio(onBar, bar) >= WCAG_AA_NORMAL;
  return { bg, text, sub, bar, track, onBar, ok };
}
