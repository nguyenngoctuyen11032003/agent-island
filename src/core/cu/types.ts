/**
 * Kiểu dùng chung cho "Điều khiển máy" (Computer Use, gói H-cu). THUẦN: không import electron/fs.
 * Hợp đồng giữa: lõi (src/core/cu), người gác (src/main/cu), máy chủ MCP (src/mcp/cu-server) và giao diện (renderer).
 *
 * Toạ độ trong MỌI hành động là toạ độ ẢNH CHỤP MỚI NHẤT mà trợ lý nhận được (đã thu nhỏ, cạnh dài ≤ 1280 px);
 * người gác đổi sang toạ độ màn hình thật (coords.ts). Mọi chuỗi đến từ model là dữ liệu KHÔNG tin cậy.
 */

export const CU_TOOL_NAMES = [
  "screenshot", "click", "double_click", "right_click", "move", "drag", "scroll", "type_text", "key", "open_app", "list_windows", "focus_window", "wait",
] as const;
export type CuToolName = (typeof CU_TOOL_NAMES)[number];

export type MouseButton = "left" | "right" | "middle";

export const LIMITS = {
  /** Cạnh dài tối đa của ảnh chụp gửi cho model (px). */
  maxImageEdge: 1280,
  /** Độ dài chuỗi (gõ chữ, tên ứng dụng, tiêu đề). */
  maxText: 4000,
  maxAppName: 120,
  maxWaitMs: 10_000,
  /** Số "nấc" cuộn tối đa một lần gọi. */
  maxScroll: 30,
  /** Toạ độ ảnh tối đa chấp nhận (chặn số khổng lồ trước khi so với ảnh thật). */
  maxCoord: 32_768,
  maxKeys: 6,
} as const;

/** Hành động đã kiểm tra, toạ độ vẫn là toạ độ ảnh. */
export type CuAction =
  | { type: "screenshot"; display: number }
  | { type: "move"; x: number; y: number }
  | { type: "click"; x: number; y: number; button: MouseButton; double: boolean }
  | { type: "drag"; fromX: number; fromY: number; toX: number; toY: number }
  | { type: "scroll"; x: number | null; y: number | null; dx: number; dy: number }
  | { type: "type_text"; text: string }
  | { type: "key"; keys: string[] }
  | { type: "open_app"; name: string }
  | { type: "list_windows" }
  | { type: "focus_window"; id: number | null; title: string | null }
  | { type: "wait"; ms: number };

export type CuActionType = CuAction["type"];

/** Mức rủi ro của một hành động. */
export type Risk = "low" | "medium" | "high" | "blocked";

/** Mức phiên do NGƯỜI DÙNG chọn khi bắt đầu. Không có mức nào bỏ qua hỏi cho rủi ro cao. */
export const SESSION_LEVELS = ["ask-medium", "ask-high"] as const;
export type SessionLevel = (typeof SESSION_LEVELS)[number];

export type SessionState = "off" | "armed" | "running" | "paused" | "stopped";

export const STOP_REASONS = ["user", "hotkey", "expired", "lock", "suspend", "secure-desktop", "denied-resume", "error", "shutdown", "disabled", "helper-died"] as const;
export type StopReason = (typeof STOP_REASONS)[number];

export type PauseReason = "user-input";

/** Mã lỗi trả về cho trợ lý (ổn định, tiếng Anh vì dành cho model). */
export type CuErrorCode =
  | "invalid" | "no-session" | "paused" | "stopped" | "expired" | "denied" | "approval-timeout" | "rate-limited"
  | "blocked" | "secure-desktop" | "no-screenshot" | "not-found" | "failed" | "unsupported" | "unauthorized" | "too-large";

export interface CuImage { data: string; mimeType: "image/png"; width: number; height: number }

export type CuResult =
  | { ok: true; text: string; image?: CuImage }
  | { ok: false; code: CuErrorCode; message: string; retryAfterMs?: number };

/** Yêu cầu HTTP từ máy chủ MCP tới người gác: POST /v1/action. */
export interface CuWireRequest { tool: string; args?: unknown }
/** Trả lời HTTP (luôn JSON, HTTP 200 khi người gác đã xử lý, kể cả bị từ chối; mã khác chỉ cho lỗi giao thức/xác thực). */
export type CuWireResponse = CuResult;

// ---------------------------------------------------------------- Trạng thái cho giao diện (IPC cu:status, sự kiện cu:state)

/** Thẻ đang chờ NGƯỜI DÙNG trả lời (hiện ở overlay). Hết giờ = từ chối. */
export interface CuPromptView {
  id: string;
  kind: "action" | "resume" | "propose";
  /** Rủi ro của hành động (kind=action), thấp cho các loại khác. */
  risk: Risk;
  /** Mô tả ngắn đã làm sạch (không có ký tự điều khiển/bidi), vd. `Nhấp chuột trái tại (320, 240)`. */
  title: string;
  /** Lý do cần hỏi (mã ổn định để giao diện dịch): "medium" | "high:hotkey" | "high:shell" | … */
  reasons: string[];
  /** Xem trước nội dung (chữ sắp gõ…); null nếu nhạy cảm/không có. Đã làm sạch, ≤ 200 ký tự. */
  preview: string | null;
  /** Số ký tự sẽ gõ (khi có). */
  textLength: number | null;
  /** Thời điểm hết hạn (ms epoch): sau đó tự từ chối. */
  expiresAt: number;
  /** Chỉ kind=propose: số phút đề xuất. */
  minutes?: number;
}

export interface CuSessionView {
  id: string;
  state: Exclude<SessionState, "off">;
  level: SessionLevel;
  startedAt: number;
  expiresAt: number;
  remainingMs: number;
  actionCount: number;
  /** Mô tả hành động đang làm/vừa làm (đã làm sạch), null nếu chưa có. */
  current: string | null;
  pauseReason: PauseReason | null;
  stopReason: StopReason | null;
  prompt: CuPromptView | null;
}

export type CuBlocker = "unsupported" | "disabled";

export interface CuStatusView {
  /** Hệ điều hành hỗ trợ (Windows). */
  supported: boolean;
  /** Người dùng đã bật tính năng trong Cài đặt (mặc định tắt). */
  enabled: boolean;
  /** Có thể bắt đầu phiên ngay (đã bật, hỗ trợ, chưa có phiên đang chạy). */
  canStart: boolean;
  blocker: CuBlocker | null;
  session: CuSessionView | null;
  hotkey: string;
  /** Thẻ đang chờ người dùng trả lời (gồm thẻ đề xuất phiên khi CHƯA có phiên). Bằng session.prompt nếu có phiên. */
  prompt: CuPromptView | null;
  /** Phiên gần nhất kết thúc vì sao (hiện ở Cài đặt cho đến khi bắt đầu phiên mới). */
  lastStop: { reason: StopReason; at: number } | null;
}

export type CuStartResult =
  | { ok: true; status: CuStatusView }
  | { ok: false; reason: "disabled" | "unsupported" | "already-running" | "hotkey-unavailable" | "helper-failed" | "secure-desktop" | "invalid"; message: string };

/** Một dòng nhật ký kiểm toán (đã che bí mật; không bao giờ chứa chữ đã gõ nếu nhạy cảm — chỉ độ dài). */
export interface CuAuditRecord {
  ts: number;
  /** Mã phiên (ngắn). */
  sid: string;
  seq: number;
  type: CuActionType | "session";
  risk: Risk;
  /** auto = tự chạy; approved/denied = người dùng quyết; blocked = lõi chặn; error = thực thi lỗi; rate-limited; session = sự kiện phiên. */
  decision: "auto" | "approved" | "denied" | "approval-timeout" | "blocked" | "error" | "rate-limited" | "invalid" | "paused" | "session";
  ok: boolean;
  /** Mô tả ngắn đã làm sạch + che bí mật. */
  summary: string;
  sensitive: boolean;
  /** Độ dài chữ đã gõ (khi có). */
  textLength?: number;
  /** Mã lỗi hoặc lý do dừng. */
  code?: string;
}

/** Phiên bản giao thức dây (tăng khi đổi định dạng). */
export const CU_PROTOCOL = 1;
