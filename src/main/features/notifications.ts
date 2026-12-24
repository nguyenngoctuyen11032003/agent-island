import { shell } from "electron";
import { ICON_KEY } from "../../core/app-identity";
import { appIcons as agentIcons } from "../appicons";
import { builtinIcon } from "../builtin-icons";
import { appIcons } from "../aumid-icons";
import { sysClip } from "../clip-api";
import type { FeatureContext } from "../ipc-registry";
import { skipClipHistory } from "../modules/clipboard";
import { getInbox } from "../modules/inbox";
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

/** Các mốc (ms, cộng dồn) thử làm nóng icon: module hộp thư chạy sau khi island đã hiện, lúc đăng nhập chậm hơn. */
export const WARM_AT_MS = [2_000, 8_000, 20_000];

/**
 * Tra sẵn icon trước thông báo đầu tiên: nơi agent chạy (một lần) và app của các tin đang có trong hộp thư.
 * `inbox()` trả false khi hộp thư chưa chạy (thử lại ở mốc sau; tắt hẳn thì thôi sau mốc cuối).
 */
export function warmIcons(d: { agents(): unknown; inbox(): boolean }, at: readonly number[] = WARM_AT_MS): void {
  const step = (i: number) => {
    setTimeout(() => {
      if (i === 0) void d.agents();
      if (!d.inbox() && i + 1 < at.length) step(i + 1);
    }, at[i]).unref?.();
  };
  step(0);
}

/** Dựng danh sách hộp thư một lần là đủ: mỗi tin đi qua appIdentity (modules/inbox.ts), app chưa biết được đăng ký và tra ở nền. */
function warmInbox(): boolean {
  const inbox = getInbox();
  if (!inbox) return false;
  try { inbox.list({ filter: "all", limit: 100, includeHandled: true }); } catch { /* hộp thư đang tắt */ }
  return true;
}

export function register(ctx: FeatureContext): void {
  bindHost(ctx.host);
  warmIcons({ agents: () => agentIcons().catch(() => {}), inbox: warmInbox });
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
