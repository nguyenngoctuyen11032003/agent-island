/**
 * Bộ gõ (IME) tiếng Việt/Trung/Nhật/Hàn (Prompt 16.4): trong lúc đang soạn chữ (composition) phím Enter/Esc/mũi tên thuộc về bộ gõ,
 * không được coi là "gửi", "đóng" hay "chuyển mục". Hàm THUẦN dùng chung cho mọi ô nhập có phím tắt.
 *
 * Chromium báo đang soạn bằng `isComposing === true`, và (với phím do IME xử lý) `keyCode === 229` / `key === "Process"`.
 * Lưu ý: Unikey/EVKey gõ tiếng Việt bằng cách gửi phím thay thế, không dùng composition: với chúng mọi thứ đã bình thường.
 */
export interface KeyLike { key?: string; isComposing?: boolean; keyCode?: number; nativeEvent?: { isComposing?: boolean; keyCode?: number } }

/** Phím này đang do bộ gõ xử lý (đang soạn)? Chấp nhận cả sự kiện React (nativeEvent) lẫn sự kiện DOM. */
export function isImeKey(e: KeyLike): boolean {
  return e.isComposing === true || e.nativeEvent?.isComposing === true || e.keyCode === 229 || e.nativeEvent?.keyCode === 229 || e.key === "Process";
}

/** Phím `key` (mặc định Enter) là hành động THẬT của người dùng, không phải bộ gõ đang chốt chữ? */
export function isRealKey(e: KeyLike, key = "Enter"): boolean {
  return e.key === key && !isImeKey(e);
}
