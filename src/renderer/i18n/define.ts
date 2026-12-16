/**
 * Khai báo một namespace chuỗi giao diện. `en` bắt buộc có ĐÚNG các khóa của `vi` (TypeScript báo lỗi nếu thiếu/thừa).
 * Khóa dùng trong code: "<ns>.<khóa>", ví dụ t("calendar.today"). Khóa không được chứa dấu chấm.
 */
export function defineNs<const V extends Record<string, string>>(d: { vi: V; en: { [K in keyof V]: string } }) {
  return d;
}
