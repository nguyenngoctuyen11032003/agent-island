/** Chọn màu (M8, công cụ "eyedropper"): đổi định dạng, danh sách màu gần đây, bảng màu nhanh. Hàm thuần. */

export interface Rgb { r: number; g: number; b: number }
export interface Hsl { h: number; s: number; l: number }
export interface PickedColor { hex: string; rgb: string; hsl: string }

export const RECENT_COLORS_MAX = 10;
const HEX_RE = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

/** Chuẩn hóa về "#rrggbb" chữ thường; không hợp lệ → null. Nhận "#abc", "abc", "#AABBCC". */
export function normalizeHex(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = HEX_RE.exec(v.trim());
  if (!m) return null;
  let h = m[1]!.toLowerCase();
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return "#" + h;
}

export function hexToRgb(hex: string): Rgb | null {
  const n = normalizeHex(hex);
  if (!n) return null;
  return { r: parseInt(n.slice(1, 3), 16), g: parseInt(n.slice(3, 5), 16), b: parseInt(n.slice(5, 7), 16) };
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === R) h = ((G - B) / d) % 6;
    else if (max === G) h = (B - R) / d + 2;
    else h = (R - G) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h: Math.round(h) % 360, s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const S = s / 100, L = l / 100;
  const c = (1 - Math.abs(2 * L - 1)) * S;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = L - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255);
  return { r: to(r), g: to(g), b: to(b) };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  return "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}

/** hex → { hex, rgb: "rgb(12, 34, 56)", hsl: "hsl(210, 64%, 14%)" }; không hợp lệ → null. */
export function describeColor(hex: unknown): PickedColor | null {
  const n = normalizeHex(hex);
  const rgb = n && hexToRgb(n);
  if (!n || !rgb) return null;
  const { h, s, l } = rgbToHsl(rgb);
  return { hex: n, rgb: `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`, hsl: `hsl(${h}, ${s}%, ${l}%)` };
}

/** Thêm màu vào đầu danh sách gần đây: bỏ trùng, tối đa RECENT_COLORS_MAX. Màu sai định dạng bị bỏ qua. */
export function pushRecent(list: readonly string[], hex: unknown, max = RECENT_COLORS_MAX): string[] {
  const n = normalizeHex(hex);
  if (!n) return [...list];
  return [n, ...list.filter((c) => c !== n)].slice(0, max);
}

/** Bảng màu nhanh: 12 sắc độ + 4 mức xám, TÍNH từ HSL (không viết cứng màu trong mã). */
export function quickPalette(): string[] {
  const hues = Array.from({ length: 12 }, (_, i) => rgbToHex(hslToRgb({ h: i * 30, s: 70, l: 55 })));
  const greys = [10, 35, 65, 95].map((l) => rgbToHex(hslToRgb({ h: 0, s: 0, l })));
  return [...hues, ...greys];
}
