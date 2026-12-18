/**
 * Mã lỗi cập nhật và thông điệp hiển thị (vi/en) cho từng mã. Renderer/Cài đặt ánh xạ `status.code` → chuỗi ở đây
 * (hoặc chép vào i18n/updates.ts): xem NOTES/sec-update.md. Văn bản thuần, không HTML.
 */

export const UPDATE_ERROR_CODES = [
  "bad-feed", "network", "bad-manifest", "bad-signature", "bad-key", "not-available", "busy", "size-mismatch", "hash-mismatch", "io", "not-ready", "launch-failed",
  // M10
  "replay", "expired", "bad-validity", "clock-skew", "scheme-downgrade", "unsupported-scheme", "cancelled", "rollback-unavailable",
  // H-portable
  "portable", "open-failed",
] as const;
export type UpdateErrorCode = (typeof UPDATE_ERROR_CODES)[number];

export type UpdateWarning = "legacy-scheme";

export const UPDATE_ERROR_TEXT: Record<UpdateErrorCode, { vi: string; en: string }> = {
  "bad-feed": { vi: "Địa chỉ kiểm tra cập nhật không hợp lệ hoặc không thuộc nguồn cho phép.", en: "The update address is invalid or not an allowed source." },
  network: { vi: "Không kết nối được máy chủ cập nhật.", en: "Could not reach the update server." },
  "bad-manifest": { vi: "Thông tin bản cập nhật không hợp lệ: đã bỏ qua.", en: "The update information is invalid: ignored." },
  "bad-signature": { vi: "Chữ ký bản cập nhật không hợp lệ: đã từ chối. Hãy tải bản cài từ trang Release chính chủ.", en: "The update signature is invalid: refused. Download the installer from the official Release page." },
  "bad-key": { vi: "Khóa kiểm chữ ký trong app bị cấu hình sai: đã từ chối mọi bản cập nhật.", en: "The signature key built into the app is misconfigured: all updates refused." },
  "not-available": { vi: "Chưa có bản cập nhật để tải.", en: "No update available to download." },
  busy: { vi: "Đang bận, thử lại sau.", en: "Busy, try again shortly." },
  "size-mismatch": { vi: "Kích thước tệp tải về khác thông tin đã ký: đã xóa tệp.", en: "Downloaded file size differs from the signed info: file deleted." },
  "hash-mismatch": { vi: "SHA-256 của tệp không khớp: đã xóa tệp, không cài.", en: "File SHA-256 does not match: file deleted, not installed." },
  io: { vi: "Lỗi ghi/đọc tệp khi cập nhật.", en: "File read/write error during update." },
  "not-ready": { vi: "Chưa có bản đã tải và kiểm tra để cài.", en: "No downloaded and verified update to install." },
  "launch-failed": { vi: "Không mở được trình cài.", en: "Could not launch the installer." },
  replay: { vi: "Thông tin cập nhật này cũ hơn thông tin app đã thấy (nghi bị phát lại): đã từ chối.", en: "This update info is older than what the app has already seen (possible replay): refused." },
  expired: { vi: "Thông tin cập nhật đã hết hạn: có thể máy chủ giữ lại bản cũ hoặc chưa được làm mới. Không cập nhật.", en: "The update info has expired: the server may be serving stale data or it has not been refreshed. Not updating." },
  "bad-validity": { vi: "Hạn dùng của thông tin cập nhật không hợp lệ (quá xa hoặc trước ngày phát hành): đã từ chối.", en: "The update info validity period is invalid (too far ahead or before release date): refused." },
  "clock-skew": { vi: "Đồng hồ máy lệch nhiều so với thực tế nên không thể kiểm hạn của bản cập nhật. Hãy chỉnh lại ngày giờ rồi kiểm tra lại.", en: "Your computer's clock is far off, so the update's validity cannot be checked. Fix the date and time, then check again." },
  "scheme-downgrade": { vi: "Thông tin cập nhật dùng định dạng cũ hơn định dạng app đã thấy (nghi bị hạ cấp): đã từ chối.", en: "The update info uses an older format than the app has already seen (possible downgrade): refused." },
  "unsupported-scheme": { vi: "Bản cập nhật dùng định dạng ký mới hơn app này hiểu. Hãy tải bản cài mới từ trang Release.", en: "The update uses a newer signing format than this app understands. Install a fresh build from the Release page." },
  cancelled: { vi: "Đã hủy cài đặt.", en: "Installation cancelled." },
  "rollback-unavailable": { vi: "Không có bản trước để quay về. Hãy tải bản cài từ trang Release.", en: "No previous version to roll back to. Download an installer from the Release page." },
  portable: { vi: "Bản portable không tự cài bộ cài. Hãy tải zip portable mới từ trang Release rồi giải nén đè.", en: "The portable build does not run the installer. Download the new portable zip from the Release page and unzip over this folder." },
  "open-failed": { vi: "Không mở được trình duyệt. Hãy mở trang Release của dự án bằng tay.", en: "Could not open the browser. Open the project's Release page manually." },
};

export const UPDATE_WARNING_TEXT: Record<UpdateWarning, { vi: string; en: string }> = {
  "legacy-scheme": { vi: "Cảnh báo: bản cập nhật dùng lược đồ ký cũ (v1), chưa có số thứ tự và hạn dùng nên không chống được phát lại.", en: "Warning: this update uses the legacy signing scheme (v1): no sequence number or expiry, so replay cannot be detected." },
};

export function updateErrorText(code: string, lang: "vi" | "en"): string {
  const t = (UPDATE_ERROR_TEXT as Record<string, { vi: string; en: string }>)[code];
  return t ? t[lang] : lang === "vi" ? "Không cập nhật được." : "Update failed.";
}

/** Hộp thoại gốc (main) của luồng cài/quay về. */
export const UPDATE_DIALOG_TEXT = {
  installTitle: { vi: "Cài bản cập nhật", en: "Install update" },
  installBody: (from: string, to: string, hasPrev: boolean) => ({
    vi: `Cài Agent Island ${to} (đang dùng ${from})? App sẽ đóng và mở trình cài.${hasPrev ? " Nếu bản mới lỗi lúc khởi động, app sẽ đề xuất quay về bản trước." : " Lưu ý: chưa có bản trước được lưu để quay về tự động."}`,
    en: `Install Agent Island ${to} (you have ${from})? The app will close and open the installer.${hasPrev ? " If the new version fails at startup, the app will offer to go back." : " Note: no previous version is stored for automatic rollback."}`,
  }),
  installYes: { vi: "Cài đặt", en: "Install" },
  installNo: { vi: "Để sau", en: "Later" },
  rollbackTitle: { vi: "Agent Island gặp lỗi sau khi cập nhật", en: "Agent Island is failing after an update" },
  rollbackBody: (crashes: number, to: string, from: string, source: "kept-file" | "redownload" | "manual") => ({
    vi: `Bản ${to} đã thoát bất thường ${crashes} lần liên tiếp lúc khởi động. Quay về bản ${from}? ${source === "kept-file" ? "Trình cài bản trước đã được lưu và kiểm SHA-256." : source === "redownload" ? "App sẽ tải lại trình cài bản trước từ nguồn chính chủ và kiểm SHA-256." : "Chưa lưu được trình cài bản trước: bạn cần tải thủ công từ trang Release."}`,
    en: `Version ${to} exited abnormally ${crashes} times in a row at startup. Go back to ${from}? ${source === "kept-file" ? "The previous installer was kept and its SHA-256 will be checked." : source === "redownload" ? "The app will re-download the previous installer from the official source and check its SHA-256." : "The previous installer was not stored: download it manually from the Release page."}`,
  }),
  rollbackYes: { vi: "Quay về bản trước", en: "Go back" },
  rollbackManual: { vi: "Mở trang Release", en: "Open Release page" },
  rollbackNo: { vi: "Giữ bản này", en: "Keep this version" },
} as const;
