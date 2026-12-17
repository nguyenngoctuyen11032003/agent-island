/**
 * Token cho JS (framer-motion / motion One, tính toán bố cục). Giá trị PHẢI khớp tokens.css (test tests/design/tokens-sync.test.ts).
 * Chỉ animate transform và opacity (Prompt 11.2).
 */
export const DUR = { instant: 80, fast: 120, base: 220, slow: 380 } as const;
/** Lò xo cho thay đổi kích thước/vị trí; thời lượng cảm nhận 220–380 ms tùy khoảng cách. */
export const SPRING = {
  /** Đổi cỡ gần (pill ↔ mở vừa). */
  snappy: { type: "spring", stiffness: 520, damping: 38, mass: 0.9 },
  /** Đổi cỡ xa (mở rộng). */
  smooth: { type: "spring", stiffness: 320, damping: 34, mass: 1 },
  /** Nảy nhẹ cho bong bóng phụ. */
  bubble: { type: "spring", stiffness: 420, damping: 26, mass: 0.8 },
} as const;
export const EASE = {
  out: [0.22, 1, 0.36, 1],
  in: [0.64, 0, 0.78, 0],
  inOut: [0.65, 0, 0.35, 1],
} as const;
/** Thời lượng theo khoảng cách (px) của thay đổi kích thước: 220–380 ms. */
export function durForDistance(px: number): number {
  const d = Math.min(1, Math.abs(px) / 400);
  return Math.round(DUR.base + (DUR.slow - DUR.base) * d);
}
/** Cross-fade nội dung: mờ nhẹ + dịch rất ngắn. */
export const CROSSFADE = { duration: DUR.fast / 1000, blurPx: 4, shiftPx: 4 } as const;
/** Giảm chuyển động: fade ngắn 120 ms thay lò xo. */
export const REDUCED = { duration: DUR.fast / 1000, ease: "linear" } as const;
export const SPACING = [0, 4, 8, 12, 16, 20, 24, 32, 40] as const;
export const HIT_MIN = 44;
export const TYPE_SCALE = { caption: 11, body: 13, title: 15, headline: 18, display: 24 } as const;
/** Thêm ở M7 (đồng bộ tokens.css): nút nhỏ hiển thị 32 px (vùng bấm vẫn HIT_MIN), vòng focus 2 px, độ mờ khi vô hiệu, co khi nhấn. */
export const HIT_SM = 32;
export const FOCUS_WIDTH = 2;
export const DISABLED_OPACITY = 0.45;
export const PRESS_SCALE = 0.96;
export const TEXT_SCALE = { min: 1, max: 2 } as const;
