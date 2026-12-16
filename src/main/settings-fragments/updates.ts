import { defineFragment } from "./types";

/**
 * Cài đặt "updates" — thuộc Agent G (xem OWNERSHIP.md). Đọc ở main: fragmentOf(settings, updates);
 * renderer đọc settings.features.updates và lưu bằng settings:set { features: { updates: { …phần đổi } } }.
 * Dùng các hàm trong ./validate (bool, int, str, oneOf…) để kiểm tra từng trường.
 */
const updates = defineFragment({
  ns: "updates",
  defaults: {},
  validate: (_raw, fallback) => fallback,
});
export default updates;
