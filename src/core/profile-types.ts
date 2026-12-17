/**
 * Hợp đồng M4 (hồ sơ ngữ cảnh và trọng tài nâng cấp, Prompt mục 8). CHỈ KIỂU và hằng số; không logic, không I/O, không Electron.
 * File CHUNG do người tích hợp giữ: agent nào cần đổi hợp đồng thì ghi vào "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong NOTES của vùng mình.
 * Thời gian là mili-giây UTC; mọi danh sách ứng dụng là tên tiến trình chữ thường bỏ ".exe" (vd "teams", "vlc").
 */
import type { CalendarState } from "./calendar-model";

// ---------------------------------------------------------------- Hồ sơ

export type BuiltinPrimaryId = "normal" | "meeting" | "focus" | "presenting" | "movie" | "game" | "sleep" | "away";
export type BuiltinOverlayId = "low-battery" | "private-share";
/** Id hồ sơ: dựng sẵn hoặc do người dùng tạo ("custom:<8 hex>"). */
export type ProfileId = BuiltinPrimaryId | BuiltinOverlayId | `custom:${string}`;
export const BUILTIN_PRIMARY: readonly BuiltinPrimaryId[] = ["normal", "meeting", "focus", "presenting", "movie", "game", "sleep", "away"];
export const BUILTIN_OVERLAYS: readonly BuiltinOverlayId[] = ["low-battery", "private-share"];
/** Thứ tự ưu tiên mặc định của hồ sơ chính (đầu danh sách thắng): Trình chiếu, Họp, Chơi game, Xem phim, Tập trung, Ngủ, Vắng mặt, Bình thường. */
export const DEFAULT_PRIORITY: readonly BuiltinPrimaryId[] = ["presenting", "meeting", "game", "movie", "focus", "sleep", "away", "normal"];

// ---------------------------------------------------------------- Tín hiệu (đầu vào của bộ nhận diện)

export type ScreenShare = "yes" | "maybe" | "no";
export interface ForegroundFacts {
  /** Tên tiến trình chữ thường, bỏ .exe. */
  exe: string;
  /** Đường dẫn đầy đủ nếu đọc được (QueryFullProcessImageName, quyền hạn chế); rỗng nếu không. */
  path: string;
  /** Tên lớp cửa sổ (vd "screenClass" của PowerPoint slideshow). */
  cls: string;
  /** Cửa sổ phủ kín màn hình chứa nó. */
  covers: boolean;
  /** Cửa sổ phóng to thường (khác toàn màn hình). */
  zoomed: boolean;
  /** Ở màn hình của island. */
  onIslandMonitor: boolean;
  /** Cửa sổ do shell/Agent Island (đã loại khỏi mọi suy luận). */
  ignored: boolean;
}
export interface Signals {
  now: number;
  /** Phút trong ngày theo giờ máy (0..1439) và thứ (0 = Chủ nhật), để xét giờ ngủ. */
  minuteOfDay: number;
  weekday: number;
  /** Lịch: có họp đang diễn ra (module Lịch, M3). */
  calendarMeeting: "none" | "possible" | "certain";
  /** Ứng dụng đang dùng mic hoặc camera (ConsentStore; module Calls). */
  callApps: Array<{ exe: string; kind: "mic" | "cam" }>;
  foreground: ForegroundFacts | null;
  /** SHQueryUserNotificationState (1..7): 3 = D3D toàn màn hình, 4 = chế độ trình chiếu, 6 = giờ yên lặng/Focus của Windows. 0 = không đọc được. */
  qns: number;
  /** Phiên phát media đang chạy (SMTC). */
  media: { playing: boolean; exe?: string; hasVideo?: boolean } | null;
  /** Pomodoro/Focus của island đang chạy. */
  focusSession: boolean;
  screenShare: ScreenShare;
  /** Ứng dụng đang chụp/chia sẻ màn hình nếu biết (graphicsCaptureProgrammatic / WithoutBorder). */
  captureApps: string[];
  /** Giây không thao tác; null = không đọc được. */
  idleSec: number | null;
  locked: boolean;
  battery: { percent: number; charging: boolean } | null;
  /** Người dùng bật che riêng tư thủ công (settings.privacyMode). */
  manualPrivacy: boolean;
}

// ---------------------------------------------------------------- Chính sách theo hồ sơ (bảng 8.3, dạng dữ liệu thuần)

/** Island hiển thị gì. */
export type DisplayPolicy = "full" | "meeting-tools" | "timer-only" | "hidden" | "edge-reveal" | "hud-optional";
/** Việc khẩn (cuộc gọi VIP, báo thức, pin <5%, agent xin quyền…) được xử lý thế nào. */
export type UrgentPolicy = "show" | "name-only" | "brief" | "flag-only" | "chip" | "sound-chip" | "alarm-only" | "per-settings";
/** Tin thường: hiện, vào hộp thư im lặng (không hiện nhưng đếm), hay vào hộp thư. */
export type NormalPolicy = "show" | "inbox-silent" | "inbox";
/** Việc làm sau khi hồ sơ kết thúc. */
export type Aftercare = "none" | "after-meeting" | "after-focus" | "after-presentation" | "after-movie" | "after-game" | "morning" | "on-return";
/** Yêu cầu duyệt quyền của agent (mức 4): tự bung và giữ, hay chỉ chip nhỏ. */
export type PermissionPolicy = "auto-expand" | "chip";

export interface ProfilePolicy {
  display: DisplayPolicy;
  urgent: UrgentPolicy;
  normal: NormalPolicy;
  aftercare: Aftercare;
  permission: PermissionPolicy;
  /** Ẩn nội dung riêng tư (tiêu đề, người gửi) kể cả khi hiện. */
  hidePrivate: boolean;
  /** Âm thanh: bình thường, rất nhẹ, hoặc tắt. */
  sound: "normal" | "minimal" | "off";
}

// ---------------------------------------------------------------- Định nghĩa hồ sơ

export type ProfileKind = "primary" | "overlay";
export interface ProfileRule {
  /** Ứng dụng nhận diện thêm (tiền cảnh hoặc dùng mic/camera tùy hồ sơ). */
  apps: string[];
  /** Ngủ: khung giờ (phút trong ngày; qua nửa đêm nếu start > end) và ngày áp dụng. */
  schedule?: { startMin: number; endMin: number; days: number[] };
  /** Vắng mặt: số phút không thao tác. */
  idleMinutes?: number;
  /** Pin yếu: ngưỡng phần trăm. */
  batteryBelow?: number;
}
export interface Profile {
  id: ProfileId;
  name: string;
  /** Tên icon trong bộ icon của renderer. */
  icon: string;
  kind: ProfileKind;
  builtin: boolean;
  enabled: boolean;
  rule: ProfileRule;
  policy: ProfilePolicy;
  /** Vào hồ sơ sau khi tín hiệu ổn định ngần này ms (mặc định: phim, game 3 000; còn lại 0). */
  enterMs: number;
  /** Rời hồ sơ sau khi hết tín hiệu ngần này ms (phim, game 10 000; họp, trình chiếu 30 000; còn lại 0). */
  exitMs: number;
}

// ---------------------------------------------------------------- Bằng chứng và trạng thái

export type EvidenceKind =
  | "calendar" | "call-app" | "meeting-app-foreground" | "pomodoro" | "qns-presentation" | "slideshow-window" | "capture-app"
  | "fullscreen-video" | "media-playing" | "player-app" | "game-app" | "qns-d3d" | "schedule" | "idle" | "locked" | "battery" | "manual-privacy" | "windows-focus" | "override" | "default";
export interface Evidence { kind: EvidenceKind; /** Tên ứng dụng hoặc chi tiết ngắn (đã cắt ≤ 60 ký tự); không bao giờ là nội dung riêng tư. */ detail?: string }

/** Ghi đè thủ công. */
export interface ProfileOverride {
  profile: ProfileId;
  /** Hết hạn (epoch ms). */
  until: number;
  setAt: number;
}
export interface ProfileState {
  primary: ProfileId;
  overlays: BuiltinOverlayId[];
  /** Từ khi vào hồ sơ chính hiện tại. */
  since: number;
  /** Vì sao đang ở hồ sơ này (cho dòng "Bật vì: đang họp Teams (lịch và mic)"). */
  reasons: Evidence[];
  /** Hồ sơ đang chờ vào (chưa đủ thời gian ổn định) hoặc chờ rời. */
  pending?: { to: ProfileId; at: number; mode: "enter" | "exit" };
  override?: ProfileOverride;
  /** Hồ sơ vừa kết thúc (để tạo bản tóm tắt sau đó). */
  ended?: { id: ProfileId; from: number; to: number };
}

/** Điều người dùng đã sửa ("Sai rồi", "Không áp hồ sơ này cho ứng dụng này nữa"). Lưu bền, dùng để đoán đúng hơn. */
export interface ProfileCorrection {
  profile: ProfileId;
  /** Ứng dụng tiền cảnh lúc sửa; rỗng = áp mọi ứng dụng. */
  exe: string;
  /** Hồ sơ nên dùng thay vì sai (thường "normal"). */
  instead: ProfileId;
  count: number;
  /** Khóa tín hiệu chính gây ra (EvidenceKind). */
  evidence: EvidenceKind;
  at: number;
}

// ---------------------------------------------------------------- Cài đặt (fragment "profiles", người tích hợp thêm)

export interface ProfileSettings {
  enabled: boolean;
  /** Thứ tự ưu tiên hồ sơ chính (id; hồ sơ thiếu thì nối cuối theo mặc định). */
  priority: ProfileId[];
  /** Hồ sơ riêng của người dùng. */
  custom: Profile[];
  /** Sửa hồ sơ dựng sẵn: chỉ ghi các trường đã đổi (policy/rule/enabled/enterMs/exitMs/name). */
  builtinPatch: Partial<Record<ProfileId, Partial<Pick<Profile, "name" | "enabled" | "enterMs" | "exitMs" | "rule" | "policy">>>>;
  gameApps: string[];
  playerApps: string[];
  meetingApps: string[];
  /** Thư viện game quét được (Steam/Epic/Xbox/GOG: thư mục cài; tên tiến trình khớp theo đường dẫn nằm trong đó). */
  scanLibraries: boolean;
  /** Ứng dụng đã bị loại khỏi một hồ sơ: profileId → danh sách exe. */
  excludedApps: Record<string, string[]>;
  corrections: ProfileCorrection[];
  /** Phím tắt đổi hồ sơ nhanh (Electron accelerator; rỗng = tắt). */
  hotkey: string;
  /** Tóm tắt sau hồ sơ (aftercare). */
  aftercare: boolean;
}
export const DEFAULT_PROFILE_SETTINGS: ProfileSettings = {
  enabled: true, priority: [...DEFAULT_PRIORITY], custom: [], builtinPatch: {},
  gameApps: [], playerApps: ["vlc", "mpc-hc", "mpc-hc64", "mpc-be", "mpc-be64", "potplayermini64", "potplayermini", "mpv", "netflix", "wmplayer", "movies & tv", "video.ui"],
  meetingApps: ["teams", "ms-teams", "zoom", "webex", "webexmta", "slack", "skype", "discord"],
  scanLibraries: true, excludedApps: {}, corrections: [], hotkey: "", aftercare: true,
};

// ---------------------------------------------------------------- Trọng tài: hồ sơ và giải thích

/** Phần hồ sơ mà arbitrate() cần: dữ liệu thuần. */
export interface ProfileView {
  primary: ProfileId;
  overlays: BuiltinOverlayId[];
  /** Chính sách đã hợp (hồ sơ chính + lớp phủ, lớp phủ siết thêm chứ không nới). */
  policy: ProfilePolicy;
  /** Người dùng đang "Đặt hồ sơ trong 1 giờ". */
  overridden: boolean;
}

/** Phân loại hoạt động cho chính sách "việc khẩn". Thiếu = suy từ priority/breakThrough như cũ. */
export type ActivityClass = "vip-call" | "vip-message" | "alarm" | "system-critical" | "agent-permission" | "meeting-soon" | "normal";

export type ArbiterRuleKind = "person" | "app" | "source";
export interface ArbiterRule { kind: ArbiterRuleKind; /** Tên người (đã fold), tên ứng dụng (exe), hoặc moduleId/sourceId. */ value: string }
/** Ghi đè theo người, ứng dụng, nguồn: allow = luôn cho qua hồ sơ yên lặng; deny = luôn xuống hộp thư. deny thắng allow. */
export interface ArbiterOverrides { allow: ArbiterRule[]; deny: ArbiterRule[] }

export type HideReason =
  | "profile-hidden" | "profile-inbox-silent" | "profile-inbox" | "profile-chip-only" | "dnd" | "override-deny" | "expired" | "low-priority" | "private-content";
export interface ActivityExplanation {
  key: string;
  moduleId: string;
  shown: boolean;
  /** Hiện dưới dạng chip nhỏ (không tự bung) thay vì đầy đủ. */
  asChip: boolean;
  reason?: HideReason;
  profile: ProfileId;
  /** Hoạt động bị ẩn phải có mặt trong hộp thư (bất biến kiểm bằng property test). */
  toInbox: boolean;
  /** Câu giải thích ngắn kiểu "Bị ẩn vì hồ sơ Xem phim, đã vào hộp thư" (người tích hợp dịch khóa i18n từ reason + profile). */
  text: string;
}

// ---------------------------------------------------------------- Bản tóm tắt sau hồ sơ (aftercare)

export interface AftercareCard {
  id: string;
  profile: ProfileId;
  kind: Aftercare;
  from: number;
  to: number;
  /** Số tin vào hộp thư trong khoảng (tổng và quan trọng). */
  total: number;
  important: number;
  /** Đã xem/bỏ qua chưa. */
  dismissed: boolean;
}

// ---------------------------------------------------------------- IPC "profile:" (chữ hoa được phép)

export const PROFILE_CHANNELS = [
  "state",          // () → ProfileSnapshot
  "list",           // () → Profile[] (dựng sẵn đã vá + riêng)
  "setOverride",    // (profileId, minutes) → boolean   "Đặt hồ sơ trong 1 giờ" (minutes 1..720)
  "clearOverride",  // () → boolean
  "excludeApp",     // (profileId, exe) → boolean       "Không áp hồ sơ này cho ứng dụng này nữa"
  "wrong",          // () → boolean                     nút "Sai rồi" cho hồ sơ hiện tại
  "save",           // (Profile) → { ok: true; id } | { ok: false; error }
  "duplicate",      // (profileId) → { ok: true; id } | { ok: false; error }
  "remove",         // (profileId) → boolean (chỉ hồ sơ riêng)
  "reset",          // (profileId) → boolean (bỏ bản vá của hồ sơ dựng sẵn)
  "setPriority",    // (ProfileId[]) → boolean
  "aftercare",      // () → AftercareCard[]
  "dismissAftercare", // (id) → boolean
  "settings",       // () → ProfileSettings
  "setSettings",    // (Partial<ProfileSettings>) → ProfileSettings
  "foreground",     // () → string  tên tiến trình tiền cảnh (chữ thường, bỏ .exe; rỗng nếu không biết)
  "cycle",          // () → ProfileSnapshot  (phím tắt: đặt hồ sơ kế tiếp trong 1 giờ; vòng lại về tự động)
] as const;
export type ProfileChannel = (typeof PROFILE_CHANNELS)[number];

/** Dữ liệu đẩy kèm sự kiện "profile:changed" và trả về từ "profile:state". */
export interface ProfileSnapshot {
  state: ProfileState;
  /** Chính sách đang áp. */
  policy: ProfilePolicy;
  /** Tên và icon của hồ sơ chính và lớp phủ (để renderer khỏi tra). */
  primary: { id: ProfileId; name: string; icon: string };
  overlays: Array<{ id: ProfileId; name: string; icon: string }>;
  /** Câu "Bật vì: …" đã dựng (vi/en theo ngôn ngữ app). */
  because: string;
  aftercare: AftercareCard[];
  /** Số hoạt động đang bị ẩn do hồ sơ (đã vào hộp thư). */
  hiddenCount: number;
}

/** Dữ liệu từ lịch M3 mà bộ nhận diện dùng (chỉ để người tích hợp ánh xạ). */
export type CalendarSignalSource = Pick<CalendarState, "meetingCertainty" | "inMeeting">;
