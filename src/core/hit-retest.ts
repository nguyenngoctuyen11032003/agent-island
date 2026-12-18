/**
 * Hẹn giờ "xét lại vùng hit" sau khi island đổi chế độ/cỡ (hàm thuần có thể kiểm bằng giờ giả).
 *
 * Vì sao: island chỉ xét lại hit khi có `mousemove`. Khi island bung (phím tắt, thông báo, bấm viên thuốc) ra phủ lên con trỏ ĐANG ĐỨNG YÊN
 * thì không có mousemove nào: cửa sổ vẫn xuyên chuột và cú bấm đầu tiên rơi xuống cửa sổ bên dưới (đo: 0/6 bắt chuột khi đứng yên, NOTES/i-hover.md).
 * Ngược lại island thu lại mà `hit` vẫn true thì vùng trong suốt quanh viên thuốc nuốt cú bấm. Xét lại dày (mỗi ~1–3 khung hình) lúc hoạt ảnh lò xo đang chạy rồi thưa dần tới ~900 ms,
 * KHÔNG có vòng thăm dò nào chạy lúc nhàn rỗi (0 lần đánh thức/giây khi không đổi gì).
 */
export const HIT_RETEST_DELAYS_MS: readonly number[] = [0, 16, 32, 48, 64, 80, 100, 125, 150, 180, 215, 255, 300, 350, 410, 480, 560, 660, 780, 900];

/** Đặt các lần gọi `run` theo `delays`; trả hàm huỷ. */
export function scheduleHitRetest(run: () => void, delays: readonly number[] = HIT_RETEST_DELAYS_MS, set: typeof setTimeout = setTimeout, clear: typeof clearTimeout = clearTimeout): () => void {
  const ids = delays.map((d) => set(run, d));
  return () => { for (const id of ids) clear(id); };
}
