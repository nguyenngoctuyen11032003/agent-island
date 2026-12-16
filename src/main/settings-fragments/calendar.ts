import { defineFragment } from "./types";

/**
 * Cài đặt "calendar" — thuộc Agent D (xem OWNERSHIP.md). Đọc ở main: fragmentOf(settings, calendar);
 * renderer đọc settings.features.calendar và lưu bằng settings:set { features: { calendar: { …phần đổi } } }.
 * Dùng các hàm trong ./validate (bool, int, str, oneOf…) để kiểm tra từng trường.
 */
const calendar = defineFragment({
  ns: "calendar",
  defaults: {},
  validate: (_raw, fallback) => fallback,
});
export default calendar;
