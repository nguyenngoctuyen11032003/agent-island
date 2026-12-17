/**
 * Cầu nhỏ, KHÔNG import electron, để module khác (Thông báo, hồ sơ ngữ cảnh) hỏi "đang focus không" / "có nuốt thông báo này không"
 * mà không phải import features/focus.ts (tránh vòng import với app/context). features/focus.ts đặt hàm thật lúc đăng ký.
 * Chưa đăng ký → idle / không chặn gì (an toàn).
 */
import type { FocusSessionState } from "../../core/m8-types";

const IDLE: FocusSessionState = { phase: "idle", task: "", startedAt: 0, endsAt: 0, blockedApps: [] };
let suppressor: ((app: string | readonly string[] | undefined) => boolean) | null = null;
let stateGetter: (() => FocusSessionState) | null = null;

export function setFocusBridge(b: { suppress: (app: string | readonly string[] | undefined) => boolean; state: () => FocusSessionState } | null): void {
  suppressor = b?.suppress ?? null;
  stateGetter = b?.state ?? null;
}
/**
 * Có nên NUỐT thông báo từ ứng dụng này không (chỉ thông báo; không đụng ứng dụng). Truyền mảng [tên hiển thị, AUMID, tên tiến trình] để khớp tốt hơn.
 * Lỗi bất ngờ → false (thà hiện thông báo còn hơn mất).
 */
export function suppressFocusNotification(app: string | readonly string[] | undefined): boolean {
  try { return suppressor?.(app) ?? false; } catch { return false; }
}
/** Trạng thái phiên tập trung hiện tại (idle nếu chưa đăng ký). `isFocusing(getFocusState())` là chỉ báo "đang focus". */
export function getFocusState(): FocusSessionState {
  try { return stateGetter?.() ?? IDLE; } catch { return IDLE; }
}
