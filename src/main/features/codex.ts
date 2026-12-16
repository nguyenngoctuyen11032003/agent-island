import type { FeatureContext } from "../ipc-registry";
import type { MainModule } from "../modules/host";

/**
 * Feature "codex" — thuộc Agent C (xem OWNERSHIP.md). Tiền tố IPC được cấp: codex:
 * Đăng ký kênh: ctx.handle("<tiền tố><tên>", (e, ...args) => …) — kiểm tra kiểu/độ dài mọi tham số.
 * Đẩy sự kiện tới renderer: ctx.send("<tiền tố><sự kiện>", data); renderer nghe bằng window.island.<ns>.on("<sự kiện>", cb).
 */
export function register(_ctx: FeatureContext): void {
  // Stub Phase 0: chưa đăng ký gì.
}

/** Module nền "codex" (theo dõi phiên/giới hạn dùng Codex). Stub Phase 0: null. Đăng ký sẵn trong src/main/modules/index.ts, mặc định TẮT. */
export const mainModule: MainModule | null = null;
