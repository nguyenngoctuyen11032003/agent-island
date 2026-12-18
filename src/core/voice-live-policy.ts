/**
 * Chính sách kết thúc hội thoại Live khi gặp LỖI THẬT của trợ lý (thuần). Trước đây BẤT KỲ lỗi nào cũng tắt Live ngay, kể cả một lần rớt mạng thoáng qua.
 * Nay: lỗi cần người dùng làm gì đó (chưa cài / chưa đăng nhập / hết hạn mức) ⇒ kết thúc, kèm lý do và thẻ lỗi có nút xử lý;
 * lỗi thoáng qua (mạng, hết giờ, lỗi chung) ⇒ GIỮ Live, báo ngay trên màn Live, người dùng nói lại là thử lại; liên tiếp quá nhiều lần thì mới kết thúc.
 */
export const LIVE_ERROR_STRIKES = 3;

export type LiveErrorAction = "keep" | "end";

const NEEDS_USER = new Set(["not_installed", "not_logged_in", "rate_limited"]);

/** `code`: mã lỗi giao diện (UiErrorCode: not_installed | not_logged_in | rate_limited | timeout | failed | offline) hoặc undefined; `consecutive`: số lỗi liên tiếp tính cả lần này. */
export function liveErrorPolicy(code: string | undefined, consecutive: number): LiveErrorAction {
  if (code !== undefined && NEEDS_USER.has(code)) return "end";
  return consecutive >= LIVE_ERROR_STRIKES ? "end" : "keep";
}
