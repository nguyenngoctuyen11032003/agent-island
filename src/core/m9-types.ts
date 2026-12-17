/**
 * Hợp đồng M9 (Prompt mục 13, Gói 9: Live Activity API và plugin). File CHUNG: chỉ người tích hợp sửa.
 * Thuần kiểu và hằng số, không import electron/node. Mọi agent M9 đọc file này trước, rồi NOTES/m9-plan.md.
 *
 * Mô hình: bên ngoài (script, CLI, công cụ CI, plugin dữ liệu) đẩy "activity" (JSON có schema cố định) vào máy chủ cục bộ
 * 127.0.0.1; lõi kiểm schema/giới hạn/quyền → LiveActivity đã chuẩn hóa → ánh xạ thành `Activity` cho trọng tài (module "liveactivity").
 * Cổng này CHỈ nhận dữ liệu hiển thị và trả lại lựa chọn người dùng đã bấm; không bao giờ chạy lệnh hay đọc tệp.
 * Tích hợp có sẵn (CI, tải xuống, OBS, Home Assistant, Jira, Linear) là "connector" nội bộ, mặc định TẮT, cùng đi qua đường kiểm này.
 */

// ───────────────────────── Phiên bản, giới hạn, mặc định ─────────────────────────
/** Số phiên bản API. Giữ tương thích ngược ít nhất một phiên bản chính (13.5). */
export const LA_API_VERSION = 1;
export const LA_HOST = "127.0.0.1";
export const LA_DEFAULT_PORT = 47841;
/** Mã thông báo: `ail_` + base64url(32 byte). Chỉ hiện MỘT LẦN lúc tạo; đĩa chỉ giữ băm SHA-256 + 8 ký tự đầu để nhận diện. */
export const LA_TOKEN_PREFIX = "ail_";

export const LA_LIMITS = {
  /** Kích thước tối đa của MỘT activity đã tuần tự hóa JSON (byte) — 13.1. */
  maxActivityBytes: 4096,
  /** Kích thước tối đa của thân request HTTP/khung WebSocket (byte); lớn hơn → 413 `too_large`, không đọc hết. */
  maxBodyBytes: 16384,
  /** Số activity còn sống tối đa của MỘT plugin. */
  maxPerPlugin: 5,
  /** Tần suất cập nhật tối đa của MỘT plugin (lần/giây, cửa sổ trượt 1 giây). */
  maxUpdatesPerSec: 2,
  /** Số kết nối WebSocket tối đa đồng thời của cả máy chủ. */
  maxWsConnections: 16,
  /** Thời sống tối đa (giây): bắt buộc phải có `expiresIn`, tối đa 24 giờ. */
  maxExpiresInSec: 86_400,
  minExpiresInSec: 1,
  maxActions: 3,
  maxListItems: 8,
  idMax: 64,
  titleMax: 120,
  subtitleMax: 200,
  labelMax: 40,
  itemMax: 80,
  /** SVG icon đã làm sạch tối đa (byte). */
  svgMaxBytes: 2048,
  sourceMax: 64,
} as const;

/** Mã id: chữ, số, `_`, `-`, `.`, `:` (không khoảng trắng, không ký tự điều khiển). */
export const LA_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;

// ───────────────────────── Schema của activity (13.1) ─────────────────────────
export const LA_KINDS = ["progress", "timer", "status", "list", "alert"] as const;
export type LaKind = (typeof LA_KINDS)[number];
/** Plugin chỉ chọn được 3 mức này; mức khẩn do NGƯỜI DÙNG cấp bằng quyền `priority.high` (không có quyền → hạ xuống `normal`). Không bao giờ chạm mức 4 của hệ thống. */
export const LA_PRIORITIES = ["low", "normal", "high"] as const;
export type LaPriority = (typeof LA_PRIORITIES)[number];
export const LA_PRIVACY = ["public", "private"] as const;
export type LaPrivacy = (typeof LA_PRIVACY)[number];
export const LA_TONES = ["run", "wait", "done", "warn", "danger", "info"] as const;
export type LaTone = (typeof LA_TONES)[number];

export interface LaActionInput { id: string; label: string }
export interface LaItemInput { label: string; value?: string }

/** Thứ plugin GỬI. Mọi trường là dữ liệu CHƯA tin cậy cho tới khi qua `validateActivity` (core/la-schema.ts). */
export interface LiveActivityInput {
  /** Phiên bản API; vắng = 1. Khác phiên bản được hỗ trợ → `unsupported_version`. */
  v?: number;
  /** Ổn định theo plugin để cập nhật tiếp (cùng id = cập nhật, không tạo thêm). */
  id: string;
  kind: LaKind;
  title: string;
  subtitle?: string;
  /** Tên trong bộ icon của island, HOẶC chuỗi `<svg …>` (bị làm sạch: không script, không tham chiếu ngoài, ≤ svgMaxBytes). */
  icon?: string;
  /** 0..1; `null` hoặc vắng = không xác định. */
  progress?: number | null;
  /** Mốc kết thúc: epoch mili giây hoặc chuỗi ISO-8601 (cho `timer`, hoặc đếm ngược trên `progress`). */
  endsAt?: number | string;
  /** Chỉ cho `list`: tối đa maxListItems dòng, văn bản thuần. */
  items?: LaItemInput[];
  /** Tối đa 3; chỉ có tác dụng nếu plugin có quyền `actions.callback`. */
  actions?: LaActionInput[];
  priority?: LaPriority;
  tone?: LaTone;
  /** BẮT BUỘC, giây, 1..86400. Hết hạn thì activity tự biến mất. */
  expiresIn: number;
  privacy?: LaPrivacy;
}

export type LaIcon = { name: string } | { svg: string };
export interface LaAction { id: string; label: string }

/** Activity đã kiểm + chuẩn hóa (thứ lõi giữ và renderer nhận). Văn bản luôn là văn bản thuần (không HTML). */
export interface LiveActivity {
  v: typeof LA_API_VERSION;
  id: string;
  /** Plugin sở hữu: id plugin ("<slug>") hoặc "builtin:<connector>". Do máy chủ gán, KHÔNG lấy từ dữ liệu gửi. */
  source: string;
  kind: LaKind;
  title: string;
  subtitle?: string;
  icon?: LaIcon;
  /** 0..1 đã kẹp; vắng = không xác định. */
  progress?: number;
  /** Mốc kết thúc (epoch ms). */
  endsAt?: number;
  items?: LaItemInput[];
  actions: LaAction[];
  /** Mức SAU khi áp quyền (plugin không có `priority.high` thì `high` đã bị hạ). */
  priority: LaPriority;
  tone: LaTone;
  privacy: LaPrivacy;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

// ───────────────────────── Lỗi (13.5: bảng mã lỗi) ─────────────────────────
/** Mã lỗi → mã HTTP. Thông điệp lỗi KHÔNG bao giờ chứa token hay nội dung activity. */
export const LA_ERROR_HTTP = {
  bad_json: 400,
  unsupported_version: 400,
  unauthorized: 401,
  revoked: 401,
  forbidden: 403,
  not_found: 404,
  method_not_allowed: 405,
  too_large: 413,
  bad_schema: 422,
  bad_icon: 422,
  rate_limited: 429,
  quota_exceeded: 429,
  internal: 500,
  disabled: 503,
} as const;
export type LaErrorCode = keyof typeof LA_ERROR_HTTP;
export interface LaError { code: LaErrorCode; message: string; /** Đường dẫn trường sai, ví dụ "actions[1].label". */ field?: string; /** 429: số giây nên chờ. */ retryAfterSec?: number }
export type LaResult<T> = { ok: true; value: T } | { ok: false; error: LaError };

// ───────────────────────── Quyền và plugin (13.3) ─────────────────────────
/** Mặc định plugin KHÔNG có quyền nào. `network` và `actions.callback` là quyền nhạy cảm, phải bật riêng từng cái. */
export const LA_PERMISSIONS = ["liveActivity.write", "notifications.write", "network", "actions.callback", "priority.high"] as const;
export type LaPermission = (typeof LA_PERMISSIONS)[number];
export const LA_SENSITIVE_PERMISSIONS: readonly LaPermission[] = ["network", "actions.callback", "priority.high", "notifications.write"];

/** `manifest.json` của gói plugin. M9 chỉ hỗ trợ plugin DỮ LIỆU THUẦN (chỉ gửi activity qua API); KHÔNG chạy mã của plugin trong island. */
export interface PluginManifest {
  /** Slug: chữ thường, số, `-`; 2..32 ký tự. Thành `id` của plugin. */
  name: string;
  displayName?: string;
  version: string;
  author: string;
  description: string;
  apiVersion?: number;
  permissions: LaPermission[];
  /** Tên miền plugin xin truy cập (chỉ ghi nhận/hiển thị ở M9; plugin dữ liệu thuần không có mạng trong island). */
  network?: string[];
}

export type LaPluginState = "active" | "disabled" | "revoked";
/** Bản ghi lưu trên đĩa (tệp riêng `la-plugins.json`, không nằm trong settings). */
export interface LaPluginRecord {
  id: string;
  name: string;
  version?: string;
  author?: string;
  description?: string;
  tokenHash: string;
  tokenPrefix: string;
  permissions: LaPermission[];
  networkHosts: string[];
  enabled: boolean;
  origin: "manual" | "manifest";
  createdAt: number;
  lastSeenAt?: number;
  revokedAt?: number;
}
/** Thứ renderer thấy (không có băm token). */
export interface LaPluginView extends Omit<LaPluginRecord, "tokenHash"> { state: LaPluginState; activeCount: number }

/** Giao diện lưu bí mật của connector (mật khẩu OBS, token Home Assistant/Jira/Linear, bí mật webhook). Cài đặt thật dùng safeStorage; KHÔNG lưu ở settings/log. Khóa dạng "la.<connector>.<tên>". */
export interface LaSecretStore {
  available(): boolean;
  get(key: string): string | undefined;
  set(key: string, value: string): void;
  delete(key: string): void;
}

// ───────────────────────── Máy chủ cục bộ (13.2) ─────────────────────────
/** Xác thực: header `Authorization: Bearer <token>` (WebSocket: cùng header, hoặc thông điệp đầu tiên `{type:"auth",token}`). KHÔNG nhận token trong URL. */
export const LA_ROUTES = {
  push: "POST /v1/activities",
  remove: "DELETE /v1/activities/:id",
  list: "GET /v1/activities",
  health: "GET /v1/health",
  ws: "GET /v1/ws",
  /** Webhook của connector CI: KHÔNG dùng token plugin; xác thực bằng bí mật HMAC/token riêng của nhà cung cấp. */
  webhook: "POST /v1/webhook/:provider",
} as const;

export type LaWsClientMsg =
  | { type: "auth"; token: string }
  | { type: "push"; activity: LiveActivityInput; ref?: string }
  | { type: "remove"; id: string; ref?: string }
  | { type: "ping" };
export type LaWsServerMsg =
  | { type: "ready"; v: number }
  | { type: "ack"; id: string; ref?: string }
  | { type: "error"; error: LaError; ref?: string }
  /** Chỉ gửi cho plugin có quyền `actions.callback`, khi người dùng bấm nút trên island. */
  | { type: "action"; activityId: string; actionId: string; at: number }
  | { type: "revoked" }
  | { type: "pong" };

/** Đường `island://` (13.2): chỉ MỞ màn hình/gợi ý, không thực hiện hành động có hại; mọi hành động cần người dùng xác nhận trong island. */
export const LA_URL_SCHEME = "island";
export const LA_URL_HOSTS = ["open", "activity", "focus"] as const;
export type LaUrlHost = (typeof LA_URL_HOSTS)[number];
export interface LaUrlAction { host: LaUrlHost; /** open: tên tab đã biết; activity: id; focus: không dùng. */ arg?: string }

// ───────────────────────── Connector tích hợp mẫu (13.4) ─────────────────────────
export const LA_CONNECTOR_IDS = ["ci", "downloads", "obs", "ha", "jira", "linear"] as const;
export type LaConnectorId = (typeof LA_CONNECTOR_IDS)[number];

/** Thứ mọi connector được cấp. `push` đi qua đúng đường kiểm schema/giới hạn như plugin (source = "builtin:<id>"). */
export interface LaConnectorDeps {
  push(input: unknown): LaResult<{ id: string }>;
  remove(id: string): void;
  fetch: typeof fetch;
  /** Có thể undefined nếu runtime không có WebSocket toàn cục (Node 22/Electron 38 có). */
  WebSocket?: typeof WebSocket;
  secrets: LaSecretStore;
  now(): number;
  log(msg: string): void;
  /** Báo lỗi nặng không tự gỡ được (sai token 401, dịch vụ từ chối…): supervisor gọi `stop()` rồi khởi động lại (tối đa LA_CONNECTOR_MAX_RESTARTS) hoặc tắt và hiện `reason`. `reason` là câu ngắn KHÔNG chứa token/nội dung. */
  fail(reason: string): void;
}
export interface LaWebhookRequest { headers: Record<string, string | undefined>; /** Thân thô, chưa parse (cần để kiểm HMAC). */ body: string }
/** Trả `ok:true,value:null` = bỏ qua sự kiện (không phải lỗi). */
export type LaWebhookHandler = (req: LaWebhookRequest, deps: Pick<LaConnectorDeps, "secrets" | "now">) => LaResult<LiveActivityInput | null>;
export interface LaConnector {
  id: LaConnectorId;
  /** Chỉ được gọi khi connector bật trong cài đặt VÀ cổng Live Activity bật. Không timer/poll nào chạy trước `start`. */
  start(deps: LaConnectorDeps): Promise<void> | void;
  /** Dừng sạch: hủy timer, đóng socket, gỡ activity của mình. Idempotent. */
  stop(): Promise<void> | void;
  /** Tuỳ chọn: handler webhook cho `/v1/webhook/:provider` (chỉ connector `ci`). */
  webhooks?: Record<string, LaWebhookHandler>;
}
export type LaConnectorStatus = "off" | "starting" | "running" | "retrying" | "stopped";
export interface LaConnectorView { id: LaConnectorId; enabled: boolean; status: LaConnectorStatus; restarts: number; reason?: string }
/** Supervisor (13.3): tự khởi động lại tối đa vài lần rồi tắt và hiện lý do, không kéo theo island. */
export const LA_CONNECTOR_MAX_RESTARTS = 3;

// ───────────────────────── Cài đặt (mảnh `la`) ─────────────────────────
export interface LaCiSettings { enabled: boolean; github: boolean; gitlab: boolean }
export interface LaDownloadsSettings { enabled: boolean; /** Rỗng = thư mục Downloads của người dùng (chỉ khi bật). */ dir: string }
export interface LaObsSettings { enabled: boolean; host: string; port: number }
export interface LaHaSettings { enabled: boolean; /** ws://host:8123/api/websocket hoặc wss://… (do người dùng nhập). */ url: string; entities: string[] }
export interface LaJiraSettings { enabled: boolean; baseUrl: string; email: string; jql: string; pollMin: number }
export interface LaLinearSettings { enabled: boolean; pollMin: number }
export interface LaIntegrationsSettings { ci: LaCiSettings; downloads: LaDownloadsSettings; obs: LaObsSettings; ha: LaHaSettings; jira: LaJiraSettings; linear: LaLinearSettings }
export interface LaSettings {
  /** Bật máy chủ cục bộ. Mặc định TẮT: tắt thì không nghe cổng nào, không timer. */
  enabled: boolean;
  port: number;
  /** Đăng ký `island://` với Windows (HKCU). Mặc định TẮT. */
  protocol: boolean;
  integrations: LaIntegrationsSettings;
}
export const DEFAULT_LA_SETTINGS: LaSettings = {
  enabled: false,
  port: LA_DEFAULT_PORT,
  protocol: false,
  integrations: {
    ci: { enabled: false, github: true, gitlab: true },
    downloads: { enabled: false, dir: "" },
    obs: { enabled: false, host: "127.0.0.1", port: 4455 },
    ha: { enabled: false, url: "", entities: [] },
    jira: { enabled: false, baseUrl: "", email: "", jql: "assignee = currentUser() AND resolution = Unresolved ORDER BY duedate ASC", pollMin: 5 },
    linear: { enabled: false, pollMin: 5 },
  },
};
/** Chu kỳ poll tối thiểu/tối đa của connector poll (phút). */
export const LA_POLL_MIN = 1;
export const LA_POLL_MAX = 60;

// ───────────────────────── IPC (renderer ↔ main), tiền tố `la:` ─────────────────────────
/**
 * Kênh `la:*` (window.island.la.invoke("<tên>")). Tham số luôn `unknown`, kiểm chặt phía main.
 *  status()                             → LaStatus
 *  plugins()                            → LaPluginView[]
 *  pluginCreate({name, permissions, networkHosts?}) → { plugin: LaPluginView; token: string }   (token chỉ trả MỘT LẦN)
 *  manifestPreview(jsonText)            → LaResult<PluginManifest>   (không tạo gì)
 *  pluginImport(jsonText)               → { plugin: LaPluginView; token: string }  (từ manifest đã xem trước; người dùng đã duyệt quyền)
 *  pluginSetPermissions({id, permissions}) → LaPluginView   (thu hồi quyền → activity liên quan biến mất NGAY nếu mất `liveActivity.write`)
 *  pluginSetEnabled({id, enabled})      → LaPluginView
 *  pluginRevoke(id)                     → void   (xóa token + activity của plugin NGAY; không khôi phục được)
 *  pluginRotate(id)                     → { token: string }   (token mới, token cũ vô hiệu ngay)
 *  activities()                         → LaActivityView[]   (đã chuẩn hóa, để vẽ tab)
 *  action({activityId, actionId})       → { delivered: boolean }   (chuyển nút người dùng bấm về plugin có `actions.callback`)
 *  dismiss(activityId)                  → void   (người dùng đóng một activity)
 *  setSecret({connector, name, value})  → void     hasSecret({connector, name}) → boolean     clearSecret({connector, name}) → void
 *  connectors()                         → LaConnectorView[]
 * Sự kiện main → renderer: `activities` (LaActivityView[]), `plugins` (LaPluginView[]), `connectors` (LaConnectorView[]).
 */
export const LA_CHANNELS = ["status", "plugins", "pluginCreate", "manifestPreview", "pluginImport", "pluginSetPermissions", "pluginSetEnabled", "pluginRevoke", "pluginRotate", "activities", "action", "dismiss", "setSecret", "hasSecret", "clearSecret", "connectors"] as const;
export type LaChannel = (typeof LA_CHANNELS)[number];
export const LA_EVENTS = ["activities", "plugins", "connectors"] as const;

export interface LaStatus {
  enabled: boolean;
  listening: boolean;
  port?: number;
  /** Lý do không nghe được (cổng bận…). */
  error?: string;
  activityCount: number;
  pluginCount: number;
  protocol: boolean;
}
/** Activity gửi cho renderer. `source` hiển thị được (tên plugin). */
export interface LaActivityView extends LiveActivity { sourceName: string }
/** Khóa trong `snapshot.data.liveactivity`. */
export interface LaTabData { activities: LaActivityView[] }

/** Hiệu năng (13.6): từ lúc `island push` tới lúc hiện trên island. */
export const LA_PUSH_TO_SHOW_BUDGET_MS = 200;
