import { shell, type Session, type WebContents } from "electron";
import type { FeatureContext } from "../ipc-registry";
import { controlsService, offState, setControlsEmitter } from "../modules/controls";
import { fragmentOf } from "../settings-fragments";
import controlsFragment from "../settings-fragments/controls";

/**
 * Feature "controls" (Agent E). Kênh:
 *  - controls:state            → ControlsState hiện tại (module tắt → mọi phần "module-off").
 *  - controls:watch(on:boolean)→ renderer gọi mỗi ~3 s khi tab mở (lease 6 s); false khi rời tab. Trả true nếu module chạy.
 *  - controls:cmd(cmd)         → CommandResult; cmd được kiểm tra kỹ ở validateCommand (modules/controls.ts).
 *  - controls:config           → cài đặt đã kiểm tra (mirrorFlip, wifiScan, appVolumes) cho island (snapshot không mang features).
 *  - controls:open-settings(p) → mở trang Cài đặt Windows tương ứng; p chỉ nhận "wifi" | "bluetooth" | "sound" (whitelist URI).
 *  - sự kiện controls:state    → mỗi khi trạng thái đổi (chỉ khi đang watch hoặc sau một lệnh).
 * Tiền tố mirror: được cấp nhưng Mirror chạy hoàn toàn trong renderer (getUserMedia), không cần kênh.
 */
export function register(ctx: FeatureContext): void {
  setControlsEmitter((s) => ctx.send("controls:state", s));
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
