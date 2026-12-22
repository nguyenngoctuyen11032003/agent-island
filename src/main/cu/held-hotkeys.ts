/**
 * Phím tắt toàn cục do Điều khiển máy giữ (phím dừng khẩn cấp). Tách riêng để main/app dùng được mà không kéo cả native.ts.
 * Có sổ "đang giữ" để khôi phục sau khi nơi khác gọi globalShortcut.unregisterAll() (vd tạm nhả phím lúc ghi phím tắt mới trong Cài đặt):
 * phím dừng khẩn cấp là chức năng an toàn, không được mất khi đang có phiên.
 */
import { globalShortcut } from "electron";

const held = new Map<string, () => void>();

export function holdHotkey(acc: string, onPress: () => void): boolean {
  try {
    if (globalShortcut.isRegistered(acc)) return false; // đã có người (app khác trong tiến trình này) giữ: không giành
    const ok = globalShortcut.register(acc, onPress) && globalShortcut.isRegistered(acc);
    if (ok) held.set(acc, onPress);
    return ok;
  } catch { return false; }
}

export function releaseHotkey(acc: string): void {
  held.delete(acc);
  try { globalShortcut.unregister(acc); } catch { /* bỏ qua */ }
}

/** Đăng ký lại các phím còn được giữ mà hệ điều hành không còn (sau unregisterAll). Idempotent. */
export function restoreHeldHotkeys(): void {
  for (const [acc, onPress] of held) {
    try { if (!globalShortcut.isRegistered(acc)) globalShortcut.register(acc, onPress); } catch { /* bỏ qua */ }
  }
}
