/**
 * Chiều cao các trạng thái island theo cỡ chữ (Cài đặt › Giao diện › Cỡ chữ 100–200%, `--ai-text-scale` 1–2).
 * Trước đây viên thuốc (36px), thông báo gọn (46–48px) và trần thông báo xin quyền (336px) là hằng số: chữ 200% bị cắt (dòng phụ của thông báo,
 * nút "Cho phép/Từ chối" của lệnh nguy hiểm). Hàm thuần: nhận hệ số, trả px chẵn; ở 100% trả đúng giá trị gốc nên không đổi gì cho người dùng mặc định.
 */
const even = (n: number): number => Math.ceil(n / 2) * 2;
const clampScale = (s: number): number => (Number.isFinite(s) ? Math.min(2, Math.max(1, s)) : 1);

/** Hệ số cỡ chữ đang áp trên `<html>` (1–2). Không đọc được → 1. */
export function readTextScale(root: Pick<HTMLElement, "style"> = document.documentElement): number {
  return clampScale(parseFloat(root.style.getPropertyValue("--ai-text-scale")));
}

/** Viên thuốc: 36px ở 100%, 48px ở 200% (một dòng chữ cỡ 26px vẫn có đệm). */
export function pillHeightFor(scale: number, base = 36): number {
  return even(base + 12 * (clampScale(scale) - 1));
}

/** Thông báo gọn hai dòng (tiêu đề + dòng phụ): 46px ở 100%, 80px ở 200%. */
export function noticeHeightFor(scale: number, base = 46): number {
  return even(base + 34 * (clampScale(scale) - 1));
}

/** Trần chiều cao thông báo xin quyền: tăng theo cỡ chữ nhưng không vượt cửa sổ trừ lề. */
export function permMaxHeightFor(scale: number, winH: number, base = 336): number {
  const want = even(base * (1 + 0.9 * (clampScale(scale) - 1)));
  return Number.isFinite(winH) && winH > 0 ? Math.max(base, Math.min(want, even(winH - 24))) : want;
}
