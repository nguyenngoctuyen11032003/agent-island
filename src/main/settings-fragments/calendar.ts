import { defineFragment } from "./types";
import { DEFAULT_REMINDER_SETTINGS, DEFAULT_WORK_HOURS, type ReminderSettings, type WorkHours } from "../../core/calendar-types";
import { bool, int, record, str } from "./validate";

/**
 * Cài đặt "calendar" (Agent D). KHÔNG chứa link iCal: link là bí mật, lưu mã hóa safeStorage trong ~/.agent-island/calendars.json.
 * main: fragmentOf(settings, calendar) · renderer: settings.features.calendar · lưu: setFeature("calendar", { remindMin: 10 }).
 */
export interface CalendarFeatureSettings {
  /** Nhắc trước giờ họp (phút); 0 = không nhắc. */
  remindMin: number;
  /** Chu kỳ tải lại (phút). */
  refreshMin: number;
  /** Khi bật chế độ riêng tư: thay tiêu đề + địa điểm bằng "Bận". */
  hideTitlesPrivate: boolean;
  /** Bật Không làm phiền khi đang trong cuộc họp. */
  dndInMeeting: boolean;
  /** M3: quy tắc nhắc (thay cho remindMin; remindMin còn để đọc cài đặt cũ). */
  reminders: ReminderSettings;
  workHours: WorkHours;
  /** Client ID công khai của CHÍNH người dùng (không đóng gói sẵn). Client secret của Google không phải bí mật theo hợp đồng ứng dụng máy tính. */
  googleClientId: string;
  googleClientSecret: string;
  msClientId: string;
  prepareCard: boolean;
  afterMeetingHints: boolean;
}

const offsetList = (v: unknown, d: number[]): number[] =>
  Array.isArray(v) ? [...new Set((v as unknown[]).slice(0, 8).filter((x): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 10_080))].sort((a, b) => b - a) : d;

function reminders(raw: unknown, fb: ReminderSettings): ReminderSettings {
  const r = record(raw);
  const pc: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(record(r.perCalendar)).slice(0, 50)) if (/^[A-Za-z0-9:_.@-]{1,200}$/.test(k)) pc[k] = offsetList(v, []);
  return {
    offsets: offsetList(r.offsets, fb.offsets),
    perCalendar: "perCalendar" in r ? pc : fb.perCalendar,
    respectAlarms: bool(r.respectAlarms, fb.respectAlarms),
    escalate: bool(r.escalate, fb.escalate),
    meetingBreaksProfiles: bool(r.meetingBreaksProfiles, fb.meetingBreaksProfiles),
    travelMin: int(r.travelMin, 0, 240, fb.travelMin),
  };
}
function workHours(raw: unknown, fb: WorkHours): WorkHours {
  const r = record(raw);
  const days = Array.isArray(r.days) ? [...new Set((r.days as unknown[]).map((x) => int(x, 0, 6, -1)).filter((x) => x >= 0))].sort() : fb.days;
  const startMin = int(r.startMin, 0, 1439, fb.startMin), endMin = int(r.endMin, 1, 1440, fb.endMin);
  return endMin > startMin ? { days, startMin, endMin } : fb;
}
const clean = (v: unknown, d: string) => str(v, 300, d).replace(/[\u0000-\u001f\u007f\s]/g, "");

const calendar = defineFragment<CalendarFeatureSettings>({
  ns: "calendar",
  defaults: {
    remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false,
    reminders: { ...DEFAULT_REMINDER_SETTINGS }, workHours: { ...DEFAULT_WORK_HOURS },
    googleClientId: "", googleClientSecret: "", msClientId: "", prepareCard: true, afterMeetingHints: true,
  },
  validate: (raw, fb) => {
    const r = record(raw);
    const remindMin = int(r.remindMin, 0, 60, fb.remindMin);
    // Cài đặt cũ chỉ có remindMin khác mặc định: giữ ý người dùng bằng cách suy ra mốc nhắc.
    const legacy: ReminderSettings | undefined = !("reminders" in r) && "remindMin" in r && remindMin !== 5
      ? { ...fb.reminders, offsets: remindMin > 0 ? [...new Set([remindMin, 2, 0])].sort((a, b) => b - a) : [] } : undefined;
    return {
      remindMin,
      refreshMin: int(r.refreshMin, 5, 120, fb.refreshMin),
      hideTitlesPrivate: bool(r.hideTitlesPrivate, fb.hideTitlesPrivate),
      dndInMeeting: bool(r.dndInMeeting, fb.dndInMeeting),
      reminders: "reminders" in r ? reminders(r.reminders, fb.reminders) : legacy ?? fb.reminders,
      workHours: workHours(r.workHours, fb.workHours),
      googleClientId: clean(r.googleClientId, fb.googleClientId),
      googleClientSecret: clean(r.googleClientSecret, fb.googleClientSecret),
      msClientId: clean(r.msClientId, fb.msClientId),
      prepareCard: bool(r.prepareCard, fb.prepareCard),
      afterMeetingHints: bool(r.afterMeetingHints, fb.afterMeetingHints),
    };
  },
  dataNotice: {
    vi: "Lịch: tải các link iCal bạn dán (chỉ https) mỗi 15 phút. Link lưu mã hóa bằng kho khóa hệ điều hành; chỉ giữ tiêu đề, giờ, địa điểm, link họp.",
    en: "Calendar: downloads the iCal links you paste (https only) every 15 minutes. Links are encrypted with the OS keychain; only title, time, location and meeting link are kept.",
  },
});
export default calendar;
