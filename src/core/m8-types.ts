/**
 * Hợp đồng M8 (Prompt mục 12, Gói 8: công cụ làm việc và Launcher). File CHUNG: chỉ người tích hợp sửa.
 * Thuần kiểu và hằng số, không import electron/node. Mọi agent M8 đọc file này trước.
 *
 * Mỗi vùng có: một mảnh cài đặt (settings.features[ns]), một tiền tố IPC (features/<x>.ts), một nhóm kênh (… _CHANNELS).
 * Kênh gọi từ renderer: window.island.<ns>.invoke("<tên>") = kênh "<ns>:<tên>". Sự kiện main → renderer: window.island.<ns>.on("<tên>").
 */

// ───────────────────────── Ngân sách (12 đầu mục, 12.6) ─────────────────────────
export const LAUNCHER_OPEN_BUDGET_MS = 150;
export const LAUNCHER_MAX_ROWS = 8;
export const LAUNCHER_QUERY_MAX_CHARS = 500;
/** Khi không dùng, công cụ không được tốn CPU: không timer/poll chạy ngầm khi tắt hoặc rảnh. */
export const IDLE_CPU_BUDGET_PERCENT = 0.1;

// ───────────────────────── Launcher (12.1) ─────────────────────────
export const LAUNCHER_GROUPS = ["apps", "files", "commands", "inbox", "calendar", "notes", "clipboard", "tasks", "calc", "units", "zones", "web", "agent", "timer", "draft"] as const;
export type LauncherGroupId = (typeof LAUNCHER_GROUPS)[number];

/** Tiền tố lệnh nhanh: `>` lệnh island, `=` tính toán, `t` thêm việc, `n` ghi chú, `m` soạn tin nháp, `c` tạo sự kiện lịch. */
export const LAUNCHER_PREFIXES = [">", "=", "t", "n", "m", "c"] as const;
export type LauncherPrefix = (typeof LAUNCHER_PREFIXES)[number];

export type LauncherMode = "search" | "command" | "calc" | "task" | "note" | "mail" | "event";

export interface LauncherRow {
  /** Ổn định trong một lần trả lời; dùng để chạy lại (`lnc:run`). */
  id: string;
  group: LauncherGroupId;
  title: string;
  sub?: string;
  /** Tên icon trong renderer/icons ("app", "file", "calc"…) hoặc "ext:.pdf". Không emoji. */
  icon?: string;
  /** Gợi ý phím cho hành động chính / phụ (Ctrl+Enter); rỗng nếu không có hành động phụ. */
  hint?: string;
  altHint?: string;
}
export interface LauncherGroup { id: LauncherGroupId; label: string; rows: LauncherRow[] }
export interface LauncherDraft {
  kind: "mail" | "event";
  /** Trường đã đọc từ câu gõ; CHƯA gửi/tạo. Chỉ gửi sau khi người dùng xác nhận (lnc:run với confirm = true). */
  fields: Record<string, string>;
  needsConfirm: true;
}
export interface LauncherResponse {
  /** Số thứ tự câu hỏi, để renderer bỏ trả lời cũ về muộn. */
  seq: number;
  mode: LauncherMode;
  /** Tổng số dòng ≤ LAUNCHER_MAX_ROWS, gộp theo nhóm theo thứ tự hiển thị. */
  groups: LauncherGroup[];
  indexing: boolean;
  draft?: LauncherDraft;
  /** Thông báo ngắn dưới ô nhập (vd "chỉ mục đang dựng", "đã tắt nguồn Hộp thư"). */
  note?: string;
}
export interface LauncherRunResult { ok: boolean; message: string; /** true = đóng launcher */ close: boolean }
export const LNC_CHANNELS = ["query", "run", "hide", "status", "reindex", "clearUsage", "checkHotkey"] as const;

// ───────────────────────── Tập trung (12.2) ─────────────────────────
export type FocusPhase = "idle" | "focus" | "break";
export interface FocusSessionState {
  phase: FocusPhase;
  /** Tên việc đang làm (gõ tay hoặc lấy từ việc cần làm). */
  task: string;
  taskId?: string;
  subject?: string;
  startedAt: number;
  endsAt: number;
  /** Ứng dụng đang bị chặn THÔNG BÁO (không chặn chạy ứng dụng). */
  blockedApps: string[];
}
export interface FocusStats {
  /** ms tập trung theo ngày (khóa YYYY-MM-DD, giờ địa phương). */
  days: Record<string, number>;
  sessionsToday: number;
  todayMs: number;
  weekMs: number;
  /** 7 phần tử, cũ → mới. */
  last7: number[];
  byTask: Array<{ task: string; ms: number }>;
}
export const FOCUS_CHANNELS = ["state", "start", "stop", "setTask", "stats", "setBlocked"] as const;

// ───────────────────────── Việc cần làm và nhắc (12.2) ─────────────────────────
export type TaskSource = "local" | "google" | "microsoft";
export interface TaskItem {
  id: string;
  source: TaskSource;
  title: string;
  done: boolean;
  due?: number;
  /** Sự kiện lịch hoặc phiên focus gắn kèm. */
  calendarEventId?: string;
  createdAt: number;
  updatedAt: number;
  /** Chỉ có với nguồn ngoài; dùng để đẩy ngược trạng thái xong. */
  remoteId?: string;
}
export const TASK_CHANNELS = ["list", "add", "toggle", "edit", "remove", "link", "sources", "sync"] as const;

export type ReminderTrigger =
  | { kind: "time"; at: number }
  /** Nhắc khi người dùng MỞ ứng dụng (khớp tên tiến trình/tên hiển thị). Không dùng vị trí. */
  | { kind: "app"; app: string };
export interface Reminder {
  id: string;
  text: string;
  trigger: ReminderTrigger;
  createdAt: number;
  firedAt?: number;
  /** "once" mặc định. */
  repeat?: "once" | "daily" | "weekdays";
}
export const RMD_CHANNELS = ["list", "add", "cancel", "snooze", "parse"] as const;

// ───────────────────────── Ghi chú (12.3) ─────────────────────────
export interface NoteMeta {
  id: string;
  file: string;
  title: string;
  createdAt: number;
  tags: string[];
  /** Ứng dụng đang dùng lúc ghi (nếu bật tự gắn thẻ). */
  app?: string;
  voice?: boolean;
}
export const NOTE_CHANNELS = ["list", "get", "save", "remove", "export", "quick", "voiceStart", "voiceChunk", "voiceStop", "open", "checkHotkey"] as const;

// ───────────────────────── Clipboard (12.4) ─────────────────────────
/** Ảnh trong lịch sử clipboard. Ảnh gốc (PNG) chỉ nằm trong RAM của tiến trình chính, tra theo `hash`. */
export interface ClipImage {
  w: number;
  h: number;
  /** Dung lượng PNG gốc. */
  bytes: number;
  hash: string;
  /** Ảnh xem trước nhỏ (data URL). */
  thumb: string;
}
export interface ClipItem {
  id: number;
  /** Chữ đã chép; với mục ảnh là nhãn ngắn ("Ảnh 1920×1080"). */
  text: string;
  ts: number;
  pinned: boolean;
  /** Ứng dụng nguồn nếu biết. */
  app?: string;
  /** Có → mục là ảnh. */
  image?: ClipImage;
}
export type ClipSkipReason = "private-format" | "excluded-app" | "password-like" | "otp" | "secret" | "too-long" | "too-large" | "duplicate" | "disabled";
export interface ClipStatus { enabled: boolean; count: number; pinned: number; persisted: boolean; encrypted: boolean; lastSkip?: ClipSkipReason }
export const CLIP_CHANNELS = ["list", "search", "copy", "pastePlain", "pin", "remove", "clear", "status"] as const;

// ───────────────────────── Shelf (12.4) ─────────────────────────
export type ShelfMode = "path" | "copy";
export interface ShelfEntry {
  id: string;
  name: string;
  path: string;
  mode: ShelfMode;
  size: number;
  addedAt: number;
  missing?: boolean;
  /** Với mode "copy": hết hạn lúc này thì tự dọn. 0 = không hết hạn. */
  expiresAt: number;
}
export interface ShelfStats { count: number; totalBytes: number; copiedBytes: number }
export const SHF_CHANNELS = ["list", "add", "paste", "pasteNow", "remove", "clear", "setMode", "reveal", "share", "stats"] as const;

// ───────────────────────── Công cụ nhanh theo nhóm (12.5) ─────────────────────────
export type QuickGroup = "dev" | "office" | "student" | "creator" | "gamer" | "media";
export const QUICK_TOOLS = ["eyedropper", "screenshot", "clocks", "units", "terminal", "today", "repo", "prep"] as const;
export type QuickToolId = (typeof QUICK_TOOLS)[number];
export interface QuickToolInfo { id: QuickToolId; groups: QuickGroup[]; icon: string; enabled: boolean; available: boolean; reason?: string }
export const QT_CHANNELS = ["list", "run", "convert", "clocks", "pickColor", "capture"] as const;

// ───────────────────────── Cài đặt (settings.features[ns]) ─────────────────────────
export interface LauncherSettings {
  enabled: boolean;
  /** Bật chỉ mục tệp (nền, ưu tiên thấp). Tắt = chỉ tìm ứng dụng + nguồn nội bộ. */
  indexFiles: boolean;
  /** Thư mục người dùng cho phép quét; rỗng = bộ mặc định an toàn (Desktop, Documents, Downloads). KHÔNG quét ổ đĩa nếu chưa cho phép. */
  folders: string[];
  scanDrives: boolean;
  sources: Record<LauncherGroupId, boolean>;
  frecency: boolean;
  /** Múi giờ hiển thị bằng từ khóa (vd "tokyo"); rỗng = bộ mặc định. */
  zones: string[];
}
export const DEFAULT_LAUNCHER_SETTINGS: LauncherSettings = {
  enabled: true,
  indexFiles: true,
  folders: [],
  scanDrives: false,
  sources: Object.fromEntries(LAUNCHER_GROUPS.map((g) => [g, true])) as Record<LauncherGroupId, boolean>,
  frecency: true,
  zones: [],
};

export interface FocusSettings {
  enabled: boolean;
  /** Tên tiến trình (vd "slack.exe") bị chặn THÔNG BÁO khi đang focus; không khóa người dùng khỏi ứng dụng. */
  blockApps: string[];
  muteNotifications: boolean;
  dailyGoalMin: number;
  weeklyStats: boolean;
  autoBreak: boolean;
  /** Gợi ý tên việc từ việc cần làm. */
  askTask: boolean;
}
export const DEFAULT_FOCUS_SETTINGS: FocusSettings = { enabled: true, blockApps: [], muteNotifications: true, dailyGoalMin: 120, weeklyStats: true, autoBreak: false, askTask: true };

export interface TasksSettings {
  enabled: boolean;
  /** Nguồn ngoài chỉ chạy khi người dùng đã đăng nhập tài khoản (cần tài khoản/khóa: xem NOTES). */
  google: boolean;
  microsoft: boolean;
  remindersEnabled: boolean;
  /** Nhắc theo ứng dụng mở (tiến trình đang chạy được dò nhẹ, chỉ khi có lời nhắc loại này). */
  appReminders: boolean;
  showInToday: boolean;
}
export const DEFAULT_TASKS_SETTINGS: TasksSettings = { enabled: true, google: false, microsoft: false, remindersEnabled: true, appReminders: true, showInToday: true };

export interface NotesSettings {
  enabled: boolean;
  /** Thư mục lưu; rỗng = Documents/AgentIsland-Notes. */
  dir: string;
  exportDir: string;
  autoTagApp: boolean;
  /** Phím tắt ghi nhanh; mặc định trống (người dùng đặt, báo xung đột). */
  quickHotkey: string;
  voice: boolean;
}
export const DEFAULT_NOTES_SETTINGS: NotesSettings = { enabled: true, dir: "", exportDir: "", autoTagApp: true, quickHotkey: "", voice: true };

export interface ClipSettings {
  /** Người dùng đã từng tự bật/tắt: khi đó island không bao giờ tự bật lại. */
  userSet?: boolean;
  /** Mặc định TẮT (riêng tư). */
  enabled: boolean;
  maxItems: number;
  /** Phút giữ mục chưa ghim. */
  ttlMinutes: number;
  /** Lưu ra đĩa (mã hóa bằng safeStorage). Mặc định chỉ RAM. */
  persist: boolean;
  skipPasswordLike: boolean;
  skipOtp: boolean;
  skipSecretLike: boolean;
  /** Tên tiến trình nguồn không bao giờ được lưu. */
  excludedApps: string[];
  maxChars: number;
}
export const DEFAULT_CLIP_EXCLUDED_APPS = ["keepass.exe", "keepassxc.exe", "bitwarden.exe", "1password.exe", "dashlane.exe", "lastpass.exe", "nordpass.exe", "enpass.exe", "roboform.exe", "protonpass.exe"];
export const DEFAULT_CLIP_SETTINGS: ClipSettings = { enabled: false, maxItems: 50, ttlMinutes: 1440, persist: false, skipPasswordLike: true, skipOtp: true, skipSecretLike: true, excludedApps: DEFAULT_CLIP_EXCLUDED_APPS, maxChars: 4000 };

export interface ShelfSettings {
  enabled: boolean;
  mode: ShelfMode;
  /** Phút tự dọn bản SAO CHÉP (0 = không tự dọn). Mục "giữ đường dẫn" không bị xóa tệp gốc bao giờ. */
  autoCleanMinutes: number;
  /** Không sao chép tệp lớn hơn mức này (MB); chuyển sang giữ đường dẫn. */
  maxCopyMB: number;
  showSize: boolean;
}
export const DEFAULT_SHELF_SETTINGS: ShelfSettings = { enabled: true, mode: "path", autoCleanMinutes: 240, maxCopyMB: 50, showSize: true };

export interface QuickSettings {
  /** Công cụ người dùng chủ động bật (không hiện mặc định; onboarding bật gợi ý theo hồ sơ). */
  enabled: QuickToolId[];
  groups: QuickGroup[];
  clocks: string[];
}
export const DEFAULT_QUICK_SETTINGS: QuickSettings = { enabled: [], groups: [], clocks: ["Asia/Ho_Chi_Minh", "UTC"] };
