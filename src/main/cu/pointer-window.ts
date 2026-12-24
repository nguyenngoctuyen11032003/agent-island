/**
 * Cửa sổ của DẤU CHỈ VỊ TRÍ: nhỏ, trong suốt, luôn trên cùng, không nhận tiêu điểm, chuột và UI Automation nhìn XUYÊN qua (WS_EX_TRANSPARENT: cú bấm và phép dò
 * "có gì dưới điểm sắp bấm" của người gác vẫn thấy đúng ứng dụng đích), không lọt vào ảnh chụp của trợ lý. Vòng đời và chuyển động: pointer.ts.
 */
import { BrowserWindow, nativeTheme, screen, systemPreferences } from "electron";
import { release } from "node:os";
import { arrowShape, type PointerView } from "../../core/cu";
import { secureWebPreferences } from "../security/web-prefs";
import { displayMaps } from "./display-maps";
import { hidesFromCapture } from "./pointer-build";
import { createPointerPort, type PointerEnv, type PointerPort, type PointerWin } from "./pointer";

export interface PointerLook { lang: "vi" | "en"; scheme: "system" | "dark" | "light"; motion: "system" | "reduced" | "full"; textScale: number }

export function createPointerWindowPort(o: { url: string; preload: string; enabled(): boolean; look(): PointerLook }): PointerPort {
  const create = (size: { width: number; height: number }): PointerWin | null => {
    if (!hidesFromCapture(release())) return null;
    let loaded = false, last: PointerView | null = null;
    const w = new BrowserWindow({
      ...size, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, skipTaskbar: true, alwaysOnTop: true, fullscreenable: false,
      hasShadow: false, focusable: false, backgroundColor: "#00000000", title: "Agent Island — Assistant pointer", webPreferences: secureWebPreferences({ preload: o.preload, backgroundThrottling: false }),
    });
    w.setAlwaysOnTop(true, "screen-saver");
    w.setIgnoreMouseEvents(true);
    w.setContentProtection(true);
    if (!w.isContentProtected()) { w.destroy(); return null; }
    // Chỉ còn đúng mũi tên trên màn hình (điểm nóng ở tâm cửa sổ); đổi cỡ thì cắt lại.
    let shaped = "";
    const clip = (s: { width: number; height: number }): void => {
      const key = `${s.width}x${s.height}`;
      if (key === shaped) return;
      shaped = key;
      w.setShape(arrowShape(s.width / 2, s.height / 2));
    };
    clip(size);
    const push = (): void => { if (loaded && last && !w.isDestroyed()) w.webContents.send("cu:pointer", last); };
    w.webContents.on("did-finish-load", () => { loaded = true; push(); });
    w.webContents.on("render-process-gone", () => { if (!w.isDestroyed()) w.destroy(); });
    void w.loadURL(o.url).catch(() => { /* cửa sổ bị hủy giữa chừng */ });
    return {
      alive: () => !w.isDestroyed(), destroy: () => w.destroy(), hide: () => w.hide(), bounds: (r) => { w.setBounds(r); clip(r); },
      show: () => { w.setAlwaysOnTop(true, "screen-saver"); w.showInactive(); },
      send: (v) => { last = v; push(); },
    };
  };
  const env: PointerEnv = {
    enabled: o.enabled, create, displays: displayMaps, cursor: () => screen.getCursorScreenPoint(), now: () => performance.now(),
    look: () => {
      const l = o.look();
      return { lang: l.lang, motion: l.motion, textScale: l.textScale, scheme: l.scheme === "system" ? (nativeTheme.shouldUseDarkColors ? "dark" : "light") : l.scheme, still: l.motion === "reduced" || (l.motion === "system" && systemPreferences.getAnimationSettings().prefersReducedMotion) };
    },
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
  };
  return createPointerPort(env);
}
