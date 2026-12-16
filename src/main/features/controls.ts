import type { FeatureContext } from "../ipc-registry";

/**
 * Feature "controls" — thuộc Agent E (xem OWNERSHIP.md). Tiền tố IPC được cấp: controls:, mirror:
 * Đăng ký kênh: ctx.handle("<tiền tố><tên>", (e, ...args) => …) — kiểm tra kiểu/độ dài mọi tham số.
 * Đẩy sự kiện tới renderer: ctx.send("<tiền tố><sự kiện>", data); renderer nghe bằng window.island.<ns>.on("<sự kiện>", cb).
 */
export function register(_ctx: FeatureContext): void {
  // Stub Phase 0: chưa đăng ký gì.
}
