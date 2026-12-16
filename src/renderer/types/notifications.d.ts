// Kiểu IPC renderer cho "notif" (Agent F). Kênh main: src/main/features/notifications.ts.
export {};
declare global {
  type NotifAccessStatus = "unsupported" | "off" | "starting" | "Allowed" | "Denied" | "Unspecified" | "error";
  interface IslandNotificationItem {
    id: string;
    source: "windows" | "island";
    app: string;
    title: string;
    body: string;
    at: number;
    tone?: "info" | "done" | "warn" | "danger";
    /** Từ app / người gửi ưu tiên. */
    vip?: boolean;
    /** Có mã OTP / mã xác thực (chép bằng notif:copy-code; mã không gửi xuống renderer). */
    hasCode?: boolean;
  }
  interface IslandApi {
    notif: {
      methods: {
        list(): Promise<IslandNotificationItem[]>;
        access(): Promise<{ status: NotifAccessStatus; running: boolean; mirror: boolean; count: number }>;
        dismiss(id: string): Promise<boolean>;
        clear(): Promise<number>;
        /** Mở app đã gửi thông báo Windows (không bấm nút / trả lời thay được). */
        open(id: string): Promise<boolean>;
        "open-settings"(): Promise<boolean>;
        test(): Promise<boolean>;
        /** Bỏ khỏi island, 15 phút sau hiện lại như tin mới. */
        snooze(id: string): Promise<boolean>;
        /** Chép mã OTP của thông báo vào clipboard (tự xóa sau 60 s). */
        "copy-code"(id: string): Promise<boolean>;
      };
      events: {};
    };
  }
}
