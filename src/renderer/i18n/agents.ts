// Namespace i18n "agents" (M6, người tích hợp): trang Cài đặt › Agent (cảnh báo phiên, mặc định quy tắc, điện thoại). Dùng: t("agents.<khóa>").
import { defineNs } from "./define";

export default defineNs({
  vi: {
    page: "Agent", saveFail: "Không lưu được cài đặt.",
    insightTitle: "Tóm tắt và cảnh báo phiên",
    summary: "Tóm tắt khi xong một lượt", summaryD: "Một dòng kết quả thật (thành công, lỗi, cần bạn), số file đổi, thời gian. Chỉ hiện điều hook thực sự cung cấp.",
    contextWarn: "Cảnh báo cửa sổ ngữ cảnh", contextWarnD: "Báo khi ngữ cảnh của phiên đạt mức này (đọc từ status line của Claude Code).",
    usageWarn: "Cảnh báo hạn mức", usageWarnD: "Báo khi hạn mức 5 giờ/tuần sắp hết hoặc đang tiêu nhanh bất thường.",
    anomaly: "Phát hiện bất thường", anomalyD: "Agent lặp một lệnh lỗi nhiều lần hoặc chạy lâu không có tiến triển.",
    repeatFail: "Số lần lệnh lỗi liên tiếp", longRun: "Chạy lâu không tiến triển (phút)",
    rulesTitle: "Mặc định khi bấm “Luôn cho phép”",
    defScope: "Phạm vi mặc định", defScopeD: "Hẹp nhất là đúng lệnh này trong dự án này. Lệnh nguy hiểm không bao giờ được tạo quy tắc.",
    scope_command: "Đúng lệnh này trong dự án", scope_tool_project: "Mọi lệnh của công cụ trong dự án", scope_tool_dir: "Mọi lệnh của công cụ trong một thư mục",
    defExpiry: "Hạn mặc định",
    exp_session: "Hết phiên", exp_1h: "1 giờ", exp_1d: "1 ngày", exp_forever: "Vĩnh viễn (nhắc xem lại sau 30 ngày)",
    phoneDangerD: "Tắt mặc định. Liên kết điện thoại hiện là HTTP trên mạng nội bộ nên chỉ nên bật khi bạn tin mạng đó. Lệnh nguy hiểm luôn cần hai bước xác nhận.",
    sessionsTitle: "Danh sách phiên",
    hideOlder: "Ẩn phiên đã kết thúc sau", hideOlderD: "0 = không ẩn.", hours: "giờ",
  },
  en: {
    page: "Agents", saveFail: "Could not save the setting.",
    insightTitle: "Session summaries and warnings",
    summary: "Summary when a turn finishes", summaryD: "One real result line (success, error, needs you), files changed, duration. Only what the hook actually provides.",
    contextWarn: "Context window warning", contextWarnD: "Warn when the session context reaches this level (read from Claude Code's status line).",
    usageWarn: "Usage limit warning", usageWarnD: "Warn when the 5-hour/weekly limit is nearly used up or burning unusually fast.",
    anomaly: "Anomaly detection", anomalyD: "An agent repeating a failing command or running long without progress.",
    repeatFail: "Consecutive failing commands", longRun: "Long run without progress (minutes)",
    rulesTitle: "Defaults for “Always allow”",
    defScope: "Default scope", defScopeD: "Narrowest is exactly this command in this project. Dangerous commands never get a rule.",
    scope_command: "Exactly this command in the project", scope_tool_project: "Any command of the tool in the project", scope_tool_dir: "Any command of the tool in a folder",
    defExpiry: "Default expiry",
    exp_session: "Until the session ends", exp_1h: "1 hour", exp_1d: "1 day", exp_forever: "Forever (review reminder after 30 days)",
    phoneDangerD: "Off by default. The phone link is plain HTTP on your local network, so only enable it if you trust that network. Dangerous commands always need two confirmation steps.",
    sessionsTitle: "Session list",
    hideOlder: "Hide ended sessions after", hideOlderD: "0 = never hide.", hours: "h",
  },
});
