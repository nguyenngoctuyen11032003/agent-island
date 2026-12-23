/** ext: module của tính năng mới, chỉ hiện khi agent đã cài đặt thật (có trong moduleInfo). */
export const MODULES: Array<{ id: string; vi: string; en: string; desc: { vi: string; en: string }; ext?: boolean; /** Mặc định khi khóa chưa có (khớp DEFAULTS.modules). */ defOn?: boolean }> = [
  { id: "agents", defOn: false, vi: "Theo dõi Claude Code", en: "Claude Code monitoring", desc: { vi: "Theo dõi phiên Claude Code (CLI, VS Code, app) và duyệt quyền ngay trên island.", en: "Track Claude Code sessions (CLI, VS Code, app) and approve permissions on the island." } },
  { id: "media", vi: "Nhạc / video", en: "Music / video", desc: { vi: "Thẻ nhạc và nút điều khiển, chỉ hiện khi đang phát.", en: "Now-playing card, shown only while playing." } },
  { id: "calls", vi: "Cuộc gọi / họp", en: "Calls / meetings", desc: { vi: "Nhận biết mic/camera đang dùng, tự bật Không làm phiền.", en: "Detects mic/camera use, auto Do Not Disturb." } },
  { id: "system", vi: "Hiệu năng máy", en: "System", desc: { vi: "CPU, RAM, pin, ổ đĩa; cảnh báo khi quá tải.", en: "CPU, RAM, battery, disk; overload alerts." } },
  { id: "pomodoro", vi: "Đồng hồ tập trung", en: "Focus timer", desc: { vi: "Pomodoro và hẹn giờ; tập trung = Không làm phiền.", en: "Pomodoro and timers; focus = Do Not Disturb." } },
  { id: "notes", vi: "Ghi chú nhanh", en: "Quick notes", desc: { vi: "Lưu file Markdown vào thư mục bạn chọn.", en: "Save Markdown files to a folder you choose." } },
  { id: "clipboard", defOn: false, vi: "Lịch sử clipboard", en: "Clipboard history", desc: { vi: "Nhớ những gì bạn chép. Thời gian giữ và nơi lưu nằm ở Tùy chọn.", en: "Remembers what you copy. How long and where is under Options." } },
  { id: "assistant", vi: "Trợ lý AI (Claude/Codex) + giọng nói", en: "AI assistant (Claude/Codex) + voice", desc: { vi: "Hỏi đáp, đặt lịch bằng chat hoặc giọng nói; dùng Claude hoặc Codex.", en: "Q&A and scheduling by chat or voice; runs on Claude or Codex." } },
  { id: "codex", ext: true, defOn: false, vi: "Theo dõi Codex", en: "Codex monitoring", desc: { vi: "Theo dõi phiên Codex, duyệt quyền, giới hạn dùng.", en: "Track Codex sessions, approvals, usage limits." } },
  { id: "calendar", ext: true, defOn: false, vi: "Lịch & cuộc họp", en: "Calendar & meetings", desc: { vi: "Lịch iCal, nhắc họp với nút Tham gia.", en: "iCal calendars, meeting reminders with Join." } },
  { id: "controls", ext: true, defOn: false, vi: "Điều khiển nhanh", en: "Quick controls", desc: { vi: "Wi-Fi, Bluetooth, âm thanh.", en: "Wi-Fi, Bluetooth, audio." } },
  { id: "peeks", ext: true, defOn: false, vi: "Thông báo nhanh", en: "Peeks", desc: { vi: "Sạc pin, tai nghe, Caps Lock, âm lượng.", en: "Charging, headphones, Caps Lock, volume." } },
  { id: "notifications", ext: true, defOn: false, vi: "Thông báo", en: "Notifications", desc: { vi: "Thông báo hiện trên island.", en: "Notifications on the island." } },
  { id: "lyrics", ext: true, defOn: false, vi: "Lời bài hát", en: "Lyrics", desc: { vi: "Lời đồng bộ khi phát nhạc (gọi mạng, mặc định tắt).", en: "Synced lyrics while playing (network, off by default)." } },
  { id: "updater", ext: true, defOn: false, vi: "Cập nhật", en: "Updates", desc: { vi: "Kiểm tra bản mới khi bạn đồng ý.", en: "Check for new versions with your consent." } },
  { id: "inbox", ext: true, vi: "Hộp thư tổng hợp", en: "Inbox", desc: { vi: "Gom thông báo và việc cần xử lý vào một nơi.", en: "Gathers notifications and to-dos in one place." } },
  { id: "profile", ext: true, vi: "Hồ sơ làm việc", en: "Work profiles", desc: { vi: "Chuyển nhanh bộ cài đặt theo ngữ cảnh (đi làm, học, họp).", en: "Quickly switch settings by context (work, study, meetings)." } },
];
/** Module đang bật? Khóa chưa có thì theo mặc định của module (khớp DEFAULTS.modules). */
export const moduleOn = (modules: Record<string, boolean | undefined>, id: string): boolean => modules[id] ?? MODULES.find((m) => m.id === id)?.defOn ?? true;

/** Tính năng có thêm công tắc riêng ở phần trong (features.<ns>.enabled): bật ở trang Tính năng mà phần trong còn tắt thì không có gì chạy. */
const INNER: Readonly<Record<string, string>> = { clipboard: "clip", notes: "notes" };
/** Bản vá khi gạt công tắc tính năng. Tắt chỉ ngừng tính năng: KHÔNG tắt công tắc trong (tắt `clip.enabled` sẽ xóa lịch sử đã lưu). */
export function moduleTogglePatch(id: string, on: boolean): { modules: Record<string, boolean>; features?: Record<string, { enabled: true }> } {
  const ns = INNER[id];
  return { modules: { [id]: on }, ...(on && ns ? { features: { [ns]: { enabled: true } } } : {}) };
}
