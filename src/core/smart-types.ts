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
} as const;

export const DEFAULT_SMART_STATE: SmartState = {
  mode: "normal",
  reason: "none",
  captureProtected: false,
  assistant: "idle",
  level: 0,
  attention: 0,
};
