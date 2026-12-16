import { defineFragment } from "./types";

/**
 * Cài đặt "media" — thuộc Agent F (xem OWNERSHIP.md). Đọc ở main: fragmentOf(settings, media);
 * renderer đọc settings.features.media và lưu bằng settings:set { features: { media: { …phần đổi } } }.
 * Dùng các hàm trong ./validate (bool, int, str, oneOf…) để kiểm tra từng trường.
 */
const media = defineFragment({
  ns: "media",
  defaults: {},
  validate: (_raw, fallback) => fallback,
});
export default media;
