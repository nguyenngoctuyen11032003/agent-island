import { shell } from "electron";
import { ICON_KEY } from "../../core/app-identity";
import { builtinIcon } from "../builtin-icons";
import { appIcons } from "../aumid-icons";
import { sysClip } from "../clip-api";
import type { FeatureContext } from "../ipc-registry";
import { skipClipHistory } from "../modules/clipboard";
import { bindHost, notifAccess, notifClear, notifCode, notifDismiss, notifList, notifOpen, notifSnooze, pushNotification } from "../modules/notifications";

/**
 * Feature "notifications" (Agent F). IPC (tiền tố notif:):
 *   list → thông báo đang giữ (không có AUMID/id Windows) · access → trạng thái quyền/chép · dismiss(id) · clear
 *   open(id) → mở app gửi thông báo · open-settings → trang quyền thông báo của Windows · test → thông báo thử nội bộ.
 *   snooze(id) → bỏ khỏi island, 15 phút sau hiện lại · copy-code(id) → chép mã OTP vào clipboard (mã không qua renderer).
 *   icon(iconKey) → {url?, name?}: icon thật (data URL) và tên app; AUMID không rời main.
 * Id là chuỗi do island cấp ("w12"/"i3"): kiểm dạng trước khi tra.
 */
/** Mã đã chép tự xóa khỏi clipboard sau chừng này (nếu clipboard vẫn là mã đó). */
const CODE_CLIP_MS = 60_000;
let clipTimer: NodeJS.Timeout | undefined;
const ID = /^[wi]\d{1,9}$/;
const okId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

export function register(ctx: FeatureContext): void {
  bindHost(ctx.host);
  ctx.handle("notif:list", () => notifList());
  ctx.handle("notif:access", () => notifAccess());
  ctx.handle("notif:icon", (_e, key: unknown) => (typeof key === "string" && ICON_KEY.test(key) ? builtinIcon(key) ?? appIcons.get(key) : {}));
  ctx.handle("notif:dismiss", (_e, id: unknown) => (okId(id) ? notifDismiss(id) : false));
  ctx.handle("notif:clear", () => notifClear());
  ctx.handle("notif:open", (_e, id: unknown) => (okId(id) ? notifOpen(id) : false));
  ctx.handle("notif:snooze", (_e, id: unknown) => (okId(id) ? notifSnooze(id) : false));
  ctx.handle("notif:copy-code", (_e, id: unknown) => {
    const code = okId(id) ? notifCode(id) : undefined;
    if (!code) return false;
    // Không vào lịch sử clipboard của island; tự xóa sau 60 s nếu người dùng chưa chép thứ khác.
    skipClipHistory(code);
    sysClip.writeText(code);
    clearTimeout(clipTimer);
    clipTimer = setTimeout(() => { void sysClip.readText().then((cur) => { if (cur === code) sysClip.clear(); }, () => { /* bỏ qua */ }); }, CODE_CLIP_MS);
    clipTimer.unref?.();
    return true;
  });
  // URI cố định (không nhận từ renderer).
  ctx.handle("notif:open-settings", () => (process.platform === "win32" ? shell.openExternal("ms-settings:privacy-notifications").then(() => true, () => false) : false));
  ctx.handle("notif:test", () => {
    const en = ctx.settings().language === "en";
    return pushNotification({ title: en ? "Test notification" : "Thông báo thử", body: en ? "Notifications reach the island." : "Thông báo đã tới island.", tone: "info" }) !== false;
  });
}
