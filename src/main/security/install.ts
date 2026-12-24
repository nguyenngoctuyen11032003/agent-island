import { app, BrowserWindow, ipcMain, session, shell, type Session, type WebContents } from "electron";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { guardIpcMain, makeSenderCheck } from "./ipc-guard";
import { decideNavigation, decideSubframeNavigation, isSafeExternalUrl, type ExternalOptions } from "./nav-policy";
import { CSP_HEADER_EXTRA, DEV_ORIGIN } from "./csp";
import { createDownloadGate, decidePermission, roleFromUrl } from "./session-policy";
import { isTrustedSender, type TrustContext } from "./sender-trust";

/**
 * Lớp mỏng Electron của M10 / 14.6. Toàn bộ quyết định nằm ở các hàm thuần (sender-trust, nav-policy, session-policy, csp);
 * file này chỉ nối chúng vào ipcMain, session và webContents. Gọi `installSecurity()` MỘT lần ở đầu `boot()` (trước mọi đăng ký IPC, trước khi tạo cửa sổ).
 */

export interface SecurityDeps {
  log(msg: string): void;
  /** Chế độ dev (vite) — CHỈ có nghĩa khi `!app.isPackaged`; bản đóng gói luôn coi là false. */
  dev: boolean;
}

export const downloadGate = createDownloadGate();

export function appTrustContext(dev: boolean): TrustContext {
  return {
    appRootUrl: pathToFileURL(join(__dirname, "../../../renderer") + sep).href,
    dev: dev && !app.isPackaged,
    devOrigin: DEV_ORIGIN,
    caseInsensitivePaths: process.platform === "win32" || process.platform === "darwin",
  };
}

const isAppWindow = (id: number): boolean => BrowserWindow.getAllWindows().some((w) => !w.isDestroyed() && w.webContents.id === id);

/** Mở URL ngoài bằng trình duyệt hệ thống CHỈ khi qua bộ lọc lược đồ. Trả true nếu đã mở. Mọi nơi mới gọi shell.openExternal với dữ liệu không tin phải dùng hàm này. */
export function openExternalSafe(url: unknown, opts?: ExternalOptions): boolean {
  if (!isSafeExternalUrl(url, opts)) return false;
  void shell.openExternal(url as string).catch(() => { /* bỏ qua */ });
  return true;
}

/** Như `openExternalSafe` nhưng chờ hệ điều hành: false cả khi lược đồ bị chặn lẫn khi mở không được (để báo cho người dùng). */
export async function openExternalChecked(url: unknown, opts?: ExternalOptions): Promise<boolean> {
  if (!isSafeExternalUrl(url, opts)) return false;
  try { await shell.openExternal(url as string); return true; } catch { return false; }
}

const hardened = new WeakSet<Session>();

/** Idempotent theo từng session (gọi lại không nhân đôi trình nghe). */
export function hardenSession(ses: Session, deps: SecurityDeps, ctx: TrustContext): void {
  if (hardened.has(ses)) return;
  hardened.add(ses);
  const urlOf = (wc: WebContents | null, u?: string) => u ?? wc?.getURL();
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    const d = details as unknown as { requestingUrl?: string; isMainFrame?: boolean; mediaTypes?: string[] };
    const url = urlOf(wc, d.requestingUrl);
    const ok = decidePermission({ permission, role: roleFromUrl(wc?.getURL()), requestingUrl: url, mediaTypes: d.mediaTypes, isMainFrame: d.isMainFrame }, ctx) && !!wc && isAppWindow(wc.id);
    if (!ok) deps.log(`[sec] từ chối quyền trình duyệt "${String(permission).slice(0, 40)}"`);
    cb(ok);
  });
  ses.setPermissionCheckHandler((wc, permission, _origin, details) => {
    const d = details as unknown as { requestingUrl?: string; isMainFrame?: boolean; mediaType?: string };
    return !!wc && isAppWindow(wc.id) && decidePermission({ permission, role: roleFromUrl(wc.getURL()), requestingUrl: urlOf(wc, d.requestingUrl), mediaTypes: d.mediaType && d.mediaType !== "unknown" ? [d.mediaType] : undefined, isMainFrame: d.isMainFrame }, ctx);
  });
  // Thiết bị (USB/HID/serial/Bluetooth): tắt hẳn.
  ses.setDevicePermissionHandler(() => false);
  ses.on("select-hid-device", (e, _d, cb) => { e.preventDefault(); cb(""); });
  ses.on("select-usb-device", (e, _d, cb) => { e.preventDefault(); cb(""); });
  ses.on("select-serial-port", (e, _l, _wc, cb) => { e.preventDefault(); cb(""); });
  // Chia sẻ màn hình bằng getDisplayMedia: app không dùng (chụp màn hình do main làm).
  ses.setDisplayMediaRequestHandler((_req, cb) => { cb({}); });
  // Tải xuống: chỉ khi do app khởi tạo (downloadGate.allow(url) ngay trước webContents.downloadURL).
  ses.on("will-download", (e, item) => {
    if (!downloadGate.take(item.getURL())) { e.preventDefault(); deps.log("[sec] hủy tải xuống không do app khởi tạo"); }
  });
  // Dev: phản hồi từ máy chủ vite không được nhúng vào khung khác.
  if (ctx.dev) {
    ses.webRequest.onHeadersReceived({ urls: [`${DEV_ORIGIN}/*`] }, (d, cb) => {
      cb({ responseHeaders: { ...d.responseHeaders, "Content-Security-Policy": [...(d.responseHeaders?.["Content-Security-Policy"] ?? []), CSP_HEADER_EXTRA] } });
    });
  }
}

function guardWebContents(wc: WebContents, deps: SecurityDeps, ctx: TrustContext): void {
  // Điều hướng khung chính: chỉ trong app (tải lại, đổi hash, vite HMR). Dữ liệu thả vào/liên kết không đưa cửa sổ đi nơi khác.
  const nav = (e: { preventDefault(): void }, ...rest: unknown[]) => {
    const url = String((e as { url?: unknown }).url ?? rest[0] ?? "");
    if (decideNavigation(url, wc.getURL(), ctx) !== "allow") { e.preventDefault(); deps.log("[sec] chặn điều hướng khỏi trang của app"); } };
  wc.on("will-navigate", nav);
  wc.on("will-redirect", nav);
  wc.on("will-frame-navigate", (e) => { const ev = e as unknown as { isMainFrame?: boolean; url: string; preventDefault(): void }; if (ev.isMainFrame === false && decideSubframeNavigation() === "deny") { ev.preventDefault(); deps.log("[sec] chặn điều hướng khung con"); } });
  // Không cửa sổ con, không <webview>, không chọn thiết bị Bluetooth.
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-attach-webview", (e) => { e.preventDefault(); deps.log("[sec] chặn <webview>"); });
  wc.on("select-bluetooth-device", (e, _l, cb) => { e.preventDefault(); cb(""); });
}

/**
 * Cài mọi lớp bảo vệ. Gọi MỘT lần ở mức module trong index.ts (trước `initModules()` và mọi `ipcMain.handle`, không cần đợi `ready`):
 * ipcMain được bọc ngay; session mặc định được siết khi nó được tạo (`session-created`) hoặc ngay khi `ready`.
 * Idempotent về phía ipcMain (guardIpcMain nhận biết đã bọc).
 */
export function installSecurity(deps: SecurityDeps): { ctx: TrustContext; trust: (e: unknown, channel: string) => boolean } {
  const ctx = appTrustContext(deps.dev);
  const g = guardIpcMain(ipcMain as never, { ctx, isAppWindow, log: deps.log });
  app.on("web-contents-created", (_e, wc) => guardWebContents(wc, deps, ctx));
  app.on("session-created", (ses) => hardenSession(ses, deps, ctx));
  void app.whenReady().then(() => hardenSession(session.defaultSession, deps, ctx));
  return { ctx, trust: (e, channel) => g.check(e as never, channel) };
}

export { isTrustedSender, makeSenderCheck };
