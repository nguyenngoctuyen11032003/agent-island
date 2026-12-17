/**
 * Hợp đồng M10 (Prompt mục 14, Gói 10: bảo mật, riêng tư, cập nhật, ký số). File CHUNG: chỉ người tích hợp sửa.
 * Thuần kiểu và hằng số, không import electron/node. Mọi agent M10 đọc file này và NOTES/m10-plan.md trước.
 */

// ───────────────────────── 14.1 Cập nhật an toàn ─────────────────────────
/** Lược đồ chữ ký hiện tại ("agent-island-update/1" ký version|url|sha256|size) và bản mới (v2: ký thêm seq, expiresAt, releasedAt, notes). App phải hiểu CẢ HAI trong giai đoạn chuyển tiếp. */
export const UPDATE_SIG_SCHEMES = ["agent-island-update/1", "agent-island-update/2"] as const;
export type UpdateSigScheme = (typeof UPDATE_SIG_SCHEMES)[number];

/** Trường bổ sung của manifest v2 (đều nằm TRONG chuỗi ký của v2). */
export interface UpdateManifestV2Extra {
  scheme: "agent-island-update/2";
  /** Số thứ tự phát hành tăng dần (số nguyên ≥ 1): chống phát lại bản cũ đã ký nhưng vẫn cao hơn bản đang chạy (cùng version khác seq vô nghĩa). App nhớ seq cao nhất đã thấy. */
  seq: number;
  /** Hạn hiệu lực (ISO-8601, UTC `Z`): hết hạn thì từ chối (chống "freeze attack": giữ manifest cũ để người dùng không thấy bản vá). Tối đa 90 ngày sau releasedAt. */
  expiresAt: string;
  releasedAt: string;
}
export const UPDATE_MAX_VALIDITY_DAYS = 90;

/** Bộ khóa công khai nhúng vào bản build: khóa CHÍNH và (tùy chọn) khóa PHỤ dự trù để xoay khi nghi lộ. Rỗng = chưa cấu hình (chỉ SHA-256 qua HTTPS, báo rõ). Khóa riêng KHÔNG BAO GIỜ ở repo; AI không tự tạo khóa thật. */
export interface UpdateKeySet { primary: string; backup?: string }
/** Số lần crash liên tiếp lúc khởi động sau cập nhật để tự quay về bản trước (14.1: "tự rollback sau 2 lần crash liên tiếp"). */
export const UPDATE_ROLLBACK_AFTER_CRASHES = 2;
/** Cửa sổ "sức khỏe sau cập nhật": phiên chạy phải sống ≥ ngần này mili giây mới coi là khởi động tốt. */
export const UPDATE_HEALTHY_AFTER_MS = 60_000;

// ───────────────────────── 14.4 Dữ liệu nhạy cảm ─────────────────────────
export const REDACT_KINDS = ["api-key", "jwt", "db-url", "private-key", "otp", "card", "bank-account", "password", "token", "email", "phone"] as const;
export type RedactKind = (typeof REDACT_KINDS)[number];
/** Mục tiêu đo (14.7): tỉ lệ phát hiện với dữ liệu giả có định dạng đã biết; dương tính giả phải được GHI NHẬN (NOTES/redact-eval.md, tài liệu do sec-redact tạo khi đo xong), không bị giấu. */
export const REDACT_TARGET_DETECTION = 0.99;
export const REDACT_MASK = "••••";

/** Mã xác thực một lần tách ra từ tin nhắn. */
export interface OtpHit { code: string; /** Tên nơi gửi nếu đoán được ("Ngân hàng A"); không bịa. */ issuer?: string; /** Vị trí mã trong văn bản gốc. */ start: number; end: number }
/** OTP trong hộp thư: hiện "Mã xác thực từ X" + nút sao chép, che mã khi chia sẻ màn hình, KHÔNG lưu mã lâu dài, KHÔNG đưa vào trợ lý AI, tự xóa sau TTL. */
export const OTP_TTL_DEFAULT_MIN = 5;
export const OTP_TTL_MAX_MIN = 30;

// ───────────────────────── 14.5 Riêng tư: kết nối, xuất, xóa ─────────────────────────
/** Mọi kết nối mạng RA NGOÀI của island. Dựng từ cài đặt hiện tại (chỉ liệt kê cái đang BẬT hoặc sẽ gọi nếu bật), không bịa. */
export type NetConnectionId =
  | "update" | "calendar-google" | "calendar-graph" | "calendar-ical" | "inbox-gmail" | "inbox-graph" | "inbox-telegram"
  | "tasks-google" | "tasks-microsoft" | "la-ci" | "la-obs" | "la-ha" | "la-jira" | "la-linear" | "assistant-cli" | "lyrics" | "providers" | "phone-lan" | "other";
export interface NetConnectionView {
  id: NetConnectionId;
  /** Khóa chuỗi hiển thị (vi/en do renderer dựng) hoặc nhãn thô cho `other`. */
  label: string;
  direction: "out" | "in-lan" | "in-loopback";
  /** Tên miền/địa chỉ sẽ liên lạc (chỉ tên máy chủ, không đường dẫn, không tham số, không token). */
  hosts: string[];
  /** Vì sao kết nối (một câu). */
  purpose: string;
  /** Dữ liệu nào đi ra (một câu; "không gửi nội dung của bạn" nếu chỉ kiểm tra phiên bản). */
  sends: string;
  enabled: boolean;
  /** Người dùng tắt được ở đâu (id trang Cài đặt). */
  settingsPage?: string;
}
export type PrivDataKind = "settings" | "inbox" | "calendar" | "notes" | "clipboard" | "tasks" | "focus" | "shelf" | "plugins" | "secrets" | "logs" | "profile" | "other";
export interface PrivDataItem { kind: PrivDataKind; /** Đường dẫn rút gọn (~) để hiển thị. */ path: string; bytes: number; /** true: bí mật/token, KHÔNG BAO GIỜ nằm trong bản xuất. */ secret: boolean }
export interface PrivExportResult { ok: boolean; /** Thư mục đã ghi. */ dir?: string; files?: number; bytes?: number; error?: string }
export interface PrivWipeResult { ok: boolean; removed: number; bytes: number; /** App cần khởi động lại để dùng lại. */ restart: boolean; error?: string }

/** Kênh `priv:*` (window.island.priv.invoke("<tên>")): connections() → NetConnectionView[]; dataInventory() → PrivDataItem[]; exportData({dir?}) → PrivExportResult (không bao giờ có bí mật); wipePreview() → PrivDataItem[]; wipe({confirm: true}) → PrivWipeResult. */
export const PRIV_CHANNELS = ["connections", "dataInventory", "exportData", "wipePreview", "wipe"] as const;
export type PrivChannel = (typeof PRIV_CHANNELS)[number];

// ───────────────────────── Cài đặt (mảnh `priv`) ─────────────────────────
export interface PrivSettings { otpTtlMin: number; /** Che số/mã khi chia sẻ màn hình (OTP, thẻ). */ maskOnShare: boolean }
export const DEFAULT_PRIV_SETTINGS: PrivSettings = { otpTtlMin: OTP_TTL_DEFAULT_MIN, maskOnShare: true };
