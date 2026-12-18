/**
 * Độ trễ cố định còn lại giữa "trợ lý nói xong" và "mở lượt nghe kế" ở chế độ nói trực tiếp. Thuần, để kiểm thử được.
 * Trước đây luôn 250 ms. Chỉ phần đuôi tiếng vọng của loa cần chờ (vài chục–~120 ms); mic của phiên trò chuyện đã mở sẵn và
 * lượt nghe lấy lại âm thanh từ lúc loa ngừng (core/preroll.ts) nên chờ ngắn không làm mất đầu câu, còn nói chen vẫn do useBargeIn/core/barge.ts lo.
 * `sinceQuietMs` = thời gian từ lúc loa/trả lời ngừng; chưa từng nói / sau lỗi / sau im lặng → mở gần như ngay.
 */
export const ECHO_TAIL_MS = 120;
export const SETTLE_MS = 30;
export function liveListenDelay(sinceQuietMs: number): number {
  return sinceQuietMs < 400 ? ECHO_TAIL_MS : SETTLE_MS;
}
