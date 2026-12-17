import { DEFAULT_TASKS_SETTINGS, type TasksSettings } from "../../core/m8-types";
import { defineFragment } from "./types";
import { bool, record } from "./validate";

/** Việc cần làm + nhắc M8 (12.2). Google Tasks/Microsoft To Do mặc định TẮT; cần người dùng đăng nhập (khóa/token không ở đây). */
const tasks = defineFragment<TasksSettings>({
  ns: "tasks",
  defaults: DEFAULT_TASKS_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    return {
      enabled: bool(r.enabled, fb.enabled),
      google: bool(r.google, fb.google),
      microsoft: bool(r.microsoft, fb.microsoft),
      remindersEnabled: bool(r.remindersEnabled, fb.remindersEnabled),
      appReminders: bool(r.appReminders, fb.appReminders),
      showInToday: bool(r.showInToday, fb.showInToday),
    };
  },
  dataNotice: {
    vi: "Việc cần làm và lời nhắc lưu cục bộ. Nguồn Google Tasks/Microsoft To Do chỉ hoạt động khi bạn tự đăng nhập; nhắc theo ứng dụng chỉ dò tên tiến trình đang chạy, không dùng vị trí.",
    en: "Tasks and reminders are stored locally. Google Tasks/Microsoft To Do work only after you sign in; app-based reminders only check running process names, never location.",
  },
});
export default tasks;
