// Kiểu IPC renderer cho "update" / "platform" (Agent G). Khớp UpdateStatus trong src/main/updater.ts
// (renderer không import được main vì khác môi trường biên dịch).
export {};
declare global {
  type UpdateSignature = "valid" | "not-configured";
  type UpdateStatusView =
    | { state: "idle"; current: string }
    | { state: "checking"; current: string }
    | { state: "up-to-date"; current: string; checkedAt: number; refused?: "downgrade" | "prerelease" | "invalid-current" }
    | { state: "no-release"; current: string; checkedAt: number }
    | { state: "available"; current: string; checkedAt: number; version: string; notes?: string; releasedAt?: string; size: number; signature: UpdateSignature; scheme?: 1 | 2; warnings?: Array<"legacy-scheme">; /** Bản portable: chỉ mở trang Release. */ portable?: true }
    | { state: "downloading"; current: string; version: string; received: number; total: number }
    | { state: "ready"; current: string; version: string; signature: UpdateSignature; scheme?: 1 | 2; warnings?: Array<"legacy-scheme"> }
    | { state: "installing"; current: string; version: string }
    | { state: "error"; current: string; code: string; message: string; canRetryDownload?: boolean };

  interface PlatformInfo {
    version: string;
    packaged: boolean;
    /** Chạy từ zip portable (không có bộ cài). */
    portable: boolean;
    platform: string;
    arch: string;
    electron: string;
    logDir: string;
    feedHost: string;
    signedFeed: boolean;
    /** Khóa công khai kiểm chữ ký: chưa điền / hợp lệ / đã điền nhưng hỏng (khi đó mọi bản cập nhật bị từ chối). */
    updateKey: "not-configured" | "configured" | "invalid";
    updateBackupKey: boolean;
    autostart: { wanted: boolean; actual: boolean | null; inSync: boolean; error?: string };
  }

  interface IslandApi {
    update: {
      methods: {
        status(): Promise<UpdateStatusView>;
        check(): Promise<UpdateStatusView>;
        download(): Promise<UpdateStatusView>;
        install(): Promise<UpdateStatusView>;
        dismiss(): Promise<UpdateStatusView>;
        reinstall(): Promise<UpdateStatusView>;
        "open-release"(): Promise<UpdateStatusView>;
      };
      events: { status: UpdateStatusView };
    };
    platform: {
      methods: {
        info(): Promise<PlatformInfo>;
        "open-logs"(): Promise<{ ok: boolean; error?: string }>;
      };
      events: {};
    };
  }
}
