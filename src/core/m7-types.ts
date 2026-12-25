/**
 * Hợp đồng M7 (giao diện, chuyển động, tương tác laptop, ghép đôi điện thoại; Prompt mục 11, 14.3, 16.2–16.3). CHỈ KIỂU và hằng số.
 * File CHUNG do người tích hợp giữ: agent cần đổi hợp đồng thì ghi vào "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong NOTES của vùng mình.
 * Thời gian là mili-giây UTC. Mọi chuỗi hiển thị cho người dùng đi qua i18n (ở đây chỉ có KHÓA/ID).
 */

// ---------------------------------------------------------------- Giao diện (fragment `ui`)

/** Chế độ hiển thị của island (11.2): Ẩn · Gọn (pill) · Mở vừa · Mở rộng · Hai bong bóng. */
export type IslandView = "hidden" | "pill" | "medium" | "expanded" | "bubbles";
export const ISLAND_VIEWS: readonly IslandView[] = ["hidden", "pill", "medium", "expanded", "bubbles"];

export type IslandAlign = "center" | "left" | "right";
export type Scheme = "system" | "dark" | "light";

export interface UiSettings {
  /** Cỡ chữ của giao diện (%, 100–200). */
  textScale: number;
  /** Màu trang Cài đặt/Launcher: theo hệ thống/tối/sáng. Island luôn đặc tối. */
  scheme: Scheme;
  /** Bật hai bong bóng khi có hai hoạt động đủ chỗ. */
  bubbles: boolean;
  /** Sợi nhớt vươn theo con trỏ khi đảo thu nhỏ hoặc ở dạng bóng. */
  venom: boolean;
  /** Âm thanh tinh tế (mặc định TẮT; chỉ phát cho việc khẩn khi bật). */
  urgentSound: boolean;
  /** Rung nhẹ (màn cảm ứng/thiết bị hỗ trợ), mặc định TẮT. */
  haptics: boolean;
  /** Vùng nóng ở mép trên để mở island. */
  hotzone: { widthPx: number; heightPx: number; delayMs: number };
  /** Cử chỉ touchpad/chuột: chỉ hoạt động khi con trỏ đang ở trên island. */
  gestures: { touchpad: boolean; wheelVolume: boolean; touch: boolean };
  /** Phím tắt chuyển focus bàn phím vào island (tạm focusable:true rồi trả lại). Trống = tắt. */
  focusHotkey: string;
  /** Vị trí island. */
  placement: { align: IslandAlign; offsetY: number; offsetX: number; avoidNotch: boolean; pushWindows: boolean };
}
export const DEFAULT_UI_SETTINGS: UiSettings = {
  textScale: 100,
  scheme: "system",
  // Mặc định TẮT cho tới khi khung FLIP/bong bóng (renderer/island/**) được nối vào App.tsx (xem NOTES/report-M7.md).
  bubbles: false,
  venom: false,
  urgentSound: false,
  haptics: false,
  hotzone: { widthPx: 320, heightPx: 6, delayMs: 120 },
  gestures: { touchpad: true, wheelVolume: true, touch: true },
  focusHotkey: "",
  placement: { align: "center", offsetY: 0, offsetX: 0, avoidNotch: false, pushWindows: false },
};

/** `input:*` — cử chỉ, chế độ focus bàn phím. */
export const INPUT_CHANNELS = ["focusIsland", "releaseFocus", "status"] as const;
/** `place:*` — màn hình, vị trí, DPI. */
export const PLACE_CHANNELS = ["displays", "preview", "apply"] as const;
export interface DisplayInfo { id: number; label: string; primary: boolean; scaleFactor: number; bounds: { x: number; y: number; width: number; height: number }; internal: boolean }

// ---------------------------------------------------------------- Ghép đôi điện thoại (14.3; fragment `pairing`)

export interface PhoneDevice {
  id: string;
  /** Người dùng đặt tên được; mặc định "Điện thoại N". */
  name: string;
  pairedAt: number;
  lastSeenAt: number;
  /** Chỉ DẤU VÂN TAY của khoá thiết bị (không bao giờ khoá). */
  keyFingerprint: string;
  revoked?: boolean;
}
export type PairingLogKind = "pair-start" | "pair-ok" | "pair-fail" | "connect" | "decide" | "revoke" | "lockout" | "reject";
export interface PairingLogEntry { at: number; kind: PairingLogKind; deviceId?: string; deviceName?: string; remote?: string; detail?: string }
export interface PairingSettings {
  /** Cho phép tính năng. Mặc định TẮT; nếu không dựng được TLS thì giữ TẮT (14.3 cuối). */
  enabled: boolean;
  /** Tên/địa chỉ giao diện mạng người dùng chọn để nghe; "" = chưa chọn (không nghe). KHÔNG BAO GIỜ 0.0.0.0. */
  iface: string;
  /** Lệnh nguy hiểm trên điện thoại (cần xác nhận hai bước). Mặc định TẮT. */
  allowDanger: boolean;
  /** Giữ nhật ký kết nối/quyết định (ngày). */
  logKeepDays: number;
}
export const DEFAULT_PAIRING_SETTINGS: PairingSettings = { enabled: false, iface: "", allowDanger: false, logKeepDays: 30 };
export const PAIRING_CODE_TTL_MS = 2 * 60_000;
export const PAIR_MAX_FAILS = 5;
export const PAIR_LOCKOUT_MS = 5 * 60_000;
/** `pair:*` — ghép đôi, thiết bị, mạng, nhật ký. */
export const PAIR_CHANNELS = ["status", "start", "cancel", "devices", "rename", "revoke", "revokeAll", "interfaces", "setIface", "network", "log", "logClear"] as const;
export interface PairStatus {
  enabled: boolean;
  listening: boolean;
  url?: string;
  /** Mã ghép đang hiển thị (6 chữ số, dùng một lần) và hạn của nó. */
  code?: string;
  codeExpiresAt?: number;
  /** Dấu vân tay chứng chỉ TLS (SHA-256, nhóm hex) để người dùng so khớp trên điện thoại. */
  certFingerprint?: string;
  /** Mạng hiện tại là "Công cộng" của Windows? (cảnh báo) */
  publicNetwork?: boolean;
  tlsOk: boolean;
  lockedUntil?: number;
  /** false khi lần ghi danh sách thiết bị ra đĩa gần nhất lỗi (thu hồi mới chỉ có trong bộ nhớ). Vắng = bình thường. */
  devicesPersisted?: boolean;
}
export interface NetIface { name: string; address: string; family: "IPv4" | "IPv6"; internal: boolean; likelyVirtual: boolean }

// ---------------------------------------------------------------- Onboarding và Cài đặt (16.2, 16.3; kênh `cfg:`/`onb:`)

export type PresetId = "coder" | "office" | "student" | "creative" | "gamer" | "entertainment";
export const PRESET_IDS: readonly PresetId[] = ["coder", "office", "student", "creative", "gamer", "entertainment"];
export interface PresetDef {
  id: PresetId;
  /** Module bật (còn lại giữ nguyên/tắt theo mặc định). */
  modules: string[];
  /** Tab hiện trên dock theo thứ tự. */
  tabs: string[];
  /** Hồ sơ ngữ cảnh gợi ý bật (id từ profile-types). */
  profiles: string[];
}
/** `cfg:*` — xuất/nhập cấu hình (không bí mật, không token), đặt lại theo mục. */
export const CFG_CHANNELS = ["export", "import", "resetSection", "resetAll", "sections"] as const;
/** `onb:*` — các bước onboarding có "Thử ngay". */
export const ONB_CHANNELS = ["presets", "applyPreset", "tryNotification", "tryMeeting", "tryMusic", "checkNotifAccess", "env", "tryClaudeHook"] as const;
export interface SettingsSection { id: string; label: string; keywords: string[]; advanced?: boolean }
export const SETTINGS_GROUPS = ["general", "appearance", "notifications", "calendar", "profiles", "media", "agent", "hotkeys", "privacy", "advanced", "about"] as const;
export type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

// ---------------------------------------------------------------- Giao diện giữa lõi ghép đôi và tầng truyền tải

export type RedeemFail = "expired" | "bad-code" | "locked" | "no-pairing";
export type RedeemResult =
  | { ok: true; device: PhoneDevice; /** Bí mật thiết bị: trả cho điện thoại ĐÚNG MỘT LẦN, phía máy chỉ lưu băm. */ secret: string }
  | { ok: false; reason: RedeemFail; lockedUntil?: number };
export interface NonceGrant { nonce: string; expiresAt: number }
/**
 * Lõi ghép đôi (src/core/pairing.ts, thuần, nhận cổng lưu trữ + đồng hồ + ngẫu nhiên). Tầng truyền tải (TLS/HTTP) chỉ gọi giao diện này.
 * Mọi so sánh bí mật là hằng-thời-gian; bí mật thiết bị chỉ lưu băm; mã ghép dùng một lần và hết hạn sau PAIRING_CODE_TTL_MS.
 */
export interface PairingCoreApi {
  startPairing(now: number): { code: string; expiresAt: number };
  cancelPairing(): void;
  pairingState(now: number): { code?: string; expiresAt?: number; lockedUntil?: number };
  /** `remote` = địa chỉ máy gọi (để giới hạn tốc độ/khóa tạm theo nguồn). */
  redeem(code: string, remote: string, deviceName: string | undefined, now: number): RedeemResult;
  /** Xác thực thiết bị đã ghép. Null nếu sai/đã thu hồi (và đếm sai theo nguồn). */
  authenticate(deviceId: string, secret: string, remote: string, now: number): PhoneDevice | null;
  /** Nonce gắn với một yêu cầu duyệt cụ thể và một thiết bị; dùng một lần, hạn ngắn (chống phát lại). */
  issueNonce(deviceId: string, permId: number, now: number): NonceGrant;
  consumeNonce(deviceId: string, permId: number, nonce: string, now: number): boolean;
  listDevices(): PhoneDevice[];
  rename(id: string, name: string): boolean;
  /** Thu hồi có hiệu lực NGAY: xóa bí mật, hủy mọi nonce của thiết bị. Trả danh sách id đã thu hồi để tầng truyền tải đóng phiên. */
  revoke(id: string): boolean;
  revokeAll(): string[];
  /** false khi lần ghi đĩa gần nhất lỗi (ví dụ thu hồi mới chỉ có trong bộ nhớ, máy tắt sớm thì thiết bị có thể sống lại). */
  persisted(): boolean;
  isLocked(remote: string, now: number): { locked: boolean; until?: number };
  log(e: PairingLogEntry): void;
  readLog(limit: number): PairingLogEntry[];
  clearLog(): number;
  prune(now: number): void;
}
