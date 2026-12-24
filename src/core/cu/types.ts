/**
 * Kiểu dùng chung cho "Điều khiển máy" (Computer Use, gói H-cu). THUẦN: không import electron/fs.
 * Hợp đồng giữa: lõi (src/core/cu), người gác (src/main/cu), máy chủ MCP (src/mcp/cu-server) và giao diện (renderer).
 *
 * Toạ độ trong MỌI hành động là toạ độ ẢNH CHỤP MỚI NHẤT mà trợ lý nhận được (đã thu nhỏ, cạnh dài ≤ 1568 px, ≤ ~1,15 megapixel);
 * người gác đổi sang toạ độ màn hình thật (coords.ts). Mọi chuỗi đến từ model là dữ liệu KHÔNG tin cậy.
 */

export const CU_TOOL_NAMES = ["computer", "open_app", "list_windows", "focus_window", "ui_elements", "batch", "clipboard", "wait_for", "ui_invoke", "ui_set_value", "read_text", "draw"] as const;
export type CuToolName = (typeof CU_TOOL_NAMES)[number];

/** Các `action` của công cụ `computer` — khớp bộ hành động của công cụ computer-use của Anthropic (computer_20251124). */
export const COMPUTER_ACTIONS = [
  "screenshot", "cursor_position", "mouse_move", "left_click", "right_click", "middle_click", "double_click", "triple_click",
  "left_click_drag", "left_mouse_down", "left_mouse_up", "scroll", "type", "key", "hold_key", "wait", "zoom",
] as const;
export type ComputerActionName = (typeof COMPUTER_ACTIONS)[number];

export type MouseButton = "left" | "right" | "middle";

export const LIMITS = {
  /** Cạnh dài tối đa của ảnh chụp gửi cho model (px): càng nét model càng chính xác, nhưng không vượt ngưỡng model xử lý tốt. */
  maxImageEdge: 1568,
  /** Tổng số điểm ảnh tối đa (~1,15 megapixel): 16:9 → 1430×804. */
  maxImagePixels: 1_150_000,
  /** Độ dài chuỗi (gõ chữ, tên ứng dụng, tiêu đề). */
  maxText: 4000,
  maxAppName: 120,
  maxWaitMs: 10_000,
  /** Giữ phím tối đa (ms). */
  maxHoldMs: 10_000,
  /** Số "nấc" cuộn tối đa một lần gọi. */
  maxScroll: 100,
  /** Toạ độ ảnh tối đa chấp nhận (chặn số khổng lồ trước khi so với ảnh thật). */
  maxCoord: 32_768,
  maxKeys: 6,
  /** Số tổ hợp tối đa trong một chuỗi phím kiểu xdotool ("Down Down Return"). */
  maxKeySeq: 8,
  /** Đợi khung hình ổn định sau hành động (ms): tối đa, và tối đa khi mở ứng dụng. */
  settleMaxMs: 600,
  settleOpenMs: 2_000,
  /** `batch`: số hành động tối đa gộp trong một lời gọi (mỗi hành động vẫn đi qua đủ người gác: rủi ro, duyệt, tần suất, nhật ký). */
  maxBatch: 8,
  /** `ui_elements`: số phần tử trả về tối đa, mặc định và biên. */
  uiDefaultMax: 60,
  uiMaxMax: 150,
  maxQuery: 80,
  /** Cùng một hành động liên tiếp mà màn hình KHÔNG đổi: nhắc từ lần thứ N, từ chối từ lần thứ M (chống kẹt vòng lặp tốn token). */
  /** `wait_for`: thời gian đợi tối đa (ms). */
  waitForMaxMs: 15_000,
  /** `clipboard` set / `ui_set_value`: độ dài chữ tối đa; `read_text`: số ký tự trả về mặc định và tối đa. */
  maxClipText: 4000,
  readTextDefault: 2000,
  readTextMax: 8000,
  /** `draw`: số nét, tổng số điểm và thời gian di chuột tối đa một lời gọi; mỗi `strokesPerSlot` nét tốn một suất tần suất (mỗi nét là một lần nhấn chuột). */
  maxStrokes: 100,
  maxDrawPoints: 2000,
  maxDrawMs: 30_000,
  strokesPerSlot: 5,
  stuckWarnAt: 3,
  stuckStopAt: 6,
} as const;

/** Hành động đã kiểm tra, toạ độ vẫn là toạ độ ảnh. `mods`: phím bổ trợ (đã chuẩn hoá) GIỮ trong lúc nhấp/cuộn/kéo. */
export type CuAction =
  | { type: "screenshot"; display: number }
  | { type: "cursor_position" }
  | { type: "move"; x: number; y: number }
  | { type: "click"; x: number | null; y: number | null; button: MouseButton; count: 1 | 2 | 3; mods: string[] }
  | { type: "mouse_button"; down: boolean; x: number | null; y: number | null }
  | { type: "drag"; fromX: number | null; fromY: number | null; toX: number; toY: number; mods: string[] }
  /** Vẽ nhiều nét liền (mỗi nét: nhấn, di liên tục, nhả) bằng nút trái; toạ độ theo ảnh, cho phép số lẻ. */
  | { type: "draw"; strokes: DrawStroke[] }
  | { type: "scroll"; x: number | null; y: number | null; dx: number; dy: number; mods: string[] }
  | { type: "type_text"; text: string }
  | { type: "key"; keys: string[]; then: string[][] }
  | { type: "hold_key"; keys: string[]; ms: number }
  | { type: "zoom"; x1: number; y1: number; x2: number; y2: number }
  /** `newWindow`: luôn mở thêm cửa sổ; vắng mặt = dùng lại cửa sổ đang mở của ứng dụng đó nếu có. */
  | { type: "open_app"; name: string; newWindow?: true }
  | { type: "list_windows" }
  | { type: "focus_window"; id: number | null; title: string | null }
  | { type: "wait"; ms: number }
  /** Đọc cây UI Automation của cửa sổ trước nhất (hoặc cửa sổ `windowId`): nút/ô nhập/menu có TÊN + toạ độ tâm theo ảnh. Chỉ đọc, không ảnh. */
  | { type: "ui_elements"; query: string | null; max: number; windowId: number | null }
  /** Đọc/ghi CHỮ trong clipboard (không gõ từng phím): dán chữ dài nhanh và chắc hơn `type_text`. `get` có thể chứa dữ liệu riêng tư. */
  | { type: "clipboard"; op: "get" | "set"; text: string | null }
  /** Đợi (tối đa `timeoutMs` ≤ 15 s) cửa sổ có tiêu đề / phần tử UI Automation xuất hiện (hoặc biến mất nếu `gone`). Chỉ đọc. */
  | { type: "wait_for"; title: string | null; element: string | null; role: string | null; gone: boolean; timeoutMs: number }
  /** Kích hoạt phần tử UIA (Invoke/Toggle/Select/Expand) theo `#n` của ui_elements hoặc (tên, vai trò): như nhấp nhưng không cần toạ độ. */
  | { type: "ui_invoke"; target: UiTarget }
  /** Đặt giá trị ô nhập qua UIA ValuePattern (không gõ phím). Từ chối ô mật khẩu. */
  | { type: "ui_set_value"; target: UiTarget; value: string }
  /** Đọc chữ của phần tử/cửa sổ qua UIA (đã che bí mật, bị chặn độ dài, bỏ ô mật khẩu). */
  | { type: "read_text"; target: UiTarget | null; maxChars: number }
  /** Gộp 1–8 hành động của `computer` thành một lời gọi; chỉ ảnh cuối. Người gác chạy TỪNG bước như một lời gọi riêng. */
  | { type: "batch"; steps: CuAction[] };

/** Một nét của `draw`: đường qua các điểm (thẳng hoặc cong mượt, có thể khép kín), hoặc elip/cung (độ; 0 = phải, 90 = xuống). */
export type DrawStroke =
  | { kind: "path"; points: Array<{ x: number; y: number }>; smooth: boolean; closed: boolean }
  | { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number; from: number; to: number; rotate: number };

/** Đích của thao tác UIA: số thứ tự `#n` ở lần ui_elements gần nhất, hoặc (tên, vai trò) trong cửa sổ `windowId` (null = trước nhất). */
export type UiTarget = { n: number } | { name: string; role: string | null; windowId: number | null };

export type CuActionType = CuAction["type"];

/** Mức rủi ro của một hành động. */
export type Risk = "low" | "medium" | "high" | "blocked";

/** Mức phiên do NGƯỜI DÙNG chọn khi bắt đầu. Không có mức nào bỏ qua hỏi cho rủi ro cao. */
export const SESSION_LEVELS = ["ask-medium", "ask-high"] as const;
export type SessionLevel = (typeof SESSION_LEVELS)[number];

export type SessionState = "off" | "armed" | "running" | "paused" | "stopped";

export const STOP_REASONS = ["user", "hotkey", "lock", "suspend", "secure-desktop", "error", "shutdown", "disabled", "helper-died", "escape"] as const;
export type StopReason = (typeof STOP_REASONS)[number];

export type PauseReason = "user-input";

/** Mã lỗi trả về cho trợ lý (ổn định, tiếng Anh vì dành cho model). */
export type CuErrorCode =
  | "invalid" | "no-session" | "paused" | "stopped" | "denied" | "approval-timeout" | "rate-limited"
  | "blocked" | "secure-desktop" | "no-screenshot" | "not-found" | "failed" | "unsupported" | "unauthorized" | "too-large" | "stuck" | "focus-changed" | "cancelled"
  /** Người dùng giành máy một lúc rồi ngừng tay (hoặc nói thêm): hành động này CHƯA làm, nhìn lại màn hình rồi làm tiếp. */
  | "resumed";

export interface CuImage { data: string; mimeType: "image/png" | "image/jpeg"; width: number; height: number }

export type CuResult =
  | { ok: true; text: string; image?: CuImage }
  | { ok: false; code: CuErrorCode; message: string; retryAfterMs?: number };

/** Yêu cầu HTTP từ máy chủ MCP tới người gác: POST /v1/action. */
export interface CuWireRequest { tool: string; args?: unknown }
/** Trả lời HTTP (luôn JSON, HTTP 200 khi người gác đã xử lý, kể cả bị từ chối; mã khác chỉ cho lỗi giao thức/xác thực). */
export type CuWireResponse = CuResult;

// ---------------------------------------------------------------- Trạng thái cho giao diện (IPC cu:status, sự kiện cu:state)

/** Thẻ duyệt một hành động rủi ro cao đang chờ NGƯỜI DÙNG trả lời (hiện trong bong bóng chat). Hết giờ = từ chối. Không còn loại thẻ nào khác. */
export interface CuPromptView {
  id: string;
  kind: "action";
  /** Rủi ro của hành động. */
  risk: Risk;
  /** Mô tả ngắn đã làm sạch (không có ký tự điều khiển/bidi), vd. `Nhấp chuột trái tại (320, 240)`. */
  title: string;
  /** Lý do cần hỏi (mã ổn định để giao diện dịch): "medium" | "high:hotkey" | "high:shell" | … */
  reasons: string[];
  /** Xem trước nội dung (chữ sắp gõ…); null nếu nhạy cảm/không có. Đã làm sạch + che bí mật, tối đa 600 ký tự (thẻ cao hơn khi dài). */
  preview: string | null;
  /** `preview` là gì: chữ sắp GỬI đi trong ô soạn, hay lời của hộp xác nhận XÓA. Không có = chữ trợ lý sắp gõ. Có mà `preview` null = không đọc được, giao diện nói rõ. */
  previewOf?: "send" | "delete";
  /** Ứng dụng và tên cửa sổ sẽ nhận thao tác (đã làm sạch, KHÔNG tin cậy), để người dùng thấy ngay khi trợ lý chọn nhầm cửa sổ. */
  app?: { name: string; window: string };
  /** Chỉ khi là việc GỬI: tên ô soạn (thường có tên người nhận), đã làm sạch. "" = không đọc được, giao diện nhắc người dùng tự nhìn. */
  to?: string;
  /** Số ký tự sẽ gõ (khi có). */
  textLength: number | null;
  /** Chỉ thẻ duyệt LÔ: mô tả từng bước (đã làm sạch/che bí mật). Duyệt này CHỈ áp cho đúng các bước liệt kê ở đây (D-F3). */
  steps?: string[];
  /** Chỉ thẻ duyệt lô: số bước KHÔNG liệt kê ở `steps` (sẽ hỏi lại riêng từng bước, không nằm trong duyệt gộp). */
  moreSteps?: number;
  /** Thời điểm hết hạn (ms epoch): sau đó tự từ chối. */
  expiresAt: number;
  /** Cửa sổ trợ lý báo đang trả lời được thẻ này bằng giọng nói: thẻ hiện thêm một dòng gợi ý. Chỉ để hiển thị. */
  voiceHint?: boolean;
}

export interface CuSessionView {
  id: string;
  state: Exclude<SessionState, "off">;
  level: SessionLevel;
  startedAt: number;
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
  /** Thẻ duyệt đang chờ người dùng trả lời. Bằng session.prompt nếu có phiên. */
  prompt: CuPromptView | null;
  /** Phiên gần nhất kết thúc vì sao (hiện ở Cài đặt cho đến khi bắt đầu phiên mới). `session` vẫn giữ phiên đã dừng (state "stopped") tới phiên kế. */
  lastStop: { reason: StopReason; at: number } | null;
}

export type CuStartResult =
  | { ok: true; status: CuStatusView }
  | { ok: false; reason: "disabled" | "unsupported" | "already-running" | "hotkey-unavailable" | "helper-failed" | "secure-desktop" | "invalid" | "cancelled"; message: string };

/** Kênh cu:control-status và sự kiện cu:control: trợ lý có đang điều khiển máy không (xem core/cu/control.ts). */
export type CuControlPhase = "idle" | "working" | "paused";
export interface CuControlView { phase: CuControlPhase }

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
