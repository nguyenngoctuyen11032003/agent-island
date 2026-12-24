/**
 * HỢP ĐỒNG Trợ lý đa nhà cung cấp (Phase 0). Agent A cài đặt provider, agent B dựng UI trên hợp đồng này.
 * Quy tắc: chỉ THÊM (trường tùy chọn, kiểu mới); không đổi/xóa chữ ký đã có — người tích hợp kiểm tra.
 * File thuộc core/: không import Electron/Node để dùng được cả ở main lẫn renderer.
 */

export type ProviderId = "claude" | "codex";
export const PROVIDER_IDS: readonly ProviderId[] = ["claude", "codex"];

export type ModelTier = "fast" | "balanced" | "deep";
export type Effort = "low" | "medium" | "high";
export const EFFORTS: readonly Effort[] = ["low", "medium", "high"];

export interface ModelInfo {
  id: string;
  provider: ProviderId;
  label: string;
  description?: string;
  tier?: ModelTier;
  efforts?: Effort[];
  contextWindow?: number;
  /** Người dùng tự nhập (không có trong danh sách mặc định). */
  custom?: boolean;
  /** (Agent A) Mọi mức effort CLI nhận cho model này, kể cả ngoài low/medium/high (vd "xhigh", "max"). */
  effortLevels?: string[];
  /** (Agent A) Model mặc định của provider (id "" = để CLI tự chọn). */
  isDefault?: boolean;
}

export interface ProviderStatus {
  id: ProviderId;
  installed: boolean;
  version?: string;
  /** "unknown": không kiểm tra được mà không tốn token; lần chạy đầu sẽ quyết định. */
  loggedIn: boolean | "unknown";
  binaryPath?: string;
  error?: string;
  /** Bản CLI do chính ứng dụng tải về (không có trong PATH): cài/gỡ được ngay trong Cài đặt. */
  managed?: boolean;
}

/**
 * Cài CLI + đăng nhập ngay trong ứng dụng (không cần terminal), giống cách tiện ích VS Code làm. Ứng dụng KHÔNG xử lý mật khẩu hay token:
 * nó tải bản CLI chính thức (kiểm tra mã băm) rồi chạy lệnh đăng nhập chính thức của CLI (`claude auth login`, `codex login`) — CLI tự mở
 * trình duyệt và tự lưu phiên. Sự kiện phát ở kênh `providers:setup`.
 */
export type SetupPhase = "install" | "login" | "logout";
export type SetupStep = "fetch" | "download" | "verify" | "extract" | "check" | "browser" | "code" | "wait";
export interface CliSetupEvent {
  id: ProviderId;
  phase: SetupPhase;
  state: "running" | "done" | "error" | "cancelled";
  step?: SetupStep;
  /** 0–100 khi biết (tải về). */
  pct?: number;
  /** Đã tải / tổng (byte), để hiện "120 / 326 MB". */
  bytes?: number;
  total?: number;
  /** Liên kết đăng nhập CLI in ra (chỉ dạng https của nhà cung cấp) — dùng khi trình duyệt không tự mở. */
  url?: string;
  /** Mã một lần (đăng nhập bằng mã thiết bị của Codex). */
  code?: string;
  /** CLI đang chờ người dùng dán mã xác thực (Claude khi trình duyệt không gọi lại được máy này). */
  needCode?: boolean;
  /** Mã lỗi ngắn + thông điệp đã che secret. */
  message?: string;
}

export interface RunRequest {
  convId: string;
  messages: { role: "user" | "assistant"; content: string }[];
  model: string;
  effort?: string;
  system?: string;
  signal: AbortSignal;
  /** Provider được phép dùng tiến trình giữ sống (một cho giọng nói, một cho gõ chữ) để trả lời nhanh hơn. */
  live?: "voice" | "text";
  /** (h-vfast) Ghi mốc đo độ trễ (chỉ khi bật AGENT_ISLAND_VOICE_TRACE). */
  trace?: (name: string, extra?: Record<string, unknown>) => void;
}

/** (h-vfast) Cấu hình để khởi động trước một phiên nói trực tiếp. Chỉ khởi động tiến trình, KHÔNG gửi câu hỏi nào. */
export interface WarmRequest {
  live?: "voice" | "text"; model?: string; effort?: string; system: string;
  /** Cuộc trò chuyện sắp nhắn (thiếu = cuộc mới). Phiên giữ sống đang nhớ cuộc khác thì dựng lại NGAY lúc này, thay vì lúc bấm gửi. */
  convId?: string;
}

export type StreamErrorCode = "not_installed" | "not_logged_in" | "rate_limited" | "timeout" | "cancelled" | "failed";

export type StreamEvent =
  | { t: "start" }
  | { t: "delta"; text: string }
  | { t: "thinking"; text: string }
  | { t: "usage"; input?: number; output?: number; costUsd?: number }
  | { t: "done"; text: string; /** (Agent A) true khi người dùng bấm dừng: `text` là phần đã nhận. */ stopped?: boolean }
  | { t: "error"; code: StreamErrorCode; message: string; hint?: string; suggest?: ProviderSuggestion };

/** (Agent A) Lệnh/hướng dẫn kèm lỗi, ví dụ "claude auth login". UI hiển thị; KHÔNG tự chạy. */
export interface ProviderSuggestion {
  /** Provider còn dùng được: UI có thể đề nghị "chuyển sang X" — main không tự đổi. */
  provider: ProviderId;
  model?: string;
  reason: string;
}

export interface ChatProvider {
  id: ProviderId;
  detect(): Promise<ProviderStatus>;
  /** Như detect() nhưng kết quả "dùng được" đã quá hạn thì trả ngay và làm mới ở nền (lúc giao việc, không bắt người dùng chờ CLI chạy). */
  detectFast?(): Promise<ProviderStatus>;
  listModels(): Promise<ModelInfo[]>;
  /** Luồng kết thúc bằng đúng MỘT sự kiện "done" hoặc "error". Hủy qua req.signal → error "cancelled". */
  run(req: RunRequest): AsyncIterable<StreamEvent>;
  /** (h-vfast) Khởi động trước (dò CLI, dựng tiến trình bền vững) khi bắt đầu nói trực tiếp. Không tốn token. */
  warm?(req: WarmRequest): Promise<void>;
  /** (h-vfast) Kết thúc phiên nói trực tiếp: tắt tiến trình bền vững. An toàn khi gọi nhiều lần. */
  endLive?(force?: boolean): void;
}

/** Usage lưu kèm tin nhắn (ChatMessage.usage). */
export interface MessageUsage { input?: number; output?: number; costUsd?: number }

/* ---------- IPC (tên kênh đã chốt) ---------- */

export const CHAT_CHANNELS = {
  /** invoke() → ProviderStatus[] */
  providers: "chat:providers",
  /** invoke(provider?: ProviderId) → ModelInfo[] */
  models: "chat:models",
  /** invoke(convId: string | null, text: string, mode: "text" | "voice", opts?: ChatSendOptions) — mở rộng chat:send cũ bằng tham số thứ 4. */
  send: "chat:send",
  /** main → renderer: ChatStreamPayload */
  stream: "chat:stream",
  /** invoke() */
  stop: "chat:stop",
  /** invoke(convId: string, opts?: ChatSendOptions) — chạy lại tin người dùng cuối; `opts.text` thay nội dung tin đó trước khi chạy. */
  regenerate: "chat:regenerate",
  /** invoke(convId: string, model: string, provider: ProviderId) — nhớ model theo hội thoại. */
  setModel: "chat:set-model",
} as const;

export interface ChatSendOptions {
  model?: string; provider?: ProviderId; effort?: Effort;
  /** true = model/provider do chế độ "Tự động" chọn (theo câu hỏi), không phải người dùng chọn: không được nhớ cho hội thoại và không quyết model của việc work/computer. */
  auto?: boolean;
  /** Chỉ dùng cho chat:regenerate: nội dung mới (≤ 8000 ký tự) thay tin người dùng cuối ("sửa tin cuối"). chat:send bỏ qua. */
  text?: string;
}

/** Sự kiện đẩy qua chat:stream: một StreamEvent gắn với hội thoại + tin nhắn trợ lý đang được trả lời. */
export type ChatStreamPayload = StreamEvent & { convId: string; msgId: string; model?: string; provider?: ProviderId; /** Tin báo "đã dừng": hiện chữ, không đọc to. */ silent?: boolean };
