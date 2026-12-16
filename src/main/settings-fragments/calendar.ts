import { defineFragment } from "./types";
import { bool, int, record } from "./validate";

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
}

const calendar = defineFragment<CalendarFeatureSettings>({
  ns: "calendar",
  defaults: { remindMin: 5, refreshMin: 15, hideTitlesPrivate: true, dndInMeeting: false },
  validate: (raw, fb) => {
    const r = record(raw);
    return {
      remindMin: int(r.remindMin, 0, 60, fb.remindMin),
      refreshMin: int(r.refreshMin, 5, 120, fb.refreshMin),
      hideTitlesPrivate: bool(r.hideTitlesPrivate, fb.hideTitlesPrivate),
      dndInMeeting: bool(r.dndInMeeting, fb.dndInMeeting),
    };
  },
  dataNotice: {
    vi: "Lịch: tải các link iCal bạn dán (chỉ https) mỗi 15 phút. Link lưu mã hóa bằng kho khóa hệ điều hành; chỉ giữ tiêu đề, giờ, địa điểm, link họp.",
    en: "Calendar: downloads the iCal links you paste (https only) every 15 minutes. Links are encrypted with the OS keychain; only title, time, location and meeting link are kept.",
  },
});
export default calendar;
