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
}

const notifications = defineFragment<NotificationsSettings>({
  ns: "notifications",
  defaults: { mirrorWindows: false, mirrorConsent: false, showBody: true, mutedApps: [] },
  validate: (raw, fb) => {
    const r = record(raw);
    const consent = bool(r.mirrorConsent, fb.mirrorConsent);
    return {
      // Không có đồng ý thì không bao giờ bật chép thông báo.
      mirrorWindows: consent && bool(r.mirrorWindows, fb.mirrorWindows),
      mirrorConsent: consent,
      showBody: bool(r.showBody, fb.showBody),
      mutedApps: strList(r.mutedApps, 50, 80, fb.mutedApps).map((s) => s.trim()).filter(Boolean),
    };
  },
  dataNotice: {
    vi: "Thông báo Windows (khi bạn bật): đọc tên app, tiêu đề, nội dung các thông báo mới trong trung tâm thông báo của Windows để hiện lên island. Chỉ giữ trong bộ nhớ (tối đa 50), không ghi đĩa, không ghi log, không gửi đi đâu.",
    en: "Windows notifications (when enabled): reads the app name, title and text of new toasts in the Windows notification centre to show them on the island. Kept in memory only (max 50), never written to disk or logs, never sent anywhere.",
  },
});
export default notifications;
