import { defineFragment } from "./types";

/**
 * Cài đặt "notifications" — thuộc Agent F (xem OWNERSHIP.md). Đọc ở main: fragmentOf(settings, notifications);
 * renderer đọc settings.features.notifications và lưu bằng settings:set { features: { notifications: { …phần đổi } } }.
 * Dùng các hàm trong ./validate (bool, int, str, oneOf…) để kiểm tra từng trường.
 */
const notifications = defineFragment({
  ns: "notifications",
  defaults: {},
  validate: (_raw, fallback) => fallback,
});
export default notifications;
