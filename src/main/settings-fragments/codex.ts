import { defineFragment } from "./types";

/**
 * Cài đặt "codex" — thuộc Agent C (xem OWNERSHIP.md). Đọc ở main: fragmentOf(settings, codex);
 * renderer đọc settings.features.codex và lưu bằng settings:set { features: { codex: { …phần đổi } } }.
 * Dùng các hàm trong ./validate (bool, int, str, oneOf…) để kiểm tra từng trường.
 */
const codex = defineFragment({
  ns: "codex",
  defaults: {},
  validate: (_raw, fallback) => fallback,
});
export default codex;
