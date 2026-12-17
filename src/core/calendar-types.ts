/**
 * Hợp đồng M3 (lịch và lịch trình). CHỈ KIỂU và hằng số; không logic, không I/O, không Electron.
 * File CHUNG do người tích hợp giữ: agent nào cần đổi hợp đồng thì báo, không tự sửa.
 * Quy ước: thời gian là mili-giây UTC; "phút" là số nguyên; mọi chuỗi từ nguồn ngoài đã bị cắt độ dài ở nơi sinh ra.
 */

export type CalProvider = "ical" | "google" | "graph" | "caldav";
/** Trả lời lời mời của CHÍNH người dùng (chỉ API mới biết; iCal bí mật thì "none"). */
export type CalResponse = "accepted" | "declined" | "tentative" | "needsAction" | "none";

/** Phần mở rộng của CalItem (core/calendar-model.ts: các trường đều TÙY CHỌN để dữ liệu cache cũ vẫn đọc được). */
export interface CalItemExtra {
  provider?: CalProvider;
  /** Số phút trước giờ bắt đầu của từng VALARM/reminder của sự kiện (đã loại trùng, ≥0, sắp tăng dần). */
  alarms?: number[];
  /** Số người tham dự (không tính chính mình nếu biết); 0 hoặc thiếu = không rõ. */
  attendees?: number;
  response?: CalResponse;
  /** STATUS:TENTATIVE (iCal) / showAs tentative. */
  tentative?: boolean;
  /** Người dùng gắn sao hoặc API đánh dấu quan trọng. */
  starred?: boolean;
  /** Có địa điểm vật lý (không phải link họp): dùng cho thời gian di chuyển. */
  physicalLocation?: boolean;
  /** Tài liệu/link đính kèm (https, tối đa 5) cho thẻ Chuẩn bị; chỉ nhà cung cấp có tài khoản mới điền. */
  links?: Array<{ label: string; url: string }>;
}

// ---------------------------------------------------------------- Quy tắc nhắc (mục 7.2)

export interface ReminderSettings {
  /** Mốc nhắc mặc định, phút trước giờ bắt đầu, giảm dần, 0 = đúng giờ. Mặc định [10, 2, 0]. */
  offsets: number[];
  /** Theo từng lịch (calId → mốc); thiếu = dùng offsets. */
  perCalendar: Record<string, number[]>;
  /** Tôn trọng VALARM/reminder của sự kiện (thay cho offsets khi sự kiện có). */
  respectAlarms: boolean;
  /** Leo thang với sự kiện quan trọng (nhiều người, có link họp, gắn sao): 15 bung ngắn, 5 nổi, 1 bung và giữ kèm âm. */
  escalate: boolean;
  /** Cuộc họp trong vòng 2 phút vẫn vượt mọi hồ sơ ngữ cảnh (mặc định bật). */
  meetingBreaksProfiles: boolean;
  /** Phút di chuyển/chuẩn bị mặc định cho sự kiện có địa điểm vật lý (người dùng đặt; không tự tính đường đi). 0 = tắt. */
  travelMin: number;
}
export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  offsets: [10, 2, 0], perCalendar: {}, respectAlarms: true, escalate: true, meetingBreaksProfiles: true, travelMin: 0,
};

/** Ghi đè theo từng sự kiện (khóa theo calId|uid, KHÔNG theo giờ để dời giờ vẫn giữ). */
export interface EventOverride { offsets?: number[]; travelMin?: number; starred?: boolean }

export type ReminderStage = "early" | "soon" | "imminent" | "now" | "started";
/** Cách hiện trên island: brief = bung ngắn rồi về viên thuốc; floating = nổi ở Compact; hold = bung và giữ tới khi xử lý. */
export type ReminderPresence = "brief" | "floating" | "hold";
export interface ActiveReminder {
  key: string;
  stage: ReminderStage;
  /** Mốc (phút trước giờ bắt đầu) đang áp dụng; âm = đã bắt đầu. */
  offsetMin: number;
  priority: 2 | 3 | 4;
  presence: ReminderPresence;
  sound: boolean;
  /** Vượt qua hồ sơ yên lặng (họp trong ≤2 phút và meetingBreaksProfiles). */
  breaksQuiet: boolean;
  /** Đã tính cả thời gian di chuyển (giờ nhắc = start − travel − offset). */
  travelMin: number;
}

/** Hoãn: 1, 5, 10 phút, hoặc "free" = nhắc lại khi hồ sơ yên lặng kết thúc. */
export type SnoozeChoice = 1 | 5 | 10 | "free";

/** Bạn lỡ cuộc họp (máy ngủ/tắt qua giờ nhắc). */
export interface MissedMeeting { key: string; title: string; start: number; end: number; minutesAgo: number; ongoing: boolean; joinable: boolean }

// ---------------------------------------------------------------- Đang họp (mục 7.3)

export type MeetingCertainty = "none" | "possible" | "certain";
export interface MeetingStateInput {
  now: number;
  items: ReadonlyArray<{ key: string; uid: string; calId: string; start: number; end: number; allDay: boolean; busy: boolean; tentative?: boolean; response?: CalResponse; join?: unknown }>;
  /** Mic/camera đang dùng bởi một ứng dụng (module Calls). */
  callActive: boolean;
  /** Khóa các sự kiện người dùng bấm "Tôi không họp" (nhớ qua lần chạy). */
  notMeeting: ReadonlySet<string>;
  /** Đã học: uid (calId|uid) hay bị bấm "Tôi không họp" ≥ ngưỡng thì chỉ coi là "possible". */
  learnedNotMeeting: ReadonlySet<string>;
}
export interface MeetingState { certainty: MeetingCertainty; key?: string; reason: "calendar" | "call" | "both" | "none" }

// ---------------------------------------------------------------- Xung đột, giờ làm việc, múi giờ (mục 7.5)

export interface Conflict { a: string; b: string; overlapStart: number; overlapEnd: number }
export interface WorkHours {
  /** Ngày làm việc, 0 = Chủ nhật … 6 = Thứ bảy. */
  days: number[];
  startMin: number; // phút từ 00:00 giờ địa phương
  endMin: number;
}
export const DEFAULT_WORK_HOURS: WorkHours = { days: [1, 2, 3, 4, 5], startMin: 9 * 60, endMin: 18 * 60 };
export interface TimezoneChange { from: string; to: string; at: number }

// ---------------------------------------------------------------- Dòng thời gian "Hôm nay" (mục 7.6)

export type TimelineEntry =
  | { type: "event"; key: string; at: number; end: number; title: string; allDay: boolean; color: string; join: boolean; conflict: boolean; tentative: boolean; response: CalResponse }
  | { type: "task"; id: string; accountId: string; at: number | null; title: string; done: boolean; list: string }
  | { type: "reminder"; key: string; at: number; title: string; stage: ReminderStage };

export interface TaskItem { id: string; accountId: string; list: string; title: string; due: number | null; done: boolean; updatedAt: number }

// ---------------------------------------------------------------- Tài khoản và nhà cung cấp (mục 7.1)

export type AccountStatus = "ok" | "syncing" | "needs-auth" | "error" | "offline-cache";
export interface CalendarAccountSummary {
  id: string;
  provider: Exclude<CalProvider, "ical">;
  /** Nhãn hiển thị (thường là email; người dùng đổi được). */
  label: string;
  status: AccountStatus;
  lastSyncAt?: number;
  /** Scope đã được cấp: "read" mặc định; "write" chỉ khi người dùng dùng tính năng trả lời lời mời. */
  scopes: Array<"read" | "write" | "tasks">;
  calendars: Array<{ id: string; name: string; color: string; enabled: boolean }>;
}

/** Kết quả đồng bộ một lịch của một nhà cung cấp. */
export interface ProviderSyncResult {
  items: import("./calendar-model").CalItem[];
  /** Token đồng bộ tăng dần mới (Google syncToken / Graph deltaLink); lưu để lần sau chỉ lấy phần đổi. */
  cursor?: string;
  /** true = nhà cung cấp bắt đồng bộ lại toàn bộ (Google 410): items là TOÀN BỘ, thay thế cache. */
  full: boolean;
}
export type ProviderErrorCode = "auth" | "revoked" | "rate-limit" | "network" | "http" | "invalid-response" | "cancelled";

// ---------------------------------------------------------------- IPC mới của calendar (tiền tố "calendar:", chữ hoa được phép)

export const CALENDAR_CHANNELS_M3 = [
  "snooze",        // (key, SnoozeChoice) → boolean
  "notMeeting",    // (key) → boolean: "Tôi không họp"
  "missed",        // () → MissedMeeting[]
  "dismissMissed", // (key) → boolean
  "today",         // () → TimelineEntry[]
  "conflicts",     // () → Conflict[]
  "prepare",       // (key) → PrepareCard | null
  "override",      // (calId|uid, EventOverride | null) → boolean
  "accounts",      // () → CalendarAccountSummary[]
  "connect",       // (provider, opts?) → { ok: true; accountId } | { ok: false; error }   (mở trình duyệt, OAuth PKCE loopback)
  "disconnect",    // (accountId) → boolean (thu hồi token + xóa cache)
  "toggleCalendar",// (accountId, calendarId, enabled) → boolean
  "tasks",         // () → TaskItem[]
  "completeTask",  // (accountId, id) → boolean
  "tzChange",      // () → TimezoneChange | null  (đã chưa bấm bỏ qua)
  "dismissTz",     // () → boolean
] as const;
export type CalendarChannelM3 = (typeof CALENDAR_CHANNELS_M3)[number];

/** Thẻ Chuẩn bị 5 phút trước họp. Chỉ dữ liệu cục bộ; không gửi đi đâu. */
export interface PrepareCard {
  key: string;
  title: string;
  start: number;
  attendees: number;
  /** Tài liệu/link đính kèm đã lọc (https), tối đa 5. */
  links: Array<{ label: string; url: string }>;
  /** Tin gần đây từ những người đó trong Hộp thư (tên người, số tin chưa đọc); rỗng nếu tắt hoặc không có. */
  inboxHints: Array<{ senderName: string; unread: number }>;
}

/** Cài đặt M3 thêm vào fragment "calendar" (settings-fragments/calendar.ts, người tích hợp sửa). */
export interface CalendarM3Settings {
  reminders: ReminderSettings;
  workHours: WorkHours;
  /** Client ID công khai của người dùng (KHÔNG phải bí mật; không đóng gói sẵn trong app). */
  googleClientId: string;
  googleClientSecret: string;
  msClientId: string;
  prepareCard: boolean;
  /** Gợi ý "Ghi chú nhanh"/"Tạo việc" sau họp. */
  afterMeetingHints: boolean;
}
