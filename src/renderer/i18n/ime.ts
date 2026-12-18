/**
 * Bộ gõ (IME) tiếng Việt/Trung/Nhật/Hàn (Prompt 16.4): trong lúc đang soạn chữ (composition) phím Enter/Esc/mũi tên thuộc về bộ gõ,
 * không được coi là "gửi", "đóng" hay "chuyển mục". Hàm THUẦN dùng chung cho mọi ô nhập có phím tắt.
 *
 * Chromium báo đang soạn bằng `isComposing === true`, và (với phím do IME xử lý) `keyCode === 229` / `key === "Process"`.
 * Lưu ý: Unikey/EVKey gõ tiếng Việt bằng cách gửi phím thay thế, không dùng composition: với chúng mọi thứ đã bình thường.
 */
export interface KeyLike { key?: string; isComposing?: boolean; keyCode?: number; nativeEvent?: { isComposing?: boolean; keyCode?: number } }

/* Vừa chốt chữ (compositionend) trong cùng "nhịp" với phím đang xử lý? Safari/WebKit phát compositionend TRƯỚC keydown Enter
 * (khi đó keydown có isComposing=false); Chromium phát keydown (isComposing=true, keyCode 229) rồi mới compositionend. Một lắng nghe
 * toàn cục ở pha capture ghi nhớ "vừa kết thúc soạn" đến hết nhịp sự kiện hiện tại (setTimeout 0): Enter thật của người dùng
 * luôn đến sau đó (khác nhịp) nên không bị chặn nhầm. Cài một lần khi nạp mô-đun (mỗi cửa sổ renderer có tài liệu riêng). */
let justEnded = false;
let endTimer: ReturnType<typeof setTimeout> | undefined;
function onCompositionEnd(): void {
  justEnded = true;
  if (endTimer !== undefined) clearTimeout(endTimer);
  endTimer = setTimeout(() => { justEnded = false; endTimer = undefined; }, 0);
}
/** Lắng nghe compositionend (pha capture) trên một đích; trả hàm gỡ. Mặc định cài một lần cho `document` khi nạp mô-đun. */
export function installImeTracking(target: { addEventListener(type: string, fn: () => void, opts?: { capture?: boolean }): void; removeEventListener(type: string, fn: () => void, opts?: { capture?: boolean }): void }): () => void {
  target.addEventListener("compositionend", onCompositionEnd, { capture: true });
  return () => target.removeEventListener("compositionend", onCompositionEnd, { capture: true });
}
if (typeof document !== "undefined") installImeTracking(document);

/** Vừa kết thúc một lần soạn chữ trong nhịp sự kiện này? (cho test và cho ô nhập tự quản lý) */
export function justEndedComposition(): boolean { return justEnded; }
/** Chỉ cho test: xóa cờ "vừa kết thúc soạn" và hẹn giờ đang chờ. */
export function resetImeState(): void { justEnded = false; if (endTimer !== undefined) { clearTimeout(endTimer); endTimer = undefined; } }

/** Phím này đang do bộ gõ xử lý (đang soạn, hoặc vừa chốt chữ trong cùng nhịp)? Chấp nhận cả sự kiện React (nativeEvent) lẫn sự kiện DOM. */
export function isImeKey(e: KeyLike): boolean {
  return e.isComposing === true || e.nativeEvent?.isComposing === true || e.keyCode === 229 || e.nativeEvent?.keyCode === 229 || e.key === "Process" || justEnded;
}

/** Phím `key` (mặc định Enter) là hành động THẬT của người dùng, không phải bộ gõ đang chốt chữ? */
export function isRealKey(e: KeyLike, key = "Enter"): boolean {
  return e.key === key && !isImeKey(e);
}
