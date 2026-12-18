/**
 * Chép mã OTP vào clipboard theo cách RIÊNG TƯ (M10, Prompt 14.4). Không import electron: clipboard/bộ hẹn giờ truyền vào (test được).
 *
 * - Mã KHÔNG vào lịch sử clipboard của island: gọi `skipHistory(mã)` TRƯỚC khi ghi (cơ chế có sẵn `skipClipHistory` của module clipboard).
 * - Sau `clearAfterMs` (mặc định 30 s) tự xóa clipboard, nhưng CHỈ khi nội dung hiện tại vẫn chính là mã đó
 *   (người dùng đã chép thứ khác thì không đụng).
 * - Chỉ có timer SAU một lần chép; không chép thì không có timer nào. Chép lại → hủy timer cũ.
 * - Không log, không trả mã ra ngoài.
 *
 * Giới hạn đã biết (xem NOTES/sec-redact.md): Electron không ghi được định dạng `ExcludeClipboardContentFromMonitorProcessing`
 * cùng với văn bản (mỗi lần ghi làm sạch clipboard trước), nên Lịch sử clipboard của Windows (Win+V) / đồng bộ clipboard đám mây
 * VẪN có thể thấy mã trong lúc nó nằm trên clipboard. Cần trợ giúp gốc (native) để đặt cờ đó.
 */
/** Electron >= 45: đọc/ghi clipboard trả Promise; test và bản cũ có thể đồng bộ. Cả hai đều được chấp nhận. */
export interface OtpClipboard { readText(): string | Promise<string>; writeText(text: string): void | Promise<void>; clear(): void | Promise<void> }
export interface OtpCopyDeps {
  clipboard: OtpClipboard;
  /** Báo cho lịch sử clipboard của island bỏ qua đúng chuỗi này (module clipboard: `skipClipHistory`). */
  skipHistory?(text: string): void;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
  clearAfterMs?: number;
}
export const OTP_CLIPBOARD_CLEAR_MS = 30_000;

export function createOtpCopier(deps: OtpCopyDeps) {
  const setT = deps.setTimer ?? ((fn: () => void, ms: number) => { const h = setTimeout(fn, ms); (h as { unref?: () => void }).unref?.(); return h; });
  const clearT = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout));
  const ms = deps.clearAfterMs ?? OTP_CLIPBOARD_CLEAR_MS;
  let timer: unknown;
  let held: string | undefined;

  /** Xóa clipboard nếu (và chỉ nếu) nó vẫn là mã vừa chép. */
  const sweep = () => {
    const code = held;
    held = undefined;
    if (timer !== undefined) { clearT(timer); timer = undefined; }
    if (code === undefined) return false;
    try {
      const cur = deps.clipboard.readText();
      if (typeof cur === "string") { if (cur === code) { void Promise.resolve(deps.clipboard.clear()).catch(() => { /* bỏ qua */ }); return true; } return false; }
      // Bất đồng bộ: xóa khi đọc xong (trả false ngay vì chưa biết kết quả).
      void cur.then((v) => { if (v === code) return deps.clipboard.clear(); return undefined; }).catch(() => { /* clipboard bận: bỏ qua */ });
    } catch { /* clipboard bận: bỏ qua */ }
    return false;
  };

  return {
    copy(code: string): boolean {
      if (typeof code !== "string" || code.length === 0 || code.length > 32) return false;
      sweep(); // mã cũ (nếu còn) được dọn trước khi chép mã mới
      try {
        deps.skipHistory?.(code);
        void Promise.resolve(deps.clipboard.writeText(code)).catch(() => { /* clipboard bận */ });
      } catch { return false; }
      held = code;
      timer = setT(() => { timer = undefined; sweep(); }, ms);
      return true;
    },
    /** Dọn ngay (app thoát / module dừng). Trả true nếu đã xóa clipboard. */
    flush: sweep,
    /** Có mã đang chờ xóa không (test). */
    pending: () => held !== undefined,
  };
}
export type OtpCopier = ReturnType<typeof createOtpCopier>;
