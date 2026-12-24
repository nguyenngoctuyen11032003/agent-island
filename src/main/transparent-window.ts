/**
 * Giữ cửa sổ trong suốt đúng là trong suốt.
 *
 * Mọi cửa sổ của app dùng chung một tiến trình vẽ (process-per-site + renderer-process-limit, xem index.ts). Cửa sổ trong suốt mở SAU cửa sổ
 * đầu tiên bị mất nền trong suốt, và giao diện tối (`color-scheme: dark`) tô nền đó đặc: hiện thành ô đen sau con trỏ của trợ lý. Đặt lại màu nền
 * sau khi nạp trang thì hết; phải đổi sang màu khác rồi mới trả về trong suốt (đặt lại đúng màu đang có là vô tác dụng).
 */
import type { BrowserWindow } from "electron";

export function keepTransparent(w: Pick<BrowserWindow, "isDestroyed" | "setBackgroundColor"> & { webContents: Pick<BrowserWindow["webContents"], "on"> }): void {
  w.webContents.on("did-finish-load", () => {
    if (w.isDestroyed()) return;
    w.setBackgroundColor("#ff000000");
    w.setBackgroundColor("#00000000");
  });
}
