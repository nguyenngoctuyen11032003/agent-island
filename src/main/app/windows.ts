import { app } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bringToFront, createSettingsWindow } from "../window";
import { alive, safeSend } from "../integrate";
import { attachRendererRecovery } from "../crash-recovery";
import { releaseLog } from "../features/release";
import { ctx, DEV } from "./context";
import { pushState } from "./snapshot";

// Các tệp trong app/ nằm sâu hơn index.ts một cấp (dist/main/main/app/): đường dẫn tương đối thêm một "../".
export const rendererUrl = (page: string) => (DEV ? `http://localhost:5173/${page}` : pathToFileURL(join(__dirname, "../../../renderer", page)).href);
export const hookJsSource = () => (app.isPackaged ? join(process.resourcesPath, "hook", "hook.js") : join(__dirname, "../../../../hook/hook.js"));

export function openSettings(hash = "") {
  // Đang mở: đưa lên trước (kể cả khi bị thu nhỏ / nằm sau cửa sổ khác) và chuyển trang nếu cần.
  if (ctx.settingsWin && !ctx.settingsWin.isDestroyed()) {
    if (hash) ctx.settingsWin.webContents.send("settings:route", hash);
    bringToFront(ctx.settingsWin);
    return;
  }
  const win = createSettingsWindow(ctx.settings);
  ctx.settingsWin = win;
  win.on("closed", () => { if (ctx.settingsWin === win) ctx.settingsWin = null; if (Object.keys(ctx.glassPreview).length) { ctx.glassPreview = {}; pushState(); } });
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error(`Không tải được trang Cài đặt (${code} ${desc}): ${url}`);
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="font:14px system-ui;background:#0a0a0c;color:#eee;padding:24px">Không tải được trang Cài đặt (${code} ${desc}).<br><small>${url}</small></body>`)}`);
  });
  attachRendererRecovery(win.webContents, { name: "settings", log: releaseLog() });
  void win.loadURL(rendererUrl("settings.html") + hash);
}

/** Island không nhận bàn phím (không cướp focus); chỉ nhận khi bạn gõ vào ô nhập. */
export function keyboard(take: boolean) {
  if (!alive(ctx.island)) return;
  ctx.island.setFocusable(take);
  if (take) ctx.island.focus();
}

export function openAssistant() {
  keyboard(true);
  safeSend(ctx.island, "open-tab", "assistant");
}

export function openLive() {
  safeSend(ctx.island, "open-tab", "live");
}

export function openVoice() {
  safeSend(ctx.island, "open-tab", "voice");
}
