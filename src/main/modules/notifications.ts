import type { MainModule } from "./host";

/**
 * Module nền "notifications" — thuộc Agent F (xem OWNERSHIP.md). Stub Phase 0: null = chưa đăng ký với ModuleHost.
 * Khi làm thật: xuất một MainModule có id "notifications" (trùng id trong src/main/modules/index.ts); bật/tắt ở Cài đặt › Tính năng,
 * mặc định TẮT. Lỗi trong start()/callback (bọc bằng host.guard) → module tự tắt, hiện ⚠, module khác vẫn chạy.
 */
export const mainModule: MainModule | null = null;
