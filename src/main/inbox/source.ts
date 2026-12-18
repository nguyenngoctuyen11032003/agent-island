// Giao diện nguồn (NOTES/inbox-design.md mục 11).
import type { CaptureChannel, HealthReason, RawInboxItem, Reliability, SourceHealth } from "../../core/inbox-types";
export type StopReason = "app-quit" | "disabled" | "restart" | "suspend" | "lock";
export type WakeReason = "startup" | "resume" | "unlock" | "network-back" | "manual" | "timer";

export interface EmitAck {
  /** Đã COMMIT xuống DB (hoặc RAM nếu chế độ RAM) — an toàn để xóa toast/tiến con trỏ. */
  durable: boolean;
  outcome: "stored" | "merged" | "replayed" | "rejected";
  itemId?: string;
  /**
   * true = KHO tạm thời không ghi được (không phải tin hỏng): nguồn không có nơi đọc lại (hook agent, nhắc lịch) PHẢI giữ tin và gửi lại ở
   * catchUp (dịch vụ gọi catchUp mỗi nhịp tick cho tới khi ghi được); nguồn đọc lại được (toast: Action Center) chỉ cần để catchUp kéo lại.
   */
  transient?: boolean;
}

export interface SourceContext {
  readonly sourceId: string;
  readonly now: () => number;                                  // tiêm được để test dừng/đẩy đồng hồ
  /** Ghi một tin. Resolve SAU commit. Không ném: lỗi dữ liệu → outcome "rejected" (đã đếm). */
  emit(raw: RawInboxItem): Promise<EmitAck>;
  /** Ghi một lô và (tùy chọn) con trỏ đồng bộ trong CÙNG giao dịch. */
  emitBatch(raws: RawInboxItem[], opts?: { cursor?: string }): Promise<EmitAck[]>;
  /** Tin đã bị xóa/đã đọc phía nguồn (toast biến khỏi Action Center, Gmail đánh dấu đã đọc). */
  markReadAtSource(externalIds: string[]): Promise<void>;
  readonly cursor: string | undefined;                         // con trỏ đã lưu (rỗng = chưa từng đồng bộ)
  reportHealth(h: Partial<Pick<SourceHealth, "status" | "reason" | "detail" | "connectionMode" | "estLatencyMs" | "nextRetryAt">>): void;
  /** Gọi sau mỗi lần kết nối/đồng bộ thành công dù không có tin mới (cập nhật lastSuccessAt). */
  touchSuccess(): void;
  log(msg: string): void;                                      // phải là siêu dữ liệu, KHÔNG chứa nội dung tin
  readonly signal: AbortSignal;                                // hủy khi stop()
}

export interface CatchUpRequest {
  reason: WakeReason;
  /** Gợi ý: lần cuối nguồn chắc chắn đã đủ dữ liệu. Nguồn nên lùi thêm ≥ 5 phút làm lề; trùng không sao vì nhập idempotent. */
  since?: number;
  /** Máy đã ngủ/khóa bao lâu (ms), nếu biết. */
  idleMs?: number;
}
export interface CatchUpResult { fetched: number; complete: boolean; error?: HealthReason }

export interface SelfTestResult { ok: boolean; /** Nguồn chưa sẵn sàng (tắt, chưa cấp quyền): không tính là lỗi sức khỏe. */ notReady?: boolean; latencyMs?: number; reason?: HealthReason; detail?: string }

export interface BackoffPolicy {
  baseMs: number;              // vd 2_000
  capMs: number;               // vd 300_000 (nền) / 60_000 (đang dùng)
  jitter: "full";              // delay = random(0, min(cap, base * 2^attempt))
  resetAfterSuccess: true;
  /** Tôn trọng Retry-After/rate-limit từ nguồn (nếu lớn hơn). */
  honorRetryAfter: boolean;
}

export interface Source {
  readonly id: string;                       // "windows-toast", "gmail:acc_k3x9"
  readonly type: string;
  readonly accountId?: string;
  readonly channel: CaptureChannel;
  readonly reliability: Reliability;
  readonly backoff: BackoffPolicy;
  /** Cần quyền/đồng ý (hiện ở "Dữ liệu của bạn"), giống MainModule.requiredPermissions. */
  readonly requiredPermissions: string[];

  /** Idempotent: gọi hai lần = một lần. Không ném nếu thiếu quyền → reportHealth("needs-auth"/"failing"). */
  start(ctx: SourceContext): Promise<void>;
  /** Idempotent. Hủy timer/backoff/tiến trình con; không emit sau khi resolve. */
  stop(reason: StopReason): Promise<void>;
  /** Đồng bộ, rẻ, không I/O: ảnh chụp trạng thái nội bộ. Host hợp nhất với bộ đếm trong DB. */
  health(): Omit<SourceHealth, "counters" | "sourceId">;
  /** Bù tin đã lỡ. Phải idempotent và tự tiến con trỏ qua emitBatch. Host gọi sau startup/resume/unlock/network-back. */
  catchUp(req: CatchUpRequest): Promise<CatchUpResult>;
  /** Tự kiểm đầu cuối ("Gửi thông báo thử", Prompt 6.3 #2). Tùy chọn. */
  selfTest?(): Promise<SelfTestResult>;
  /** Host báo trạng thái nguồn điện/mạng để nguồn đổi chu kỳ hỏi (không bắt buộc). */
  onEnvironment?(e: { onBattery: boolean; online: boolean; screenOn: boolean; expanded: boolean }): void;
}
