import type { ActivityClass } from "./profile-types";

/** Hoạt động do module đẩy lên; core quyết định cái nào được hiển thị. */
export type Priority = 0 | 1 | 2 | 3 | 4;

export interface ActivitySummary {
  /** Tên icon trong bộ icon của renderer. */
  icon: string;
  text: string;
  sub?: string;
  tone?: "run" | "wait" | "done" | "warn" | "danger" | "info";
  /** Đếm ngược sống động tới thời điểm này (epoch ms). */
  countdownTo?: number;
  /** Tên app gửi (nhãn nhỏ cạnh tiêu đề). */
  source?: string;
  /** Khóa icon thật của app (renderer hỏi qua notif:icon); thiếu thì vẽ `icon`. */
  iconKey?: string;
}

export interface Activity {
  moduleId: string;
  /** Định danh hoạt động, ví dụ "agent:waiting:abc". */
  key: string;
  priority: Priority;
  /** true: còn hiện đến khi kết thúc; false: tự tắt theo expiresAt. */
  persistent: boolean;
  expiresAt?: number;
  createdAt: number;
  summary: ActivitySummary;
  /** Dữ liệu riêng của module (đã tuần tự hóa được). */
  data?: unknown;
  /** Được hiện cả khi Không làm phiền (vd tin từ người/app ưu tiên, đếm "N tin chờ"). */
  breakThrough?: boolean;
  // ---- M4 (tùy chọn; thiếu thì suy như cũ từ priority/breakThrough) ----
  /** Phân loại cho chính sách "việc khẩn" của hồ sơ ngữ cảnh. */
  class?: ActivityClass;
  /** Ứng dụng nguồn (exe chữ thường) và người gửi (tên đã fold) để ghi đè theo ứng dụng/người. */
  app?: string;
  person?: string;
}

export interface ArbiterInput {
  activities: Activity[];
  now: number;
  /** Không làm phiền: chỉ cho qua mức 4. */
  dnd: boolean;
  /** Người dùng bung thủ công: hiển thị cả mức 0. */
  manual?: boolean;
  /** Thời gian bung ngắn cho mức 2 (mặc định NOTICE_MS). */
  noticeMs?: number;
}

export interface ArbiterResult {
  primary?: Activity;
  secondary?: Activity;
  /** Số hoạt động còn lại, gộp thành chấm số. */
  overflow: number;
  /** pill: viên thuốc; notice: tự bung ngắn / giữ đến khi xử lý. */
  mode: "none" | "compact" | "notice";
  queue: Activity[];
}

/** Thời gian mức 2 được "bung ngắn" trước khi về compact. */
export const NOTICE_MS = 6000;
