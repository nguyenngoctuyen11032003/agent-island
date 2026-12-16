import { defineFragment } from "./types";

/**
 * Cài đặt "peeks" — thuộc Agent F (xem OWNERSHIP.md). Đọc ở main: fragmentOf(settings, peeks);
 * renderer đọc settings.features.peeks và lưu bằng settings:set { features: { peeks: { …phần đổi } } }.
 * Dùng các hàm trong ./validate (bool, int, str, oneOf…) để kiểm tra từng trường.
 */
const peeks = defineFragment({
  ns: "peeks",
  defaults: {},
  validate: (_raw, fallback) => fallback,
});
export default peeks;
