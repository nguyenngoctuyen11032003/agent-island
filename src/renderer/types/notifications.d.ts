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
      };
      events: {};
    };
  }
}
