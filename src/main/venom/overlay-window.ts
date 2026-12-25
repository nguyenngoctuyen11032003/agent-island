/**
 * Cửa sổ phủ của hiệu ứng Venom: trong suốt, không nhận tiêu điểm, chuột xuyên hẳn qua (không chuyển tiếp), chỉ vẽ sợi.
 * Vòng đời và theo dõi chuột: controller.ts.
 */
import { BrowserWindow } from "electron";
import type { VenomScene } from "../../core/venom-scene";
import { secureWebPreferences } from "../security/web-prefs";
import { keepTransparent } from "../transparent-window";
import type { VenomWin } from "./controller";

export function createVenomWindow(o: { url: string; preload: string; below: () => BrowserWindow | null; stack: "below" | "above" }): VenomWin | null {
  let loaded = false, last: VenomScene | null = null, at: { x: number; y: number } | null = null;
  const w = new BrowserWindow({
    width: 8, height: 8, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, fullscreenable: false,
    hasShadow: false, focusable: false, backgroundColor: "#00000000", title: "Agent Island — Venom overlay", webPreferences: secureWebPreferences({ preload: o.preload, backgroundThrottling: false }),
  });
  w.setAlwaysOnTop(true, "screen-saver");
  w.setIgnoreMouseEvents(true);
  keepTransparent(w);
  const push = (): void => { if (loaded && last && !w.isDestroyed()) w.webContents.send("venom:scene", last); };
  // chuột đứng yên chỉ được gửi một lần: giữ lại để gửi nốt khi trang tải xong
  w.webContents.on("did-finish-load", () => { loaded = true; push(); if (at && !w.isDestroyed()) w.webContents.send("venom:cursor", at); });
  w.webContents.on("render-process-gone", () => { if (!w.isDestroyed()) w.destroy(); });
  void w.loadURL(o.url).catch(() => { /* cửa sổ bị hủy giữa chừng */ });
  return {
    alive: () => !w.isDestroyed(),
    destroy: () => w.destroy(),
    hide: () => w.hide(),
    bounds: (r) => w.setBounds(r),
    show: () => {
      w.setAlwaysOnTop(true, "screen-saver");
      w.showInactive();
      // cùng mức luôn-nổi: đưa đảo lên trên để thân che gốc sợi (đã đo ở NOTES/venom-measure.md)
      if (o.stack === "below") o.below()?.moveTop();
    },
    scene: (s) => { last = s; push(); },
    cursor: (p) => { at = p; if (loaded && !w.isDestroyed()) w.webContents.send("venom:cursor", p); },
  };
}
