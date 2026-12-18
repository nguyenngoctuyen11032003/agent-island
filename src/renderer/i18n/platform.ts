// Namespace i18n "platform" (Agent G). Dùng: t("platform.<khóa>").
import { defineNs } from "./define";

export default defineNs({
  vi: {
    group: "Ứng dụng",
    version: "Phiên bản",
    build: "Bản dựng",
    packaged: "Đã cài đặt",
    portable: "Bản portable",
    dev: "Chạy từ mã nguồn",
    autostart: "Khởi động cùng Windows",
    autostartOn: "Đang bật trong hệ thống",
    autostartOff: "Đang tắt trong hệ thống",
    autostartMismatch: "Lệch với cài đặt: mở Chung › Khởi động cùng hệ điều hành và bật/tắt lại.",
    autostartUnknown: "Không đọc được trạng thái",
    logs: "Nhật ký lỗi",
    logsDesc: "Lưu trên máy, đã che token/mật khẩu, tối đa khoảng 4 MB.",
    openLogs: "Mở thư mục",
    loading: "Đang tải…",
  },
  en: {
    group: "App",
    version: "Version",
    build: "Build",
    packaged: "Installed",
    portable: "Portable build",
    dev: "Running from source",
    autostart: "Start with Windows",
    autostartOn: "Enabled in the system",
    autostartOff: "Disabled in the system",
    autostartMismatch: "Out of sync with settings: toggle General › Start with the OS again.",
    autostartUnknown: "Couldn't read the state",
    logs: "Error log",
    logsDesc: "Stored on this computer with tokens/passwords removed, about 4 MB at most.",
    openLogs: "Open folder",
    loading: "Loading…",
  },
});
