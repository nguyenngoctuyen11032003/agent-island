/**
 * Hợp đồng M5 (giải trí: nhạc/media, xem phim, chơi game, học tập, chip tiến độ; Prompt mục 9). CHỈ KIỂU và hằng số.
 * File CHUNG do người tích hợp giữ: agent cần đổi hợp đồng thì ghi vào "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong NOTES của vùng mình.
 * Thời gian là mili-giây UTC; tên ứng dụng là tên tiến trình chữ thường bỏ ".exe".
 */

// ---------------------------------------------------------------- Media (SMTC) — mở rộng MediaState (modules/media.ts), tương thích ngược

/** Điều khiển mà phiên SMTC thật sự hỗ trợ; giao diện ẩn nút không có trong danh sách (không để nút chết). */
export type MediaCap = "play" | "pause" | "toggle" | "next" | "prev" | "seek" | "shuffle" | "repeat" | "like";
export interface MediaSessionBrief {
  /** Khóa ổn định của phiên (băm của SourceAppUserModelId). */
  id: string;
  app: string;
  title: string;
  artist: string;
  playing: boolean;
  caps: MediaCap[];
}
/** Trường thêm vào MediaState (host.dataOf("media")). Thiếu = module cũ, giao diện coi như `caps` đầy đủ nhóm phát/dừng/trước/sau. */
export interface MediaStateExt {
  id?: string;
  caps?: MediaCap[];
  /** Mọi phiên đang có (kể cả phiên chính); rỗng/thiếu = chỉ một. */
  sessions?: MediaSessionBrief[];
  /** Người dùng đã ghim phiên này làm chính (không tự đổi theo phiên đang phát). */
  pinned?: boolean;
  /** Trình phát đang xáo trộn (SMTC IsShuffleActive); thiếu = không rõ. */
  shuffle?: boolean;
  /** Chế độ lặp (SMTC AutoRepeatMode): off | all (List) | one (Track); thiếu = không rõ. */
  repeat?: "off" | "all" | "one";
}

/** Mục tiêu tương phản chữ/nền khi tô island theo màu bìa (WCAG AA). */
export const WCAG_AA_NORMAL = 4.5;
export const WCAG_AA_LARGE = 3;

export interface LyricsSourceInfo { id: string; name: string; url: string; license: string; enabled: boolean }

// ---------------------------------------------------------------- Âm thanh (Core Audio) — module "audio", helper nạp lười

export interface AudioApp {
  /** Khóa ổn định: `${exe}|${instanceId băm}` (mỗi phiên âm thanh một khóa). */
  id: string;
  exe: string;
  name: string;
  pid: number;
  /** 0..1. */
  volume: number;
  muted: boolean;
  /** Mức đỉnh hiện tại 0..1 (chỉ có khi đang đo). */
  peak: number;
  active: boolean;
}
export interface AudioDevice {
  id: string;
  name: string;
  isDefault: boolean;
  /** Pin tai nghe Bluetooth (%) nếu Windows cung cấp; thiếu = không biết. */
  battery?: number;
  bluetooth?: boolean;
}
/** Trạng thái chạy lại helper (cùng hình với RecoveryInfo ở recovery-backoff.ts, chỉ phần giao diện cần). */
export interface AudioRecovering { phase: "idle" | "starting" | "running" | "recovering" | "failed"; attempt: number; maxAttempts: number; retryInMs?: number }
export interface AudioState {
  available: boolean;
  /** Lý do khi `available` sai: "not-windows" | "helper-failed" | "off" | "recovering" (helper chết, chưa từng có dữ liệu, đang chạy lại). */
  reason?: string;
  /** Có mặt khi helper âm thanh vừa chết và đang được chạy lại: dữ liệu bên dưới là bản cuối còn giữ (giao diện làm mờ + hiện "đang khôi phục"). */
  recovering?: AudioRecovering;
  master: { volume: number; muted: boolean; peak: number };
  apps: AudioApp[];
  devices: AudioDevice[];
  /** Đổi thiết bị mặc định dùng API không chính thức (IPolicyConfig): chỉ khi người dùng bật. */
  canSwitchDevice: boolean;
  at: number;
}

export const AUDIO_CHANNELS = [
  "state",        // () → AudioState | null
  "setVolume",    // (appId | "master", volume 0..1) → boolean
  "setMute",      // (appId | "master", muted) → boolean
  "setDevice",    // (deviceId) → { ok: boolean; error?: string }   cần EntSettings.audio.allowDeviceSwitch
  "meter",        // (on: boolean) → boolean   bật/tắt đo mức đỉnh (visualizer); giao diện chỉ bật khi island đang bung và nhìn thấy
] as const;

// ---------------------------------------------------------------- Game: HUD, nhắc nghỉ, thời gian chơi, tay cầm

/** Số liệu HUD; trường nào không đọc được thì BỎ (không bịa). `fps` luôn thiếu ở bản này: không có ETW. */
export interface GameHudData {
  cpu?: number;
  gpu?: number;
  cpuTemp?: number;
  gpuTemp?: number;
  ramPct?: number;
  vramPct?: number;
  fps?: number;
  /** Nguồn từng số, để hiển thị trung thực: "perf-counter" | "nvidia-smi" | "wmi". */
  sources: Record<string, string>;
  at: number;
}
export type BreakKind = "water" | "eyes" | "rest";
export interface BreakDue { kind: BreakKind; dueAt: number }
export interface PlayRecord { exe: string; name: string; from: number; to?: number }
export interface GameState {
  /** Đang ở hồ sơ Game (từ module profile). */
  inGame: boolean;
  current?: PlayRecord;
  /** Thời gian chơi hôm nay theo ms. */
  todayMs: number;
  /** Nhắc nghỉ đang chờ (hoãn tới khi thoát game). */
  breaks: BreakDue[];
  hud?: GameHudData;
  gamepad: { enabled: boolean; connected: boolean };
}
export const GAME_CHANNELS = [
  "state",        // () → GameState
  "hud",          // (on: boolean) → boolean   chỉ bật khi island bung (giao diện gọi)
  "snoozeBreak",  // (kind, minutes) → boolean
  "doneBreak",    // (kind) → boolean
  "history",      // () → PlayRecord[]   30 phiên gần nhất, chỉ tên tiến trình + giờ
  "clearHistory", // () → boolean
] as const;

// ---------------------------------------------------------------- Chip tiến độ (tải xuống, sao chép) — module "chips"

export interface ProgressChip {
  id: string;
  kind: "download" | "copy";
  name: string;
  bytes: number;
  totalBytes?: number;
  /** 0..100 nếu biết tổng. */
  pct?: number;
  state: "active" | "done" | "stalled";
  since: number;
  /** Tốc độ B/s (làm mượt). */
  rate?: number;
}
export const CHIPS_CHANNELS = [
  "state",    // () → ProgressChip[]
  "dismiss",  // (id) → boolean
  "openDir",  // (id) → boolean   mở thư mục chứa tệp
] as const;

// ---------------------------------------------------------------- Học tập — module "study"

export interface StudySubject { id: string; name: string; color: string }
export interface Flashcard { id: string; q: string; a: string; subject?: string; due: number; interval: number; ease: number; reps: number; src?: string }
export interface DeadlineItem { key: string; title: string; at: number; subject?: string; fromCalendar: boolean }
export interface StudyState {
  subjects: StudySubject[];
  /** Môn gắn vào phiên Pomodoro đang chạy. */
  activeSubject?: string;
  todayFocusMsBySubject: Record<string, number>;
  deadlines: DeadlineItem[];
  dueCards: number;
  totalCards: number;
}
export const STUDY_CHANNELS = [
  "state",         // () → StudyState
  "setSubjects",   // (StudySubject[]) → boolean
  "setActive",     // (subjectId | null) → boolean
  "importNotes",   // () → { added: number }       rút thẻ từ ghi chú (dòng "hỏi :: đáp")
  "nextCard",      // () → Flashcard | null
  "grade",         // (cardId, 0|1|2|3) → boolean  0 quên, 1 khó, 2 được, 3 dễ (lặp ngắt quãng)
  "addCard",       // (q, a, subject?) → Flashcard | null
  "removeCard",    // (id) → boolean
  "addDeadline",   // (title, at, subject?) → boolean
  "removeDeadline",// (key) → boolean
] as const;

// ---------------------------------------------------------------- Cài đặt (fragment "ent", người tích hợp thêm)

export interface EntSettings {
  media: {
    /** Tự chọn phiên đang phát làm chính; false = chỉ theo phiên hệ thống chọn. */
    autoPrimary: boolean;
    /** Tô island theo màu bìa. */
    tintFromCover: boolean;
    /** Sóng âm theo mức đỉnh thật (cần module audio); tắt thì sóng giả nhẹ. */
    visualizer: boolean;
    /** Lệch lời bài hát (ms) theo từng bài; khóa = cacheKey của core/lyrics-lrc. */
    lyricsOffsets: Record<string, number>;
  };
  audio: {
    allowDeviceSwitch: boolean;
  };
  game: {
    hud: boolean;
    /** Âm báo ngắn khi có việc khẩn trong game (không bung). */
    urgentSound: boolean;
    breaks: {
      water: { enabled: boolean; everyMin: number };
      eyes: { enabled: boolean; everyMin: number };
      rest: { enabled: boolean; afterMin: number };
    };
    gamepad: boolean;
    /** Nút lớn, không cần chuột (máy cầm tay). */
    handheld: boolean;
    keepHistory: boolean;
  };
  movie: {
    /** Hiện tóm tắt tin đã nhận khi phim tạm dừng quá 2 phút. */
    summaryOnPause: boolean;
  };
  chips: {
    downloads: boolean;
    /** Thư mục theo dõi; rỗng = thư mục Tải xuống của người dùng. */
    downloadsDir: string;
    copies: boolean;
  };
  study: {
    subjects: StudySubject[];
    deadlinesFromCalendar: boolean;
  };
}
export const DEFAULT_ENT_SETTINGS: EntSettings = {
  media: { autoPrimary: true, tintFromCover: true, visualizer: false, lyricsOffsets: {} },
  audio: { allowDeviceSwitch: false },
  game: {
    hud: false, urgentSound: true,
    breaks: { water: { enabled: false, everyMin: 45 }, eyes: { enabled: false, everyMin: 20 }, rest: { enabled: false, afterMin: 120 } },
    gamepad: false, handheld: false, keepHistory: true,
  },
  movie: { summaryOnPause: false },
  chips: { downloads: false, downloadsDir: "", copies: false },
  study: { subjects: [], deadlinesFromCalendar: true },
};

/** Kênh media mới (cạnh media:cmd, media:seek đã có; tiền tố "media:" thuộc feature media-extras). */
export const MEDIA_CHANNELS_M5 = [
  "sessions",       // () → MediaSessionBrief[]
  "select",         // (sessionId | null) → boolean   ghim phiên làm chính; null = tự chọn
  "lyricsOffset",   // (trackKey, ms) → boolean       ms trong -10000..10000
  "lyricsSources",  // () → LyricsSourceInfo[]
] as const;
