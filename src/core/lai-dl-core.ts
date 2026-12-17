/**
 * Lõi thuần của connector `downloads` (Prompt 13.4): nhận diện tệp đang tải theo tên, định dạng kích thước, văn bản hiển thị.
 * Không fs, không đồng hồ. Tên tệp là riêng tư: mọi activity sinh ra đều `privacy: "private"` (xem lai-dl-tracker.ts).
 */
import { cleanText } from "./lai-ci-text";

/** Đuôi tệp trình duyệt/trình tải dùng khi đang tải dở (Chrome/Edge, Firefox, Safari-kiểu, Opera, tạm). So sánh không phân biệt hoa thường. */
export const DL_PARTIAL_EXTS = [".crdownload", ".part", ".download", ".opdownload", ".tmp"] as const;
/** Số activity tối đa connector giữ cùng lúc (tiến độ + "đã xong" + dòng gộp). Bằng LA_LIMITS.maxPerPlugin để không chạm hạn mức. */
export const DL_MAX_ACTIVITIES = 5;
/** Cập nhật kích thước tối đa mỗi tệp (ms). */
export const DL_UPDATE_MS = 2000;
/** Sau khi tệp tải biến mất, chờ tên cuối (đổi tên) trong khoảng này trước khi coi là bị xóa (ms). */
export const DL_GRACE_MS = 2500;
/** Chống dồn sự kiện ghi (`change`) trên cùng một tệp: bỏ qua nếu vừa kiểm tra chưa quá chừng này (ms). Sự kiện `rename` luôn được xử lý. */
export const DL_STAT_MIN_MS = 250;
export const DL_PROGRESS_EXPIRES_SEC = 3600;
export const DL_DONE_EXPIRES_SEC = 120;
export const DL_MAX_TRACKED = 64;

export type DlClass = { kind: "ignore" } | { kind: "partial"; /** Tên sau khi bỏ đuôi tải dở (có thể là tên cuối). */ base: string } | { kind: "final" };

/** Phân loại tên tệp (chỉ tên, không đường dẫn). Ẩn/hệ thống/rác văn phòng → ignore. */
export function classifyDownloadName(name: unknown): DlClass {
  if (typeof name !== "string" || name.length === 0 || name.length > 255) return { kind: "ignore" };
  // Đường dẫn con, ký tự cấm trên Windows (gồm `:` của luồng dữ liệu thay thế), điều khiển → bỏ.
  if (/[\\/:*?"<>|\u0000-\u001F]/.test(name)) return { kind: "ignore" };
  const lower = name.toLowerCase();
  if (name.startsWith(".") || name.startsWith("~") || lower === "desktop.ini" || lower === "thumbs.db") return { kind: "ignore" };
  for (const ext of DL_PARTIAL_EXTS) {
    if (lower.endsWith(ext) && name.length > ext.length) return { kind: "partial", base: name.slice(0, name.length - ext.length) };
  }
  return { kind: "final" };
}

/** Kích thước kiểu Việt: "12,3 MB" (cơ số 1024, một chữ số thập phân từ KB trở lên). */
export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  if (i === 0) return `${Math.floor(v)} B`;
  let r = Math.round(v * 10) / 10;
  if (r >= 1024 && i < units.length - 1) { r = Math.round((v / 1024) * 10) / 10; i++; }
  return `${r.toFixed(1).replace(".", ",")} ${units[i]}`;
}

/** Tên chưa biết (Chrome đặt "Unconfirmed 123456" cho tới khi biết tên thật) → null. */
export function displayName(base: string): string | null {
  if (/^Unconfirmed \d+$/i.test(base)) return null;
  return cleanText(base, 100) || null;
}

export const dlTitleUnknown = "Tệp đang tải";
export const dlDoneTitle = "Đã tải xong";
export const dlMoreTitle = (n: number): string => `và ${n} tệp nữa`;

/**
 * Chọn những gì hiển thị trong `max` ô: tệp đang tải ưu tiên (cũ trước). Nếu đang tải nhiều hơn `max` thì dành ô cuối cho dòng
 * "và N tệp nữa" (tổng vẫn ≤ max) và không hiện tệp đã xong. Còn ô trống thì hiện tệp đã xong, mới nhất trước.
 */
export function planDisplay<T>(active: readonly T[], done: readonly T[], max: number): { show: T[]; more: number } {
  const cap = Math.max(1, Math.floor(max));
  if (active.length > cap) return { show: active.slice(0, cap - 1), more: active.length - (cap - 1) };
  return { show: [...active, ...done.slice(0, cap - active.length)], more: 0 };
}
