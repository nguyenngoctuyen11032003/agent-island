import { justEndedComposition } from "../i18n/ime";
/** Có gửi khi nhấn phím này không. Enter gửi, Shift+Enter xuống dòng; KHÔNG gửi khi bộ gõ (Telex/VNI của Windows, IME)
 *  đang ghép chữ: isComposing = true, hoặc keyCode 229 (Chromium báo phím đang được IME xử lý). */
export function shouldSubmit(e: { key: string; shiftKey: boolean; ctrlKey?: boolean; altKey?: boolean; isComposing?: boolean; keyCode?: number }): boolean {
  if (e.key !== "Enter" || e.shiftKey || e.altKey) return false;
  if (e.isComposing || e.keyCode === 229 || justEndedComposition()) return false;
  return true;
}

/** Chiều cao ô nhập tự giãn: theo nội dung, kẹp [min, max]. */
export const fitHeight = (scrollHeight: number, min: number, max: number): number => Math.max(min, Math.min(max, scrollHeight));

/** Ô nhập có đổi chiều rộng đáng kể không (bỏ qua sai số làm tròn dưới 1px) → cần đo lại chiều cao. */
export const widthChanged = (prev: number, next: number): boolean => Math.abs(next - prev) >= 1;
