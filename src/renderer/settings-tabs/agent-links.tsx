import { scrollToSec } from "./sec";

/** Cuộn vùng trang Cài đặt hiện tại tới mốc `sec(id)` (liên kết "Mở …" trong cùng trang Agent). Trả false nếu không thấy. */
export function goSec(id: string): boolean {
  const pane = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".pane");
  return pane ? scrollToSec(pane, id) : false;
}

/** Mở một trang Cài đặt khác (kênh `app:settings` chỉ nhận /^#[a-z]+$/). Lỗi/thiếu cầu: bỏ qua, không ném. */
export function openSettingsPage(hash: string): void {
  if (!/^#[a-z]+$/.test(hash)) return;
  try { void Promise.resolve(window.island.invoke("app:settings", hash)).catch(() => undefined); } catch { /* không có cầu preload */ }
}
