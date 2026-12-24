import type { DecisionReason, EffectiveState, InboxKind, Reliability, SourceStatus, HealthReason } from "./inbox-types";

/**
 * Hợp đồng giữa main (features/inbox.ts) và renderer (tab Hộp thư). Thuần kiểu, không import electron.
 * Main trả BẢN XEM (InboxView), không bao giờ trả InboxItem thô: nội dung đã che/cắt, không có khóa, không có payload mã hóa.
 */

/** Kênh IPC (ns "inbox"): window.island.inbox.invoke("list", ...) ↔ ipcMain "inbox:list". Sự kiện đẩy: "changed". */
export const INBOX_CHANNELS = ["list", "mark", "markAll", "snooze", "explain", "health", "selfTest", "wipe", "settings", "setSettings", "digest", "dismissDigest", "open", "otp", "copyCode"] as const;
export type InboxChannel = (typeof INBOX_CHANNELS)[number];

export type InboxFilter = "all" | "urgent" | "people" | "work" | "other" | "silenced";
export interface InboxQuery { filter: InboxFilter; text?: string; limit: number; offset?: number; includeHandled?: boolean }

/** Một dòng trong danh sách (đã nhóm theo cuộc trò chuyện ở phía renderer bằng conversationId). */
export interface InboxView {
  id: string;
  kind: InboxKind;
  logicalSource: string;
  /** Tên hiển thị của nguồn ("Zalo", "Gmail"…). */
  sourceLabel: string;
  /** Có khi tên hiển thị hẹp hơn nguồn thật mà quy tắc tắt tiếng áp dụng (app web hiện tên riêng nhưng vẫn thuộc "Trình duyệt"). */
  muteScope?: string;
  /** Khóa icon thật của app gửi toast (hỏi ảnh qua notif:icon); tin không từ toast thì không có. */
  iconKey?: string;
  conversationId?: string;
  conversationTitle?: string;
  senderName?: string;
  vip: boolean;
  /** Rỗng khi nhạy cảm: giao diện hiện "Tin từ <sourceLabel>". */
  title: string;
  preview: string;
  sensitive: boolean;
  /** true = tin nhạy cảm nhưng chữ đang được hiện đầy đủ (settings.showSensitive, chữ còn trong RAM, không che chia sẻ màn hình). */
  revealed?: boolean;
  receivedAt: number;
  priority: 0 | 1 | 2 | 3 | 4;
  state: EffectiveState;
  silenced: boolean;
  snoozedUntil?: number;
  reliability: Reliability;
  /**
   * Tin có mã xác thực (OTP) còn hiệu lực trong RAM: CHỈ tên nơi gửi + hạn, KHÔNG BAO GIỜ có mã (mã lấy riêng qua kênh `otp`,
   * và không có khi đang che). Hết hạn (otpTtlMin) hoặc app tắt → trường này biến mất, không còn gì để hiện.
   */
  otp?: { issuer?: string; expiresAt: number };
  /** Nút hợp lệ cho dòng này (chỉ hiện "reply" khi có kênh chính thức). */
  actions: Array<"open" | "reply" | "mark-read" | "snooze" | "mute-conversation" | "to-task" | "to-event" | "copy-code">;
}
/**
 * Mã xác thực để hiển thị/sao chép (kênh `otp`). `code` = null khi đang che (chia sẻ màn hình + `maskOnShare`): khi đó main KHÔNG gửi mã
 * sang renderer. Đây là kênh DUY NHẤT mang mã ra khỏi main; mọi kênh khác (list, explain, digest, settings…) không bao giờ có mã.
 */
export interface InboxOtpView { id: string; issuer?: string; code: string | null; masked: boolean; receivedAt: number; expiresAt: number }
export interface InboxCounts { total: number; unread: number; urgentUnread: number; silenced: number; held: number }
export interface InboxListResult { items: InboxView[]; counts: InboxCounts; query: InboxQuery }

export type InboxMarkAction = "read" | "unread" | "handled" | "dismissed" | "pin" | "unpin" | "mute-conversation" | "unmute-conversation" | "always-important" | "never-show-kind";
export interface InboxExplain { id: string; verdict: string; priority: number; score: number; reasons: DecisionReason[]; steps: Array<{ at: number; verdict: string; reasons: DecisionReason[] }> }

export interface InboxHealthView {
  sourceId: string;
  label: string;
  status: SourceStatus;
  reason?: HealthReason;
  reliability: Reliability;
  lastEventAt?: number;
  lastSuccessAt?: number;
  /** Câu tiếng Việt cho người dùng ("Zalo đang tắt thông báo trong Windows…"); renderer có thể dịch lại theo reason. */
  message?: string;
  /** Liên kết sửa nhanh nếu có (chỉ ms-settings:… hoặc https). */
  fixUri?: string;
}
export interface InboxSelfTestResult { ok: boolean; latencyMs?: number; error?: string }
export interface InboxDigest { since: number; total: number; groups: Array<{ key: string; label: string; count: number; topPriority: number; sourceLabel: string; itemIds: string[] }> }

export interface InboxSettings {
  /** Lưu bền vào SQLite (mã hóa). Mặc định false cho tới khi người dùng bật, kèm lời giải thích. */
  persist: boolean;
  retentionDaysMessages: number;   // mặc định 7
  retentionDaysCalendar: number;   // mặc định 30
  maxItems: number;                // mặc định 20000
  vipNames: string[];
  keywords: string[];
  sensitiveKeywords: string[];
  /** Nhắc lại tin khẩn chưa xử lý (phút), tối đa 3 lần. Mặc định [15, 30, 30]. */
  remindMinutes: number[];
  maskWhenSharing: boolean;
  /**
   * Hiện ĐẦY ĐỦ nội dung tin nhạy cảm (OTP, ngân hàng, mật khẩu…) cho chính chủ máy. Chữ thô chỉ nằm trong RAM của app (tối đa 500 tin gần nhất),
   * KHÔNG ghi đĩa, KHÔNG đưa vào AI; mất khi tắt app. Đang chia sẻ màn hình (và bật maskWhenSharing) thì vẫn che. Mặc định bật.
   */
  showSensitive: boolean;
}
export const DEFAULT_INBOX_SETTINGS: InboxSettings = {
  persist: false, retentionDaysMessages: 7, retentionDaysCalendar: 30, maxItems: 20000,
  vipNames: [], keywords: [], sensitiveKeywords: ["otp", "mã xác thực", "mật khẩu", "password", "verification code"],
  remindMinutes: [15, 30, 30], maskWhenSharing: true, showSensitive: true,
};
