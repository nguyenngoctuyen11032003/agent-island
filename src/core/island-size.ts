/**
 * Phép tính kích thước island thuần (không DOM): tách khỏi App.tsx để test được (A1-02/A1-08/A1-11).
 * Mọi bề rộng/cao đưa ra là số chẵn: island đứng giữa cửa sổ, số lẻ làm mép lệch nửa điểm ảnh.
 */
export const even = (n: number): number => Math.ceil(n / 2) * 2;

export const PILL = { min: 112, max: 380, fallbackBusy: 220, fallbackPair: 300, notchExtra: 120 } as const;

/**
 * Viên thuốc ôm sát nội dung như Dynamic Island, MỘT sàn bề rộng cho mọi trạng thái gọn (`min` = dáng viên lúc rảnh, 112×36): đổi giữa rảnh,
 * một vòng đếm, chip không làm viên đổi cỡ. Bề rộng từ bề rộng tự nhiên đã đo (0 = chưa đo: dùng bề rộng tạm theo số hoạt động). */
export function pillWidth(nat: number, o: { hasPrimary: boolean; hasSecondary: boolean; notchWidth: number; /** Chiều cao viên theo cỡ chữ / chiều cao gốc: chữ lớn thì trần rộng theo. */ scale?: number }): number {
  const fallback = o.hasSecondary ? PILL.fallbackPair : o.hasPrimary ? PILL.fallbackBusy : PILL.min;
  const w = nat > 0 ? Math.min(Math.round(PILL.max * Math.max(1, o.scale ?? 1)), Math.max(PILL.min, nat)) : fallback;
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
