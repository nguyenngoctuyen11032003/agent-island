/**
 * Tính tương phản màu theo WCAG 2.x (Prompt 11.3): thuần, không phụ thuộc DOM.
 * AA: chữ thường >= 4.5:1; chữ lớn (>= 24px hoặc >= 18.66px đậm) và icon/thành phần giao diện >= 3:1.
 */
export interface Rgba { r: number; g: number; b: number; a: number }

const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], lime: [0, 255, 0], green: [0, 128, 0], blue: [0, 0, 255],
  yellow: [255, 255, 0], cyan: [0, 255, 255], aqua: [0, 255, 255], magenta: [255, 0, 255], fuchsia: [255, 0, 255],
  gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192], orange: [255, 165, 0], purple: [128, 0, 128],
  maroon: [128, 0, 0], navy: [0, 0, 128], teal: [0, 128, 128], olive: [128, 128, 0],
};

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

function channel(tok: string): number {
  const t = tok.trim();
  if (t.endsWith("%")) return clamp(Math.round((parseFloat(t) / 100) * 255), 0, 255);
  return clamp(Math.round(parseFloat(t)), 0, 255);
}

function alphaOf(tok: string | undefined): number {
  if (tok == null) return 1;
  const t = tok.trim();
  const v = t.endsWith("%") ? parseFloat(t) / 100 : parseFloat(t);
  return Number.isFinite(v) ? clamp(v, 0, 1) : 1;
}

/** Phân tích #rgb, #rgba, #rrggbb, #rrggbbaa, rgb()/rgba() (dấu phẩy hoặc khoảng trắng, alpha sau "/") và vài tên màu cơ bản. Sai định dạng -> null. */
export function parseColor(input: string): Rgba | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (s[0] === "#") {
    const h = s.slice(1);
    if (!/^[0-9a-f]+$/.test(h)) return null;
    if (h.length === 3 || h.length === 4) {
      const [r, g, b, a] = [...h].map((c) => parseInt(c + c, 16));
      return { r: r!, g: g!, b: b!, a: h.length === 4 ? a! / 255 : 1 };
    }
    if (h.length === 6 || h.length === 8) {
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
    }
    return null;
  }
  const m = /^rgba?\(\s*([^)]*)\)$/.exec(s);
  if (m) {
    const body = m[1]!.trim();
    const [colors, slashAlpha] = body.split("/").map((x) => x.trim());
    const parts = colors!.split(/[\s,]+/).filter(Boolean);
    if (parts.length < 3 || parts.length > 4) return null;
    const nums = parts.slice(0, 3).map(channel);
    if (nums.some((n) => Number.isNaN(n))) return null;
    return { r: nums[0]!, g: nums[1]!, b: nums[2]!, a: alphaOf(slashAlpha ?? parts[3]) };
  }
  const named = NAMED[s];
  return named ? { r: named[0], g: named[1], b: named[2], a: 1 } : null;
}

/** Chồng màu có alpha lên nền (nền được coi là đặc; nếu nền cũng có alpha thì chồng tiếp lên đen... không đoán: dùng kênh màu như đã cho). */
export function composite(fg: Rgba, bg: Rgba): Rgba {
  const a = clamp(fg.a, 0, 1);
  return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 };
}

function lin(c: number): number {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** Độ sáng tương đối WCAG của màu đặc. */
export function luminance(c: Rgba): number {
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** Tỉ lệ tương phản (1..21) của chữ `fg` trên nền `bg`; fg có alpha thì chồng lên bg trước. Màu sai -> NaN. */
export function contrastRatio(fg: string, bg: string): number {
  const f = parseColor(fg), b = parseColor(bg);
  if (!f || !b) return NaN;
  const bgSolid = composite(b, { r: 0, g: 0, b: 0, a: 1 });
  const l1 = luminance(composite(f, bgSolid)), l2 = luminance(bgSolid);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

export const AA_NORMAL = 4.5;
export const AA_LARGE = 3;

/** Đạt AA? `large` = chữ lớn hoặc icon/thành phần giao diện (ngưỡng 3:1). Màu sai -> false. */
export function meetsAA(fg: string, bg: string, opts: { large?: boolean } = {}): boolean {
  const r = contrastRatio(fg, bg);
  return Number.isFinite(r) && r >= (opts.large ? AA_LARGE : AA_NORMAL);
}

/** Làm sáng/tối `fg` (trộn với trắng/đen) tới khi đạt `target` trên `bg`; trả #rrggbb gần nhất với màu gốc. Dùng để đề xuất giá trị token. */
export function suggestForeground(fg: string, bg: string, target = AA_NORMAL): string | null {
  const f = parseColor(fg), b = parseColor(bg);
  if (!f || !b) return null;
  if (contrastRatio(fg, bg) >= target) return toHex(f);
  const bgL = luminance(composite(b, { r: 0, g: 0, b: 0, a: 1 }));
  const toward = bgL < 0.5 ? 255 : 0; // nền tối -> sáng hơn, nền sáng -> tối hơn
  for (let t = 0.01; t <= 1.0001; t += 0.01) {
    const c: Rgba = { r: f.r + (toward - f.r) * t, g: f.g + (toward - f.g) * t, b: f.b + (toward - f.b) * t, a: 1 };
    const hex = toHex(c);
    if (contrastRatio(hex, bg) >= target) return hex;
  }
  return toHex({ r: toward, g: toward, b: toward, a: 1 });
}

export function toHex(c: Rgba): string {
  const h = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
