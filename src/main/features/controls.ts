import { BrowserWindow, shell, type Session, type WebContents } from "electron";
import type { FeatureContext } from "../ipc-registry";
import { controlsService, offState, setControlsEmitter } from "../modules/controls";
import { createCaptureGuard, RECORD_MAX_MS, SHOT_MAX_MS, type CaptureGuard } from "../modules/controls-win/capture-guard";
import type { CaptureMode, CommandResult } from "../modules/controls-win/types";
import { fragmentOf } from "../settings-fragments";
import controlsFragment from "../settings-fragments/controls";

/**
 * Feature "controls" (Agent E). Kênh:
 *  - controls:state            → ControlsState hiện tại (module tắt → mọi phần "module-off").
 *  - controls:watch(on:boolean)→ renderer gọi mỗi ~3 s khi tab mở (lease 6 s); false khi rời tab. Trả true nếu module chạy.
 *  - controls:cmd(cmd)         → CommandResult; cmd được kiểm tra kỹ ở validateCommand (modules/controls.ts).
 *  - controls:config           → cài đặt đã kiểm tra (mirrorFlip, wifiScan, appVolumes) cho island (snapshot không mang features).
 *  - controls:open-settings(p) → mở trang Cài đặt Windows tương ứng; p chỉ nhận "wifi" | "bluetooth" | "sound" (whitelist URI).
 *  - controls:capture(mode)    → "shot" | "record": mở Snipping Tool (chụp vùng / quay màn hình) và GIỮ island ẩn khỏi ảnh/video
 *                                suốt phiên (setContentProtection tạm thời, trả về cài đặt hideFromCapture khi xong), rồi thu gọn island.
 *  - sự kiện controls:state    → mỗi khi trạng thái đổi (chỉ khi đang watch hoặc sau một lệnh).
 * Tiền tố mirror: được cấp nhưng Mirror chạy hoàn toàn trong renderer (getUserMedia), không cần kênh.
 */
export function register(ctx: FeatureContext): void {
  setControlsEmitter((s) => ctx.send("controls:state", s));
  const guard = makeCaptureGuard(ctx);
  ctx.handle("controls:capture", (e, mode) => startCapture(guard, e.sender, mode));
  ctx.handle("controls:state", () => controlsService()?.state() ?? offState("module-off"));
  ctx.handle("controls:watch", (_e, on) => {
    const s = controlsService();
    if (!s || typeof on !== "boolean") return false;
    s.watch(on);
    return true;
  });
  ctx.handle("controls:cmd", (_e, cmd) => controlsService()?.command(cmd) ?? Promise.resolve({ ok: false, reason: "module-off" }));
  ctx.handle("controls:config", () => fragmentOf(ctx.settings(), controlsFragment));
  ctx.handle("controls:open-settings", async (_e, page) => {
    const uri = settingsUri(page);
    if (!uri) return false;
    await shell.openExternal(uri);
    return true;
  });
}

/** Cửa sổ island hiện tại đang được CaptureGuard giữ (null khi không có phiên). */
let guardedWindow: BrowserWindow | null = null;
/** Có phiên chụp/quay do ô Điều khiển nhanh mở đang giữ island ẩn khỏi ảnh? (cho ux-smart-core: nên HOẶC với quy tắc của mình). */
export function captureGuardActive(): boolean { return guardedProtected; }
let guardedProtected = false;
/** Bên khác (Island thông minh) đăng ký để gộp lại bảo vệ chụp sau khi guard đổi trạng thái, tránh hai bên ghi đè nhau. */
const guardListeners = new Set<() => void>();
export function onCaptureGuardChange(fn: () => void): void { guardListeners.add(fn); }

function makeCaptureGuard(ctx: FeatureContext): CaptureGuard {
  const guard = createCaptureGuard({
    protect(on) {
      guardedProtected = on;
      const w = guardedWindow;
      // Trả về giá trị của người dùng khi xong; đang giữ thì luôn bật.
      if (w && !w.isDestroyed()) w.setContentProtection(on || ctx.settings().hideFromCapture === true);
      if (!on) guardedWindow = null;
      for (const fn of guardListeners) { try { fn(); } catch { /* bên nghe lỗi không được làm hỏng guard */ } }
    },
    poll: async () => controlsService()?.captureActive() ?? null,
  });
  // Module controls tắt giữa phiên: dừng dò và trả bảo vệ về cài đặt.
  ctx.onSettings((next, prev) => { if (next.modules.controls !== true && prev.modules.controls === true) guard.dispose(); });
  return guard;
}

/** "shot" | "record" là hai giá trị duy nhất; sai → invalid. */
export async function startCapture(guard: CaptureGuard, sender: WebContents, mode: unknown, windowOf: (wc: WebContents) => BrowserWindow | null = (wc) => BrowserWindow.fromWebContents(wc)): Promise<CommandResult> {
  if (mode !== "shot" && mode !== "record") return { ok: false, reason: "invalid" };
  const svc = controlsService();
  if (!svc) return { ok: false, reason: "module-off" };
  const win = windowOf(sender);
  guardedWindow = win && !win.isDestroyed() ? win : null;
  guard.begin(mode === "record" ? RECORD_MAX_MS : SHOT_MAX_MS);
  const r = await svc.command({ type: "capture", mode: mode as CaptureMode });
  if (!r.ok) { guard.end(); return r; }
  // Lớp phủ đã hiện: thu gọn island để không che vùng người dùng sắp chọn.
  try { if (!sender.isDestroyed()) sender.send("collapse", "capture"); } catch { /* cửa sổ đã đóng */ }
  return r;
}

/** Chỉ các URI ms-settings cố định; không bao giờ mở chuỗi do renderer gửi. */
export function settingsUri(page: unknown): string | null {
  return page === "wifi" ? "ms-settings:network-wifi" : page === "bluetooth" ? "ms-settings:bluetooth" : page === "sound" ? "ms-settings:sound" : null;
}

/**
 * Quyết định quyền cho cửa sổ island: media (getUserMedia) và ghi clipboard của nút Sao chép. Giữ hành vi cũ cho micro (giọng nói, barge-in) của cửa sổ island;
 * camera (video) chỉ khi module controls đang bật. Chỉ cửa sổ island được dùng media.
 */
export function allowMedia(o: { permission: string; isIsland: boolean; mediaTypes: readonly string[] | undefined; controlsOn: boolean }): boolean {
  if (!o.isIsland) return false;
  // Nút Sao chép (navigator.clipboard.writeText) cần quyền ghi văn bản đã lọc; đọc clipboard (clipboard-read) vẫn bị từ chối.
  if (o.permission === "clipboard-sanitized-write") return true;
  if (o.permission !== "media") return false;
  if (o.mediaTypes?.includes("video") && !o.controlsOn) return false;
  return true;
}

/**
 * Cho người tích hợp: thay 2 dòng setPermission*Handler trong src/main/index.ts bằng
 *   configureMediaPermissions(session.defaultSession, isIsland, () => settings.modules.controls === true);
 */
export function configureMediaPermissions(ses: Session, isIsland: (wc: WebContents | null) => boolean, controlsOn: () => boolean): void {
  ses.setPermissionRequestHandler((wc, permission, cb, details) => {
    const types = "mediaTypes" in details ? (details.mediaTypes as string[] | undefined) : undefined;
    cb(allowMedia({ permission, isIsland: isIsland(wc), mediaTypes: types, controlsOn: controlsOn() }));
  });
  ses.setPermissionCheckHandler((wc, permission, _origin, details) => {
    const t = (details as { mediaType?: string }).mediaType;
    return allowMedia({ permission, isIsland: isIsland(wc), mediaTypes: t ? [t] : undefined, controlsOn: controlsOn() });
  });
}
