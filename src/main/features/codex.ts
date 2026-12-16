import type { FeatureContext } from "../ipc-registry";

/**
 * Feature "codex" — thuộc Agent C (xem OWNERSHIP.md). Tiền tố IPC được cấp: codex:
 * Đăng ký kênh: ctx.handle("<tiền tố><tên>", (e, ...args) => …) — kiểm tra kiểu/độ dài mọi tham số.
 * Đẩy sự kiện tới renderer: ctx.send("<tiền tố><sự kiện>", data); renderer nghe bằng window.island.<ns>.on("<sự kiện>", cb).
 */
export function register(_ctx: FeatureContext): void {
  // Stub Phase 0: chưa đăng ký gì.
}
