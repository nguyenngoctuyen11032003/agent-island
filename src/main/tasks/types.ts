/** Kiểu dùng chung của vùng tools-tasks (phía main). Electron-free. */
import type { TaskItem } from "../../core/m8-types";
import type { RemoteSource } from "../../core/task-model";

/** Tập con của `fetch` toàn cục (Response) mà adapter dùng. Truyền `fetch` của Node/Electron (`net.fetch`) hoặc bản giả khi thử. */
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;

export type { SourceState, SourceStatus } from "../../core/task-source";

export type Failure =
  | { kind: "needs-login" }
  /** 403 không phải do hạn mức: thiếu phạm vi (scope) `tasks` / `Tasks.ReadWrite` hoặc API chưa bật. */
  | { kind: "forbidden" }
  | { kind: "rate-limited"; retryAfterMs: number }
  | { kind: "error"; detail: string; status?: number };
export type PullResult = { kind: "ok"; tasks: TaskItem[]; /** false nếu bị cắt bởi trần số danh sách/trang/việc. */ complete: boolean } | Failure;
export type PushResult = { kind: "ok"; updatedAt?: number } | { kind: "gone" } | Failure;

export interface RemoteTaskSource {
  readonly id: RemoteSource;
  pull(): Promise<PullResult>;
  /** Đẩy tiêu đề / trạng thái xong / hạn (ngày) của một việc nguồn này. */
  push(task: TaskItem): Promise<PushResult>;
}

export interface SourceOptions {
  fetch: FetchLike;
  /** Trả access token hiện hành hoặc null (chưa đăng nhập). KHÔNG BAO GIỜ được lưu/log token ở đây. Có thể ném: coi như null. */
  getToken(): Promise<string | null>;
  /** Ghi đè gốc URL (chỉ để thử với máy chủ giả). */
  baseUrl?: string;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Số lần thử lại tối đa cho 429/5xx/lỗi mạng (mặc định 2). */
  maxRetries?: number;
  timeoutMs?: number;
}
