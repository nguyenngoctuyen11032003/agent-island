import { createContext, useContext } from "react";
import { syncHtmlLang } from "./html-lang";
import { overlayLookup } from "./i18n/locales";
import assistant from "./i18n/assistant";
import calendar from "./i18n/calendar";
import codex from "./i18n/codex";
import controls from "./i18n/controls";
import cu from "./i18n/cu";
import media from "./i18n/media";
import models from "./i18n/models";
import notifications from "./i18n/notifications";
import peeks from "./i18n/peeks";
import platform from "./i18n/platform";
import inbox from "./i18n/inbox";
import ent from "./i18n/ent";
import agents from "./i18n/agents";
import profiles from "./i18n/profiles";
import { dict as smart } from "./smart/i18n";
import { dict as trouble } from "./trouble/i18n";
import { dict as quick } from "./quick/i18n";
import { dict as tools } from "./settings-tabs/tools-i18n";
import { dict as live } from "./live/i18n";
import updates from "./i18n/updates";
import { dict as health } from "./health/i18n";

export type Lang = "vi" | "en";

/** Chuỗi gốc (có từ trước Phase 0). Tính năng mới KHÔNG thêm vào đây mà dùng namespace riêng ở ./i18n/<ns>.ts. */
export const CORE = {
  vi: {
    agents: "Agent", media: "Nhạc", system: "Hệ thống", tools: "Tiện ích", assistant: "Trợ lý",
    idle: "Rảnh", running: "Đang chạy", waiting: "Chờ bạn", done: "Đã xong", stale: "Im lặng", ended: "Đã kết thúc",
    focus: "Focus", hide: "Ẩn", back: "Quay lại", settings: "Cài đặt", pin: "Ghim", unpin: "Bỏ ghim (Esc)", dnd: "Không làm phiền",
    noAgents: "Không có agent nào đang hoạt động.", noAgentsHint: "Chạy Claude Code (CLI hoặc VS Code) — phiên sẽ hiện ở đây. Chưa thấy? Kiểm tra hook ở Cài đặt.",
    history: "Lịch sử 24 giờ", clearHistory: "Xóa lịch sử",
    allow: "Cho phép", deny: "Từ chối", toTerminal: "Để terminal", holdAllow: "Giữ để cho phép", dangerous: "Lệnh nguy hiểm",
    resetsIn: "reset sau", fullIn: "đầy sau", usageStale: "Số liệu cũ: Claude Code chưa báo gần đây", contextFull: "Mức đầy của cửa sổ context",
    shelf: "Kệ tạm", dropHere: "Thả tệp vào đây để giữ tạm", shelfAdded: "Đã thêm vào kệ", sendToPhone: "Gửi sang điện thoại", shareWindows: "Chia sẻ…", shareOpening: "Đang mở bảng Share của Windows…", shareWindowsTip: "Mở bảng Share của Windows (Nearby Share, Mail, Teams…) cho mọi tệp trên kệ", reveal: "Hiện", remove: "Bỏ", clearShelf: "Xóa kệ", fileMissing: "Tệp không còn", folder: "Thư mục", scanToDownload: "Quét để tải về", shareNote: "Cùng Wi-Fi, chỉ qua mạng nội bộ", minShort: "phút nữa", close: "Đóng",
    launchPlaceholder: "Giao việc cho agent (mở terminal mới)…", launchLabel: "Giao việc cho agent", start: "Chạy",
    always: "Luôn cho phép", alwaysHint: "Dùng quy tắc “đừng hỏi lại” mà Claude Code đề xuất", answer: "Trả lời", dontAnswer: "Không trả lời", otherAnswer: "Câu trả lời khác…", plan: "Kế hoạch:", approvePlan: "Duyệt kế hoạch", open: "Mở",
    thinking: "Đang suy nghĩ…", needsYou: "Cần bạn duyệt", doneTurn: "Đã xong lượt", closed: "Phiên đã đóng", ready: "Sẵn sàng",
    cpuLoad: "đang dùng",
    truncatedCmd: "Lệnh quá dài, đã bị cắt: hãy duyệt ở terminal",
    seek: "Tua", back10: "Lùi 10 giây", fwd10: "Tới 10 giây",
    late: "trễ", tlTools: "tool", tlFiles: "file sửa", tlTokens: "token", tlTotal: "tổng", noSteps: "Chưa có bước nào.", send: "Gửi",
    nothingPlaying: "Không có gì đang phát", play: "Phát / tạm dừng", prev: "Bài trước", next: "Bài kế",
    cpu: "CPU", ram: "RAM", disk: "Ổ đĩa", battery: "Pin", thermal: "Nhiệt", unavailable: "không khả dụng", charging: "đang sạc", topProcs: "Tiến trình ngốn CPU", fromClaude: "thuộc phiên Claude", muteAlerts: "Tắt cảnh báo 1 giờ", free: "trống",
    pomodoro: "Tập trung", startFocus: "Bắt đầu tập trung", startBreak: "Nghỉ", cancel: "Hủy", sessionsToday: "phiên hôm nay", timer: "Hẹn giờ",
    notes: "Ghi chú nhanh", notePh: "Gõ ghi chú, lưu thành file Markdown…", save: "Lưu", saved: "Đã lưu", openFolder: "Mở thư mục",
    clipboard: "Clipboard", clipOff: "Lịch sử clipboard đang tắt (bật ở Cài đặt › Module).", copy: "Sao chép", clear: "Xóa",
    withAgents: "Kèm trạng thái agent", sending: "Đang trả lời…", stop: "Dừng", noKey: "Chưa có API key. Vào Cài đặt › Trợ lý để nhập (dùng API tính phí riêng của bạn).", clearChat: "Xóa lịch sử", willSend: "Sẽ gửi tới Anthropic", tokens: "token ước tính",
    inCall: "Đang trong cuộc gọi", appOpen: "app Claude: đang mở", noDetail: "Không có dữ liệu chi tiết cho app Claude",
    modules: "Module",
    home: "Trang chủ", ask: "Hỏi", seeAll: "Xem tất cả", nothingNow: "Mọi thứ đang yên tĩnh", nothingHint: "Phát nhạc, bắt đầu cuộc gọi hay chạy Claude — thẻ tương ứng sẽ tự hiện ra ở đây.",
    callNow: "Đang trong cuộc gọi", dueDone: "Xong", upcoming: "Sắp tới", schedules: "Lịch của bạn", noSchedules: "Chưa có lịch nào. Nhờ trợ lý: “nhắc tôi 3 giờ chiều họp”.",
    listening: "Đang nghe…", transcribing: "Đang nhận dạng…", voiceNotReady: "Cần tải giọng nói (một lần)", voiceWhy: "Windows không có nhận dạng tiếng Việt sẵn. Mô hình chạy hoàn toàn trên máy: âm thanh không gửi đi đâu và không được lưu.",
    voiceInstalling: "Đang tải", voiceFrom: "Nguồn tải",
    confirm: "Xác nhận", skip: "Bỏ qua", proposed: "Đề xuất của trợ lý", added: "Đã thêm", viaCli: "Qua Claude CLI trên máy bạn (tính vào gói Claude của bạn)", viaApi: "Qua API key của bạn (tính phí riêng)",
    noCli: "Không tìm thấy lệnh `claude`. Cài Claude Code và đăng nhập, hoặc dùng API key ở Cài đặt.", noSpeech: "Không nghe thấy gì", micDenied: "Không mở được micro (kiểm tra quyền micro của Windows)",
    noteSaved: "Đã lưu ghi chú", status: "Trạng thái",
    featureError: "Tính năng này gặp lỗi", retry: "Thử lại",
  },
  en: {
    agents: "Agents", media: "Music", system: "System", tools: "Tools", assistant: "Assistant",
    idle: "Idle", running: "Running", waiting: "Waiting", done: "Done", stale: "Silent", ended: "Ended",
    focus: "Focus", hide: "Hide", back: "Back", settings: "Settings", pin: "Pin", unpin: "Unpin (Esc)", dnd: "Do not disturb",
    noAgents: "No active agents.", noAgentsHint: "Run Claude Code (CLI or VS Code) — sessions will show up here. Nothing? Check the hook in Settings.",
    history: "Last 24 hours", clearHistory: "Clear history",
    allow: "Allow", deny: "Deny", toTerminal: "Ask in terminal", holdAllow: "Hold to allow", dangerous: "Dangerous command",
    resetsIn: "resets in", fullIn: "full in", usageStale: "Stale: Claude Code has not reported recently", contextFull: "How full the context window is",
    shelf: "Shelf", dropHere: "Drop files here to hold them", shelfAdded: "Added to the shelf", sendToPhone: "Send to phone", shareWindows: "Share…", shareOpening: "Opening Windows' Share panel…", shareWindowsTip: "Open Windows' Share panel (Nearby Share, Mail, Teams…) for every file on the shelf", reveal: "Show", remove: "Remove", clearShelf: "Clear shelf", fileMissing: "File is gone", folder: "Folder", scanToDownload: "Scan to download", shareNote: "Same Wi-Fi, local network only", minShort: "min left", close: "Close",
    launchPlaceholder: "Give an agent a task (opens a new terminal)…", launchLabel: "Give an agent a task", start: "Start",
    always: "Always allow", alwaysHint: "Use the “don’t ask again” rule Claude Code suggests", answer: "Answer", dontAnswer: "Don’t answer", otherAnswer: "Another answer…", plan: "Plan:", approvePlan: "Approve plan", open: "Open",
    thinking: "Thinking…", needsYou: "Needs your approval", doneTurn: "Turn finished", closed: "Session closed", ready: "Ready",
    cpuLoad: "in use",
    truncatedCmd: "Command too long and truncated: approve it in the terminal",
    seek: "Seek", back10: "Back 10 seconds", fwd10: "Forward 10 seconds",
    late: "late", tlTools: "tools", tlFiles: "files edited", tlTokens: "tokens", tlTotal: "total", noSteps: "No steps yet.", send: "Send",
    nothingPlaying: "Nothing is playing", play: "Play / pause", prev: "Previous", next: "Next",
    cpu: "CPU", ram: "RAM", disk: "Disk", battery: "Battery", thermal: "Thermal", unavailable: "unavailable", charging: "charging", topProcs: "Top CPU processes", fromClaude: "from a Claude session", muteAlerts: "Mute alerts for 1 h", free: "free",
    pomodoro: "Focus", startFocus: "Start focus", startBreak: "Break", cancel: "Cancel", sessionsToday: "sessions today", timer: "Timer",
    notes: "Quick note", notePh: "Type a note, saved as a Markdown file…", save: "Save", saved: "Saved", openFolder: "Open folder",
    clipboard: "Clipboard", clipOff: "Clipboard history is off (enable in Settings › Modules).", copy: "Copy", clear: "Clear",
    withAgents: "Include agent status", sending: "Answering…", stop: "Stop", noKey: "No API key yet. Add it in Settings › Assistant (uses your own billed API).", clearChat: "Clear history", willSend: "Will be sent to Anthropic", tokens: "estimated tokens",
    inCall: "In a call", appOpen: "Claude app: open", noDetail: "No detailed data for the Claude app",
    modules: "Modules",
    home: "Home", ask: "Ask", seeAll: "See all", nothingNow: "All quiet", nothingHint: "Play music, start a call or run Claude — the matching card will appear here on its own.",
    callNow: "In a call", dueDone: "Done", upcoming: "Upcoming", schedules: "Your schedule", noSchedules: "Nothing scheduled. Ask the assistant: “remind me at 3 pm about the meeting”.",
    listening: "Listening…", transcribing: "Transcribing…", voiceNotReady: "Voice needs a one-time download", voiceWhy: "Windows has no built-in Vietnamese recognizer. The model runs entirely on this PC: audio is never sent anywhere or stored.",
    voiceInstalling: "Downloading", voiceFrom: "Download sources",
    confirm: "Confirm", skip: "Skip", proposed: "Assistant suggestion", added: "Added", viaCli: "Through the Claude CLI on this PC (uses your Claude plan)", viaApi: "Through your API key (billed separately)",
    noCli: "The `claude` command was not found. Install Claude Code and sign in, or use an API key in Settings.", noSpeech: "Didn't hear anything", micDenied: "Could not open the microphone (check Windows mic privacy settings)",
    noteSaved: "Note saved", status: "Status",
    featureError: "This feature hit an error", retry: "Try again",
  },
} as const;

/** Namespace của từng tính năng (mỗi file một agent sở hữu). Thêm namespace mới = yêu cầu người tích hợp. */
export const NAMESPACES = { assistant, models, codex, calendar, controls, peeks, notifications, media, updates, platform, inbox, profiles, ent, agents, quick, tools, live, health, smart, trouble, cu };
type Ns = typeof NAMESPACES;
type NsKey = { [N in keyof Ns]: `${N & string}.${keyof Ns[N]["vi"] & string}` }[keyof Ns];

export type Key = keyof typeof CORE.vi | NsKey;
export const LangContext = createContext<Lang>("vi");
type Dict = Record<string, string | undefined>;
/** Tra chuỗi: "ns.khoa" → namespace; khóa gốc → CORE. Thiếu bản dịch → tiếng Việt → chính khóa (không bao giờ undefined). */
const isBaseLang = (l: string): l is Lang => l === "vi" || l === "en";
export const t = (lang: Lang | (string & {}), k: Key): string => {
  // Ngôn ngữ thêm bằng JSON (i18n/locales.ts): thiếu thì rơi về en rồi vi.
  if (!isBaseLang(lang)) return overlayLookup(lang, k) ?? t("en", k);
  const dot = k.indexOf(".");
  if (dot > 0) {
    const ns = (NAMESPACES as Record<string, { vi: Dict; en: Dict }>)[k.slice(0, dot)];
    if (ns) { const kk = k.slice(dot + 1); return ns[lang][kk] ?? ns.vi[kk] ?? k; }
  }
  return (CORE[lang] as Dict)[k] ?? (CORE.vi as Dict)[k] ?? k;
};
export function useT() {
  const lang = useContext(LangContext);
  syncHtmlLang(lang); // E2E-04: island/Cài đặt: <html lang> theo ngôn ngữ hiện tại (so sánh rẻ, không ghi khi không đổi)
  return (k: Key) => t(lang, k);
}
