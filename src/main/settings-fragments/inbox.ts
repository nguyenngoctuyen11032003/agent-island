import { DEFAULT_INBOX_SETTINGS, type InboxSettings } from "../../core/inbox-ipc";
import { defineFragment } from "./types";
import { bool, int, record, strList } from "./validate";

/** Cài đặt "inbox" (M2): hộp thư hợp nhất. Renderer đọc settings.features.inbox; đổi qua kênh inbox:setSettings hoặc settings:set. */
export type InboxFragment = InboxSettings;

const clean = (xs: string[]) => [...new Set(xs.map((s) => s.replace(/[\u0000-\u001f\u007f]/g, "").trim()).filter(Boolean))];

const inbox = defineFragment<InboxFragment>({
  ns: "inbox",
  defaults: { ...DEFAULT_INBOX_SETTINGS },
  validate: (raw, fb) => {
    const r = record(raw);
    const mins = Array.isArray(r.remindMinutes) ? (r.remindMinutes as unknown[]).slice(0, 3).map((x) => int(x, 1, 24 * 60, 15)) : fb.remindMinutes;
    return {
      persist: bool(r.persist, fb.persist),
      retentionDaysMessages: int(r.retentionDaysMessages, 1, 365, fb.retentionDaysMessages),
      retentionDaysCalendar: int(r.retentionDaysCalendar, 1, 365, fb.retentionDaysCalendar),
      maxItems: int(r.maxItems, 500, 100_000, fb.maxItems),
      vipNames: clean(strList(r.vipNames, 50, 80, fb.vipNames)),
      keywords: clean(strList(r.keywords, 50, 60, fb.keywords)),
      sensitiveKeywords: clean(strList(r.sensitiveKeywords, 50, 60, fb.sensitiveKeywords)),
      remindMinutes: mins,
      maskWhenSharing: bool(r.maskWhenSharing, fb.maskWhenSharing),
      showSensitive: bool(r.showSensitive, fb.showSensitive),
    };
  },
  dataNotice: {
    vi: "Hộp thư: gom thông báo Windows và tin từ agent vào một danh sách. Mặc định chỉ giữ trong bộ nhớ: tin sẽ mất khi tắt ứng dụng. Nếu bạn bật \"Lưu bền\", tin được ghi vào cơ sở dữ liệu trên máy này, nội dung mã hóa bằng khóa bảo vệ bởi Windows (DPAPI), giữ 7 ngày (đổi được), có nút xóa toàn bộ. Tin nhạy cảm (mã OTP, ngân hàng, mật khẩu) không bao giờ được lưu nội dung. Không gửi đi đâu, không đưa vào trợ lý.",
    en: "Inbox: gathers Windows notifications and agent messages into one list. By default it is kept in memory only: items are lost when the app quits. If you turn on \"Persist\", items are written to a database on this PC with their content encrypted by a key protected by Windows (DPAPI), kept for 7 days (adjustable), with a delete-everything button. Sensitive items (OTP codes, banking, passwords) never have their content stored. Nothing is sent anywhere or given to the assistant.",
  },
});
export default inbox;
