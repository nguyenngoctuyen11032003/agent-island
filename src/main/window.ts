import { app, BrowserWindow, screen, type Display } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Settings } from "./settings";
import { contentAlignOf, normalizePrefs } from "../core/placement";
import { secureWebPreferences } from "./security/web-prefs";

export const WIN_W = 560;
export const WIN_H = 500;

export interface Layout {
  /** Khoảng cách tới mép trên (Windows: 8 px; Mac có tai thỏ: 0). */
  marginTop: number;
  /** Bo đủ 4 góc (không dính mép trên). */
  floating: boolean;
  /** Bề rộng tai thỏ cần tràn qua (0 nếu không có). */
  notchWidth: number;
  /** Căn lề island trong cửa sổ theo Cài đặt vị trí (A1-05). */
  contentAlign: "start" | "center" | "end";
}

/**
 * Icon cửa sổ khi chạy từ mã nguồn: nếu không đặt, Windows lấy icon của electron.exe (logo Electron).
 * Bản đã đóng gói dùng icon nhúng trong Agent Island.exe nên không cần. ICO trên Windows để thanh tiêu đề lấy đúng lớp 16/32 px.
 */
function devWindowIcon(): { icon?: string } {
  if (app.isPackaged) return {};
  const file = join(__dirname, "../../../build", process.platform === "win32" ? "icon.ico" : "icon.png");
  return existsSync(file) ? { icon: file } : {};
}

export function pickDisplay(s: Settings): Display {
  if (s.display === "cursor") return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  if (typeof s.display === "number") return screen.getAllDisplays().find((d) => d.id === s.display) ?? screen.getPrimaryDisplay();
  return screen.getPrimaryDisplay();
}

/**
 * Mac có tai thỏ: vùng bị menu bar/tai thỏ chiếm (workArea.y - bounds.y) > ~30 px.
 * TODO: chưa kiểm chứng trên Mac thật; chỉnh bằng notchOffset trong Cài đặt.
 */
export function layoutFor(d: Display, s: Settings): Layout {
  const ui = (s.features as Record<string, Record<string, unknown> | undefined> | undefined)?.ui;
  const contentAlign = contentAlignOf(normalizePrefs(ui?.placement).align);
  if (process.platform === "darwin") {
    const top = d.workArea.y - d.bounds.y;
    const notch = top > 30;
    return { marginTop: 0, floating: false, notchWidth: notch ? 200 + s.notchOffset : 0, contentAlign };
  }
  return { marginTop: 8, floating: true, notchWidth: 0, contentAlign };
}

export function createIslandWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: WIN_TALL_W,
    height: WIN_H,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    focusable: false, // không cướp focus bàn phím của ứng dụng khác
    hasShadow: false,
    alwaysOnTop: true,
    fullscreenable: false,
    backgroundColor: "#00000000",
    webPreferences: secureWebPreferences({ preload: join(__dirname, "preload.js"), backgroundThrottling: false }),
  });
  win.setAlwaysOnTop(true, "screen-saver");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  // Island hiện: không giảm tốc (hoạt ảnh mượt, nhận tin tức thì). Island ẩn (toàn màn hình...): cho Chromium giảm tốc và báo
  // document.hidden để các vòng poll ở renderer dừng (A8-08). backgroundThrottling:false cố định sẽ khiến document.hidden không bao giờ đúng.
  // Trừ khi trợ lý đang nói chuyện (Live): ẩn cửa sổ mà bị giảm tốc thì barge-in/hẹn giờ của Live chạy 1 lần/giây, hội thoại hỏng âm thầm.
  win.on("hide", () => { if (!win.isDestroyed()) win.webContents.setBackgroundThrottling(!keepAliveWhenHidden()); });
  win.on("show", () => { if (!win.isDestroyed()) win.webContents.setBackgroundThrottling(false); });
  return win;
}

let keepAliveWhenHidden: () => boolean = () => false;
/** Đặt hàm cho biết có hoạt động đang chạy trong renderer island mà không được giảm tốc khi cửa sổ bị ẩn (Live). */
export function setKeepAliveWhenHidden(f: () => boolean): void { keepAliveWhenHidden = f; }

/**
 * Cửa sổ island luôn có cỡ đủ cho khung trợ lý mở rộng: phần trống trong suốt và cho bấm xuyên, nên không tốn gì,
 * mà bật/tắt mở rộng không phải đổi cỡ cửa sổ (đổi cỡ cửa sổ trong suốt trên Windows gây giật/nháy).
 */
export const WIN_TALL_W = 660;
export const WIN_TALL_H = 820;

/** Giữ để tương thích: cỡ cửa sổ không đổi theo tab nữa. */
export function setIslandTall(_win: BrowserWindow, _s: Settings, _on: boolean): boolean { return false; }

export function positionWindow(win: BrowserWindow, s: Settings) {
  const d = pickDisplay(s);
  const w = WIN_TALL_W;
  // Thanh tác vụ ở mép trên: đặt island dưới nó (workArea.y), không đè lên (A1-06). Mac giữ phủ menu bar/tai thỏ.
  const y = process.platform === "darwin" ? d.bounds.y : Math.max(d.bounds.y, d.workArea.y);
  const h = Math.max(WIN_H, Math.min(WIN_TALL_H, d.workArea.y + d.workArea.height - y - 16));
  const x = Math.round(d.bounds.x + (d.bounds.width - w) / 2);
  win.setBounds({ x, y, width: w, height: h });
}

/**
 * Đưa cửa sổ lên trước mặt người dùng một cách chắc chắn.
 * Island không nhận focus (focusable: false) nên app không phải "ứng dụng đang dùng":
 * Windows chặn focus() thường. Khôi phục nếu thu nhỏ, hiện, rồi nâng tạm lên trên cùng.
 */
export function bringToFront(win: BrowserWindow) {
  if (win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.setAlwaysOnTop(true);
  win.show();
  win.focus();
  win.moveTop();
  setTimeout(() => { if (!win.isDestroyed()) win.setAlwaysOnTop(false); }, 250);
}

/**
 * Windows hay từ chối focus() với tiến trình không phải "ứng dụng đang dùng" (vừa chạy từ trình cài, từ khởi động cùng Windows…).
 * Cửa sổ quan trọng (Hướng dẫn lần đầu): sau bringToFront, nếu vẫn chưa có focus thì thử lại vài lần, lần cuối dùng thu nhỏ rồi khôi phục
 * (cách chuẩn để Windows đưa cửa sổ lên trước); không được thì nhấp nháy nút thanh tác vụ để người dùng thấy.
 */
export function ensureFocus(win: BrowserWindow, delays: readonly number[] = [250, 700, 1500]): void {
  delays.forEach((ms, i) => setTimeout(() => {
    if (win.isDestroyed() || win.isFocused()) return;
    if (i < delays.length - 1) { win.show(); win.focus(); return; }
    try { win.minimize(); win.restore(); win.focus(); } catch { /* bỏ qua */ }
    if (!win.isDestroyed() && !win.isFocused()) win.flashFrame(true);
  }, ms));
}

export function createSettingsWindow(s: Settings, focusAfterReveal = false): BrowserWindow {
  const d = pickDisplay(s);
  // Cỡ theo màn hình; đặt thấp hơn vùng island (≈72 px) để thanh tiêu đề không bị che, và không bao giờ cao hơn màn hình.
  const top = 72;
  const w = Math.min(900, Math.max(640, d.workArea.width - 120));
  const h = Math.min(640, Math.max(440, d.workArea.height - top - 24));
  const win = new BrowserWindow({
    width: w,
    height: h,
    minWidth: 640,
    minHeight: 440,
    x: Math.round(d.workArea.x + (d.workArea.width - w) / 2),
    y: d.workArea.y + top,
    title: "Agent Island",
    ...devWindowIcon(),
    autoHideMenuBar: true,
    show: false,
    // Liquid Glass: Windows 11 vẽ nền acrylic thật (mờ hình nền phía sau); trang dùng nền bán trong suốt.
    backgroundColor: s.glass && process.platform === "win32" ? "#00000000" : "#0a0a0c",
    ...(s.glass && process.platform === "win32" ? { backgroundMaterial: "acrylic" as const } : {}),
    webPreferences: secureWebPreferences({ preload: join(__dirname, "preload.js") }),
  });
  let shown = false;
  const reveal = () => { if (shown || win.isDestroyed()) return; shown = true; bringToFront(win); if (focusAfterReveal) ensureFocus(win); };
  win.once("ready-to-show", reveal);
  // Phòng khi ready-to-show không tới (trang lỗi / tải chậm): vẫn hiện cửa sổ sau 1,5 s.
  setTimeout(reveal, 1500);
  return win;
}
