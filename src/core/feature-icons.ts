/**
 * MỘT chức năng = MỘT icon ở mọi nơi (dock, Trang chủ, Cài đặt, Launcher, công cụ nhanh, viên thuốc, thông báo).
 * Giá trị là tên trong renderer/icons.tsx. Thêm chỗ hiển thị mới thì lấy icon từ đây, không gõ lại tên icon.
 */
export const FEATURE_ICON = {
  assistant: "chat",
  agents: "agent",
  codex: "agent",
  timer: "timer",
  pomodoro: "timer",
  notes: "note",
  clip: "clip",
  clipboard: "clip",
  shelf: "shelf",
  system: "system",
  inbox: "inbox",
  notifications: "bell",
  calendar: "calendar",
  today: "day",
  controls: "sliders",
  quick: "tools",
  launcher: "search",
  tasks: "tasks",
  media: "music",
  lyrics: "music",
  calls: "mic",
  cu: "screen",
  profile: "focus",
  peeks: "eye",
  updater: "download",
  settings: "gear",
  dnd: "moon",
  screenshot: "shot",
  clocks: "clock",
  snooze: "snooze",
} as const;
export type FeatureId = keyof typeof FEATURE_ICON;
