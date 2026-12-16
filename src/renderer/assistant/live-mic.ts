/** Phiên thu mic đang chạy để làm gì. null = không có / đã bị hủy (bấm Kết thúc trong lúc đang chép lời). */
export type MicMode = "dictate" | "oneshot" | "live" | null;

/** Số lần im lặng liên tiếp thì tự tắt chế độ nói trực tiếp. */
export const IDLE_STRIKES = 3;

/**
 * Chữ nhận dạng về tới: bỏ (phiên đã hủy), điền ô nhập (đọc chính tả), quyết định thẻ đang chờ ("đồng ý"/"thôi"), hay gửi đi.
 * Phiên đã hủy phải bị bỏ: nếu không, bấm Kết thúc lúc đang chép lời vẫn gửi câu đó và đọc to câu trả lời.
 */
export function routeTranscript(mode: MicMode, decision: "confirm" | "dismiss" | null): "drop" | "dictate" | "decide" | "send" {
  if (mode === null) return "drop";
  if (mode === "dictate") return "dictate";
  return decision ? "decide" : "send";
}

/** Mic báo lỗi / không nghe thấy gì. `strikes` = số lần im lặng liên tiếp tính cả lần này. */
export function routeProblem(mode: MicMode, denied: boolean, strikes: number): "drop" | "toast" | "end" | "idle-end" | "retry" {
  if (mode === null) return "drop";
  if (mode !== "live") return "toast";
  if (denied) return "end";
  return strikes >= IDLE_STRIKES ? "idle-end" : "retry";
}
