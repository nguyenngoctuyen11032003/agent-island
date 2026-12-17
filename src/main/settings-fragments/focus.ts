import { DEFAULT_FOCUS_SETTINGS, type FocusSettings } from "../../core/m8-types";
import { defineFragment } from "./types";
import { bool, int, record, strList } from "./validate";

/** Phiên tập trung M8 (12.2). Chặn THÔNG BÁO theo ứng dụng, không bao giờ khóa người dùng khỏi ứng dụng nào. */
const focus = defineFragment<FocusSettings>({
  ns: "focus",
  defaults: DEFAULT_FOCUS_SETTINGS,
  validate: (raw, fb) => {
    const r = record(raw);
    return {
      enabled: bool(r.enabled, fb.enabled),
      blockApps: strList(r.blockApps, 64, 80, fb.blockApps).map((s) => s.trim().toLowerCase()).filter(Boolean),
      muteNotifications: bool(r.muteNotifications, fb.muteNotifications),
      dailyGoalMin: int(r.dailyGoalMin, 0, 1440, fb.dailyGoalMin),
      weeklyStats: bool(r.weeklyStats, fb.weeklyStats),
      autoBreak: bool(r.autoBreak, fb.autoBreak),
      askTask: bool(r.askTask, fb.askTask),
    };
  },
  dataNotice: {
    vi: "Tập trung: thời gian tập trung theo ngày và tên việc lưu cục bộ trong ~/.agent-island, không gửi đi.",
    en: "Focus: daily focus time and task names are stored locally in ~/.agent-island and never sent anywhere.",
  },
});
export default focus;
