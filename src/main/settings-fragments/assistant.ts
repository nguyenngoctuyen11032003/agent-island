import { defineFragment } from "./types";

/**
 * Cài đặt "assistant" — thuộc Agent A (xem OWNERSHIP.md). Đọc ở main: fragmentOf(settings, assistant);
 * renderer đọc settings.features.assistant và lưu bằng settings:set { features: { assistant: { …phần đổi } } }.
 * Dùng các hàm trong ./validate (bool, int, str, oneOf…) để kiểm tra từng trường.
 */
const assistant = defineFragment({
  ns: "assistant",
  defaults: {},
  validate: (_raw, fallback) => fallback,
});
export default assistant;
