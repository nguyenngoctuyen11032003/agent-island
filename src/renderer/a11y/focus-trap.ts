/** Phần thuần của bẫy focus (kiểm thử được không cần DOM). */
export const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type='hidden']), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/** Vị trí focus kế tiếp khi nhấn Tab/Shift+Tab, vòng tròn trong `count` phần tử. `current` = -1 nếu focus đang ở ngoài. */
export function nextFocusIndex(count: number, current: number, shift: boolean): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return shift ? count - 1 : 0;
  return shift ? (current - 1 + count) % count : (current + 1) % count;
}
