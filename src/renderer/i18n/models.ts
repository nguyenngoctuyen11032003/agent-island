// Namespace i18n "models" — thuộc Agent B (xem OWNERSHIP.md). Dùng: t("models.<khóa>"). "{x}" được thay bằng fmt().
import { defineNs } from "./define";

export default defineNs({
  vi: {
    picker: "Chọn model (Ctrl+/)", auto: "Tự động", autoDesc: "Chọn model theo từng câu hỏi", search: "Tìm model…", list: "Danh sách model",
    pinned: "Đã ghim", claude: "Claude", codex: "Codex",
    tier_fast: "Nhanh", tier_balanced: "Cân bằng", tier_deep: "Sâu",
    effort: "Mức suy nghĩ", effort_low: "Thấp", effort_medium: "Vừa", effort_high: "Cao",
    pin: "Ghim", unpin: "Bỏ ghim", custom: "Tự thêm", addCustom: "Thêm model…", customPh: "id model, ví dụ claude-sonnet-4-5", add: "Thêm", invalidId: "id không hợp lệ (chữ, số, . _ - : / tối đa 100 ký tự)",
    unavailableTitle: "Chưa tải được danh sách model", unavailableFix: "Kiểm tra Claude Code hoặc Codex đã cài và đăng nhập (Cài đặt › Trợ lý & Agent), rồi bấm Kiểm tra lại.", noResults: "Không có model nào khớp", unavailable: "Danh sách model chưa khả dụng: trợ lý dùng model trong Cài đặt.",
    st_ready: "Sẵn sàng", st_login: "Chưa đăng nhập", st_missing: "Chưa cài", st_unknown: "Chưa rõ trạng thái",
    hint_missing: "Chưa cài {p} trên máy này. Cài xong bấm Kiểm tra lại.", hint_login: "{p} chưa đăng nhập: chạy “{cmd}” trong terminal.",
    recheck: "Kiểm tra lại", checking: "Đang kiểm tra…", keys: "↑↓ chọn · Enter dùng · Esc đóng",
  },
  en: {
    picker: "Choose model (Ctrl+/)", auto: "Auto", autoDesc: "Picks a model for each question", search: "Search models…", list: "Models",
    pinned: "Pinned", claude: "Claude", codex: "Codex",
    tier_fast: "Fast", tier_balanced: "Balanced", tier_deep: "Deep",
    effort: "Thinking effort", effort_low: "Low", effort_medium: "Medium", effort_high: "High",
    pin: "Pin", unpin: "Unpin", custom: "Custom", addCustom: "Add model…", customPh: "model id, e.g. claude-sonnet-4-5", add: "Add", invalidId: "Invalid id (letters, digits, . _ - : / up to 100 chars)",
    unavailableTitle: "Could not load the model list", unavailableFix: "Check that Claude Code or Codex is installed and signed in (Settings › Assistant & agents), then press Check again.", noResults: "No matching models", unavailable: "Model list not available yet: the assistant uses the model from Settings.",
    st_ready: "Ready", st_login: "Not signed in", st_missing: "Not installed", st_unknown: "Status unknown",
    hint_missing: "{p} is not installed on this PC. Install it, then press Check again.", hint_login: "{p} is not signed in: run “{cmd}” in a terminal.",
    recheck: "Check again", checking: "Checking…", keys: "↑↓ select · Enter use · Esc close",
  },
});
