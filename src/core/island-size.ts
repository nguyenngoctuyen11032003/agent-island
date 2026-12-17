/**
 * Phép tính kích thước island thuần (không DOM): tách khỏi App.tsx để test được (A1-02/A1-08/A1-11).
 * Mọi bề rộng/cao đưa ra là số chẵn: island đứng giữa cửa sổ, số lẻ làm mép lệch nửa điểm ảnh.
 */
export const even = (n: number): number => Math.ceil(n / 2) * 2;

export const PILL = { min: 112, minBusy: 150, max: 380, fallbackIdle: 120, fallbackBusy: 220, fallbackPair: 300, notchExtra: 120 } as const;

/** Bề rộng viên thuốc từ bề rộng tự nhiên đã đo (0 = chưa đo: dùng bề rộng tạm theo số hoạt động). */
export function pillWidth(nat: number, o: { hasPrimary: boolean; hasSecondary: boolean; notchWidth: number }): number {
  const fallback = o.hasSecondary ? PILL.fallbackPair : o.hasPrimary ? PILL.fallbackBusy : PILL.fallbackIdle;
  const w = nat > 0 ? Math.min(PILL.max, Math.max(o.hasPrimary ? PILL.minBusy : PILL.min, nat)) : fallback;
  return even(o.notchWidth ? Math.max(o.notchWidth + PILL.notchExtra, w) : w);
}

/** Chiều cao thông báo xin quyền: tổng chiều cao các khối con + khoảng cách + đệm. */
export function noticeHeightOf(childHeights: readonly number[], gap = 8, pad = 18): number {
  return childHeights.reduce((h, k) => h + k, 0) + gap * Math.max(0, childHeights.length - 1) + pad;
}

/** Chiều cao tối đa của khung lớn: theo cửa sổ, trần cứng và một phần chiều cao màn hình. */
export function tallMaxOf(o: { winH: number; availH: number; floor: number; hardMax: number; screenShare: number }): number {
  return Math.max(o.floor, Math.min(o.winH - 24, o.hardMax, Math.round((o.availH || o.winH) * o.screenShare)));
}

/** Bề rộng khung lớn: không vượt cửa sổ trừ lề. */
export function wideWidth(wideW: number, winW: number): number {
  return even(Math.min(wideW, winW - 24));
}
