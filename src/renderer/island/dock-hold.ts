/**
 * Hình học giữ dock lúc khung bung đổi BỀ RỘNG trong cùng một cảnh (vào/rời tab Trợ lý, 460 ↔ 560). Thuần, có test.
 * Trong lúc khung co giãn, dock luôn được dàn ở bề rộng LỚN hơn trong hai cỡ (cỡ đích khi rộng ra, cỡ cũ khi hẹp lại; IslandFrame lo việc giữ),
 * còn phần đang thấy thì hẹp hơn. Hai cụm nút được dịch vào trong bằng transform để bám hai mép đang thấy.
 */

/** Mỗi cụm nút dịch vào trong bao nhiêu px: nửa phần chênh giữa bề rộng dock đang dàn và bề rộng đang thấy. Đang thấy rộng hơn thì không dịch. */
export function dockShift(layoutW: number, seenW: number): number {
  if (!Number.isFinite(layoutW) || !Number.isFinite(seenW) || seenW >= layoutW) return 0;
  return Math.round(((layoutW - seenW) / 2) * 100) / 100;
}

/**
 * Trần bề rộng (px) cho cụm nút tab cuộn được trong lúc co giãn, hoặc `null` nếu không cần.
 * Hai cụm tiến lại gần nhau tổng cộng `delta` px (chênh giữa hai bề rộng khung). Khoảng trống giữa chúng ở bố cục rộng là `room`;
 * thiếu chỗ (nhiều tab) thì cụm tab chỉ được rộng bằng đúng cỡ của nó ở bố cục HẸP, nếu không sẽ đè lên cụm Cài đặt/Ghim.
 */
export function dockScrollCap(scrollW: number, room: number, delta: number): number | null {
  if (!(delta > 0) || !Number.isFinite(scrollW) || !Number.isFinite(room) || room >= delta) return null;
  return Math.max(0, Math.round(scrollW + Math.max(0, room) - delta));
}
