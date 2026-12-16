import { defineFragment } from "./types";

/**
 * Cài đặt "controls" — thuộc Agent E (xem OWNERSHIP.md). Đọc ở main: fragmentOf(settings, controls);
 * renderer đọc settings.features.controls và lưu bằng settings:set { features: { controls: { …phần đổi } } }.
 * Dùng các hàm trong ./validate (bool, int, str, oneOf…) để kiểm tra từng trường.
 */
const controls = defineFragment({
  ns: "controls",
  defaults: {},
  validate: (_raw, fallback) => fallback,
});
export default controls;
