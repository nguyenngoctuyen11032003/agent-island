import { defineFragment } from "./types";
import { bool, record, strList } from "./validate";

/**
 * Cài đặt "notifications" (Agent F). Đọc ở main: fragmentOf(settings, notifications);
 * renderer đọc settings.features.notifications và lưu bằng settings:set { features: { notifications: { …phần đổi } } }.
 */
export interface NotificationsSettings {
  /** Chép thông báo của Windows lên island (UserNotificationListener). Cần bật module + đồng ý (mirrorConsent). */
  mirrorWindows: boolean;
  /** Người dùng đã đọc và đồng ý giải thích quyền riêng tư. */
  mirrorConsent: boolean;
  /** Hiện nội dung thông báo trên island (tắt: chỉ tên app). */
  showBody: boolean;
  /** Tên app (như Windows hiển thị) không chép lên island. */
  mutedApps: string[];
  /** App hoặc người gửi ưu tiên ("Teams", "Nguyễn Văn A"): tin của họ vẫn bung lên khi Không làm phiền. Mặc định trống. */
  vipList: string[];
  /** Tin ưu tiên được vượt Không làm phiền / tập trung / họp. */
  vipBreakDnd: boolean;
  /** Hết Không làm phiền / tập trung / họp: tóm tắt một lần "Bạn có N tin trong lúc…". */
  missedSummary: boolean;
  /** Nhắc việc bạn tự đặt (trợ lý › lịch nhắc) vẫn bung lên khi Không làm phiền / tập trung / họp. */
  remindersBreakDnd: boolean;
}

const notifications = defineFragment<NotificationsSettings>({
  ns: "notifications",
  defaults: { mirrorWindows: false, mirrorConsent: false, showBody: true, mutedApps: [], vipList: [], vipBreakDnd: true, missedSummary: true, remindersBreakDnd: true },
  validate: (raw, fb) => {
    const r = record(raw);
    const consent = bool(r.mirrorConsent, fb.mirrorConsent);
    return {
      // Không có đồng ý thì không bao giờ bật chép thông báo.
      mirrorWindows: consent && bool(r.mirrorWindows, fb.mirrorWindows),
      mirrorConsent: consent,
      showBody: bool(r.showBody, fb.showBody),
      mutedApps: strList(r.mutedApps, 50, 80, fb.mutedApps).map((s) => s.trim()).filter(Boolean),
      vipList: [...new Set(strList(r.vipList, 30, 80, fb.vipList).map((s) => s.replace(/[\u0000-\u001f\u007f]/g, "").trim()).filter(Boolean))],
      vipBreakDnd: bool(r.vipBreakDnd, fb.vipBreakDnd),
      missedSummary: bool(r.missedSummary, fb.missedSummary),
      remindersBreakDnd: bool(r.remindersBreakDnd, fb.remindersBreakDnd),
    };
  },
  dataNotice: {
    vi: "Thông báo Windows (khi bạn bật): đọc tên app, tiêu đề, nội dung các thông báo mới trong trung tâm thông báo của Windows để hiện lên island. Chỉ giữ trong bộ nhớ (tối đa 50), không ghi đĩa, không ghi log, không gửi đi đâu. Mã xác thực (OTP) nhận ra trong thông báo bị che sau 10 phút; nút \"Chép mã\" không đưa mã vào lịch sử clipboard của island và tự xóa clipboard sau 60 giây.",
    en: "Windows notifications (when enabled): reads the app name, title and text of new toasts in the Windows notification centre to show them on the island. Kept in memory only (max 50), never written to disk or logs, never sent anywhere. Verification codes (OTP) found in notifications are masked after 10 minutes; \"Copy code\" keeps the code out of the island clipboard history and clears the clipboard after 60 seconds.",
  },
});
export default notifications;
