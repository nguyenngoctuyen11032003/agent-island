/**
 * Island thông minh — hợp đồng kiểu dùng chung giữa lõi (ux-smart-core) và giao diện Orb (ux-smart-ui).
 * Giữ ổn định các tên này. Lõi thuần: không import electron.
 */

/** normal = island hoạt động như cũ; orb = thu thành hình tròn nhỏ; hidden = ẩn hẳn. */
export type SmartMode = "normal" | "orb" | "hidden";

/** Lý do chế độ hiện tại ("none" khi normal). */
export type SmartReason = "none" | "game" | "capture" | "assistant-unpinned" | "fullscreen" | "user";

export type SmartAssistantState = "idle" | "listening" | "speaking" | "thinking";

export interface SmartState {
  mode: SmartMode;
  reason: SmartReason;
  /** Đang bật chống chụp (setContentProtection) vì phát hiện chụp/quay màn hình. */
  captureProtected: boolean;
  assistant: SmartAssistantState;
  /** 0..1 mức âm mic/giọng để Orb biến dạng. */
  level: number;
  /** Mức khẩn của thông báo đang chờ để Orb gợn (0 = không có). */
  attention: 0 | 1 | 2 | 3 | 4;
}

/** Kênh IPC (giữ ổn định). */
export const SMART_CHANNELS = {
  /** main → renderer: SmartState */
  state: "smart:state",
  /** renderer → main: () => SmartState */
  get: "smart:get",
  /** renderer → main: người dùng bấm Orb → bung */
  expand: "smart:expand",
  /** renderer → main: ghi đè theo ứng dụng */
  setOverride: "smart:set-override",
  /** renderer → main: báo các thứ chỉ renderer biết (ghim, trạng thái trợ lý, mức khẩn). Xem SmartReport. */
  input: "smart:input",
  /** renderer → main: trạng thái chi tiết cho trang Cài đặt. */
  status: "smart:status",
} as const;

/**
 * Renderer báo cho main qua smart:input mỗi khi MỘT trong các giá trị đổi (chỉ gửi trường đổi; main chỉ phát lại smart:state khi kết quả đổi).
 * `level` (mức âm mic/giọng, đổi liên tục) KHÔNG đi qua main: Orb tự đọc tại renderer; trường `level` trong SmartState do main luôn để 0.
 */
export interface SmartReport { pinned?: boolean; assistant?: SmartAssistantState; attention?: 0 | 1 | 2 | 3 | 4 }

export const DEFAULT_SMART_STATE: SmartState = {
  mode: "normal",
  reason: "none",
  captureProtected: false,
  assistant: "idle",
  level: 0,
  attention: 0,
};
