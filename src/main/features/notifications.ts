import { shell } from "electron";
import type { FeatureContext } from "../ipc-registry";
import { bindHost, notifAccess, notifClear, notifDismiss, notifList, notifOpen, pushNotification } from "../modules/notifications";

/**
 * Feature "notifications" (Agent F). IPC (tiền tố notif:):
 *   list → thông báo đang giữ (không có AUMID/id Windows) · access → trạng thái quyền/chép · dismiss(id) · clear
 *   open(id) → mở app gửi thông báo · open-settings → trang quyền thông báo của Windows · test → thông báo thử nội bộ.
 * Id là chuỗi do island cấp ("w12"/"i3"): kiểm dạng trước khi tra.
 */
const ID = /^[wi]\d{1,9}$/;
const okId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

export function register(ctx: FeatureContext): void {
  bindHost(ctx.host);
  ctx.handle("notif:list", () => notifList());
  ctx.handle("notif:access", () => notifAccess());
  ctx.handle("notif:dismiss", (_e, id: unknown) => (okId(id) ? notifDismiss(id) : false));
  ctx.handle("notif:clear", () => notifClear());
  ctx.handle("notif:open", (_e, id: unknown) => (okId(id) ? notifOpen(id) : false));
  // URI cố định (không nhận từ renderer).
  ctx.handle("notif:open-settings", () => (process.platform === "win32" ? shell.openExternal("ms-settings:privacy-notifications").then(() => true, () => false) : false));
  ctx.handle("notif:test", () => {
    const en = ctx.settings().language === "en";
    return pushNotification({ title: en ? "Test notification" : "Thông báo thử", body: en ? "Notifications reach the island." : "Thông báo đã tới island.", tone: "info" }) !== false;
  });
}
