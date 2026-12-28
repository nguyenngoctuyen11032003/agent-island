/** Phiên thu mic đang chạy để làm gì. null = không có / đã bị hủy (bấm Kết thúc trong lúc đang chép lời). */
export type MicMode = "dictate" | "oneshot" | "live" | null;

/**
 * Chữ nhận dạng về tới: bỏ (phiên đã hủy), điền ô nhập (đọc chính tả), quyết định thẻ đang chờ ("đồng ý"/"thôi"), hay gửi đi.
 * Phiên đã hủy phải bị bỏ: nếu không, bấm Kết thúc lúc đang chép lời vẫn gửi câu đó và đọc to câu trả lời.
 */
export function routeTranscript(mode: MicMode, decision: "confirm" | "dismiss" | null): "drop" | "dictate" | "decide" | "send" {
  if (mode === null) return "drop";
  if (mode === "dictate") return "dictate";
  return decision ? "decide" : "send";
}

/**
 * Mic báo lỗi / không nghe thấy gì. Nói trực tiếp: mic bị chặn/mất ⇒ kết thúc (lỗi thật); im lặng ⇒ cứ nghe tiếp.
 * Hạn im lặng KHÔNG còn tính theo "3 lượt không có tiếng" (≈ 25 s, tắt đột ngột): AssistantView đo thời gian im lặng thật và báo trước
 * (core/activity-holds.ts liveIdle: mặc định 5 phút, báo từ 45 s trước). `strikes` giữ lại để tương thích chữ ký.
 */
export function routeProblem(mode: MicMode, denied: boolean, strikes: number, failure?: "stt" | "stalled"): "drop" | "toast" | "end" | "retry" | "warn" {
  if (mode === null) return "drop";
  if (mode !== "live") return "toast";
  // Lỗi thật (nhận dạng hỏng / mic đứng) không được nuốt: báo ngay trên màn Live, lặp lại thì kết thúc. `strikes` ở đây là số lỗi liên tiếp.
  if (failure) return strikes >= (failure === "stalled" ? LIVE_STALL_STRIKES : LIVE_ERROR_STRIKES) ? "end" : "warn";
  return denied ? "end" : "retry";
}

export const LIVE_ERROR_STRIKES = 3;
export const LIVE_STALL_STRIKES = 2;
/** Ngần này lượt liền không nghe ra gì thì nhắc kiểm tra micro (không tắt Live: hạn im lặng tính theo thời gian). */
export const silenceHint = (emptyTurns: number): boolean => emptyTurns >= 2;

/**
 * Chạm quả cầu khi đang nói trực tiếp. Đang nghe mà CHƯA nghe thấy tiếng nói nào: giữ nguyên (đang nghe rồi).
 * Đo thật: người dùng chạm quả cầu 1,3 s sau khi nó bắt đầu nghe (tưởng là "bấm để nói") → lượt nghe bị dừng, bỏ đi
 * vì chưa có tiếng nói, câu vừa bắt đầu nói rơi vào khoảng mở lượt mới.
 */
export function orbAction(phase: "listening" | "transcribing" | "thinking" | "speaking" | "waiting", heard: boolean, busy: boolean): "stop-listening" | "keep" | "stop-reply" | "hush" | "listen" | "none" {
  if (phase === "listening") return heard ? "stop-listening" : "keep";
  if (phase === "speaking") return busy ? "stop-reply" : "hush";
  if (phase === "thinking") return "stop-reply";
  if (phase === "transcribing") return "none";
  return "listen";
}
