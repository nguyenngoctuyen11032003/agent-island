/**
 * Mảnh cài đặt của một tính năng (Phase 0). Lưu ở settings.features[ns] trong ~/.agent-island/config.json,
 * nên các agent không thể trùng khóa với nhau. KHÔNG lưu secret ở đây (dùng safeStorage của Electron).
 */
export interface SettingsFragment<T extends object> {
  ns: string;
  defaults: T;
  /**
   * Nhận dữ liệu CHƯA tin cậy (từ file hoặc renderer), trả về T hợp lệ đầy đủ.
   * Trường sai/thiếu → lấy từ `fallback` (lúc nạp = defaults; lúc đổi = giá trị đang dùng). Không được ném lỗi
   * (nếu ném, hệ thống dùng `fallback`).
   */
  validate(raw: unknown, fallback: T): T;
  /** Mô tả dữ liệu/cuộc gọi mạng của tính năng, để trang "Riêng tư & dữ liệu" tổng hợp (người tích hợp hiển thị). */
  dataNotice?: { vi: string; en: string };
}

export function defineFragment<T extends object>(f: SettingsFragment<T>): SettingsFragment<T> {
  return f;
}
