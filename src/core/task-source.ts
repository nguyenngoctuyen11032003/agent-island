/** Trạng thái hiển thị của một nguồn việc ngoài (Google Tasks / Microsoft To Do). Kiểu thuần, dùng chung main ↔ renderer. */
import type { RemoteSource } from "./task-model";

export type SourceState = "off" | "idle" | "ok" | "read-only" | "needs-login" | "forbidden" | "rate-limited" | "error";
export const SOURCE_STATES: readonly SourceState[] = ["off", "idle", "ok", "read-only", "needs-login", "forbidden", "rate-limited", "error"];
export interface SourceStatus {
  source: RemoteSource;
  /** Người dùng đã bật nguồn này trong cài đặt (và tính năng việc cần làm đang bật). */
  enabled: boolean;
  state: SourceState;
  syncing: boolean;
  lastSyncAt?: number;
  /** Số việc của nguồn này đang có trên máy. */
  count: number;
  /** Mã ngắn (không bao giờ chứa nội dung phản hồi hay token). */
  detail?: string;
  retryAfterMs?: number;
}
