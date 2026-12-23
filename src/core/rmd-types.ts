/**
 * Kiểu dùng chung giữa main (features/rmd.ts, main/remind/**) và renderer (renderer/remind/**) cho lời nhắc M8.
 * Thuần kiểu; không import electron/node. Hợp đồng gốc (Reminder, ReminderTrigger, RMD_CHANNELS) nằm ở m8-types.ts.
 */
import type { Reminder, ReminderTrigger } from "./m8-types";
import type { Bilingual, ParseOk, ParseResult } from "./rmd-parse";

export type { Reminder, ReminderTrigger, ParseOk, ParseResult, Bilingual };

/** Lời nhắc đang lưu: thêm trường nội bộ `snoozeUntil` (hoãn; xem NOTES/tools-remind.md). */
export interface StoredReminder extends Reminder {
  /**
   * Nhắc theo giờ lặp lại: thêm một lần nhắc sớm vào mốc này (không đổi lịch lặp).
   * Nhắc theo ứng dụng: bỏ qua lần mở ứng dụng cho tới mốc này.
   */
  snoozeUntil?: number;
  /** Nhắc lặp: giờ gốc người dùng đặt (phút trong ngày, 0–1439), giữ nguyên qua đổi giờ mùa hè và đổi múi giờ. Vắng = bản cũ, suy từ `trigger.at`. */
  wall?: number;
}

export const MAX_PENDING_REMINDERS = 100;
export const MAX_FIRED_HISTORY = 50;
export const FIRED_RETENTION_MS = 30 * 86_400_000;
export const SNOOZE_DEFAULT_MIN = 10;
export const SNOOZE_MAX_MIN = 24 * 60;
export const REMINDER_ID_MAX = 80;

/** Phản hồi `rmd:list`. */
export interface RmdListResult {
  /** Đang chờ: theo giờ (sớm → muộn) rồi theo ứng dụng. Nhắc lặp luôn nằm ở đây. */
  pending: StoredReminder[];
  /** Đã bắn (nhắc một lần), mới nhất trước. */
  fired: StoredReminder[];
  /** Cài đặt đang hiệu lực: tắt thì giao diện nên báo thay vì im lặng. */
  enabled: boolean;
  appsEnabled: boolean;
}

export type RmdAddFailCode =
  | "invalid" | "disabled" | "apps-disabled" | "limit" | "past" | "needs-confirm"
  /** Mã lỗi của bộ phân tích (xem ParseFailCode). */
  | "empty" | "too-long" | "location" | "no-trigger" | "invalid-time" | "unknown-app" | "internal";

export type RmdAddResult =
  | { ok: true; reminder: StoredReminder; parsed?: ParseOk }
  | { ok: false; code: RmdAddFailCode; message: Bilingual; parsed?: ParseOk };

/** Đối tượng thay cho câu tự nhiên khi gọi `rmd:add`. */
export interface RmdNewReminder {
  text: string;
  trigger: ReminderTrigger;
  repeat?: "once" | "daily" | "weekdays";
}

export interface RmdAddOptions {
  /** Người dùng đã xem bản xem trước và xác nhận (bắt buộc khi câu được hiểu với độ tin cậy < cao). */
  confirm?: boolean;
}

export interface RmdChangedEvent extends RmdListResult {}

export interface RmdFiredEvent {
  reminder: Reminder;
  title: string;
  text: string;
  /** Bắn trễ (máy ngủ / app đóng lúc đến giờ). */
  late: boolean;
  missedMs: number;
}

export type RmdParseResult = ParseResult;
