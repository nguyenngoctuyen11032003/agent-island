import { attachClickRescue } from "./click-rescue";
import { app, BrowserWindow, screen, type Display } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Settings } from "./settings";
import { contentAlignOf, normalizePrefs } from "../core/placement";
import { HIT_EXIT_PAD } from "../core/hit-zone";
import type { ShapeRect } from "../core/island-shape";
import { ShrinkLinger, type Leash } from "../core/shrink-linger";
import { secureWebPreferences } from "./security/web-prefs";
import { keepTransparent } from "./transparent-window";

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
  ignoreWanted = true; shielded = false; rendererHit = false; // cửa sổ mới (hoặc tạo lại)
  keepTransparent(win);
  win.setIgnoreMouseEvents(true, { forward: true });
  attachClickRescue(win);
  // Island hiện: không giảm tốc (hoạt ảnh mượt, nhận tin tức thì). Island ẩn (toàn màn hình...): cho Chromium giảm tốc và báo
  // document.hidden để các vòng poll ở renderer dừng (A8-08). backgroundThrottling:false cố định sẽ khiến document.hidden không bao giờ đúng.
  // Trừ khi trợ lý đang nói chuyện (Live): ẩn cửa sổ mà bị giảm tốc thì barge-in/hẹn giờ của Live chạy 1 lần/giây, hội thoại hỏng âm thầm.
  win.on("hide", () => { if (!win.isDestroyed()) win.webContents.setBackgroundThrottling(!keepAliveWhenHidden()); });
  win.on("show", () => { if (!win.isDestroyed()) { win.webContents.setBackgroundThrottling(false); settleIsland(win); } });
  return win;
}

/**
 * Xuyên chuột của island có HAI chủ: giao diện (hình dạng / con trỏ vào ra) và lá chắn của Điều khiển máy (cu/shield.ts: cú bấm của trợ lý
 * không được rơi vào chính app). Lá chắn thắng và dính: trong lúc chắn, ý muốn của giao diện chỉ được ghi lại, gỡ chắn mới áp.
 */
let ignoreWanted = true;
let shielded = false;
/** Giao diện báo con trỏ đang ở trên bong bóng/Orb (island:hit) — chỉ dùng khi không có hình dạng cửa sổ. */
let rendererHit = false;
function applyIgnore(win: BrowserWindow): void {
  if (ignoreWanted) win.setIgnoreMouseEvents(true, { forward: true }); else win.setIgnoreMouseEvents(false);
}
export function setIslandIgnore(win: BrowserWindow, ignore: boolean): void {
  ignoreWanted = ignore;
  if (!shielded && !win.isDestroyed()) applyIgnore(win);
}
export function shieldIsland(win: BrowserWindow, on: boolean): void {
  if (shielded === on) return;
  shielded = on;
  if (win.isDestroyed()) return;
  if (on) { win.setIgnoreMouseEvents(true); return; }
  applyIgnore(win);
  // Lúc chắn renderer không nhận được chuột: người dùng có thể đã đưa con trỏ lên bong bóng rồi đứng yên, không còn mousemove nào nữa. Bảo nó dò lại.
  win.webContents.send("island:retest");
}
export function noteIslandHit(hit: boolean): void { rendererHit = hit; }
/** Con trỏ của người dùng có đang nằm trên bong bóng / island không (để trợ lý đừng chạy tiếp ngay dưới tay họ). */
export function islandUnderPointer(win: BrowserWindow, p: { x: number; y: number }): boolean {
  if (win.isDestroyed() || !win.isVisible() || !(shapeOn || rendererHit)) return false;
  const b = islandHitBounds(win);
  return p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height;
}
/** Trả bàn phím về ứng dụng đang dùng: phím trợ lý gõ không được rơi vào ô nhập của island. */
export function dropKeyboard(win: BrowserWindow): void {
  if (win.isDestroyed() || !win.isFocusable()) return;
  if (win.isFocused()) win.blur();
  win.setFocusable(false);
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

/**
 * Vùng nhận chuột của island bằng hình dạng cửa sổ (setShape) thay vì bật/tắt xuyên chuột theo tin renderer.
 * Lý do: setIgnoreMouseEvents(true, {forward:true}) không đáng tin trên Windows, con trỏ vào viên thuốc đứng yên thì island không
 * bao giờ nhận chuột, cú bấm rơi xuống ứng dụng bên dưới (đo ở scratchpad/diag: bấm viên thuốc không tới renderer).
 * Ngoài vùng hình dạng, chuột xuyên qua ở mức hệ điều hành. rect = null: trả về chế độ cũ (Orb/ẩn dùng bật/tắt xuyên chuột).
 */
let shapeOn = false;
let shapeRect: ShapeRect | null = null;
/** Điểm neo con trỏ sau khi khung đổi cỡ: chỉ dùng để dò con trỏ rời, không nới hình dạng cửa sổ (không chặn cú bấm). */
const linger = new ShrinkLinger();
export function islandShapeOn(): boolean { return shapeOn; }
export function setIslandShape(win: BrowserWindow, rect: ShapeRect | null): void {
  if (win.isDestroyed()) return;
  if (!rect || !Number.isFinite(rect.left + rect.top + rect.right + rect.bottom)) {
    // Đang có hình dạng mà bỏ đi (Orb, viên thuốc xuyên chuột): trả về xuyên chuột, renderer bật lại khi con trỏ vào.
    // Chỉ lúc CHUYỂN: gọi lại khi con trỏ đang trên Orb thì không được giật quyền bắt chuột.
    // Lần báo con trỏ lúc còn hình dạng cũng hết giá trị: renderer đo lại từ đầu theo Orb, không gửi "đã rời".
    if (shapeOn) { setIslandIgnore(win, true); rendererHit = false; }
    shapeOn = false;
    shapeRect = null;
    linger.clear();
    win.setShape([{ x: 0, y: 0, width: WIN_TALL_W, height: WIN_TALL_H }]);
    return;
  }
  shapeOn = true;
  shapeRect = rect;
  setIslandIgnore(win, false);
  win.setShape([shapeBox(rect)]);
}

function shapeBox(rect: ShapeRect): { x: number; y: number; width: number; height: number } {
  // Nới rộng vài px (định luật Fitts + vùng hysteresis ở core/hit-zone); cạnh trên luôn tới mép cửa sổ.
  // Phần nới chặn cú bấm xuống ứng dụng phía sau: chỉ đủ cho vùng hysteresis và bóng đổ (~13 px).
  const pad = HIT_EXIT_PAD + 2;
  const x = Math.max(0, Math.floor(rect.left - pad));
  const right = Math.min(WIN_TALL_W, Math.ceil(rect.right + pad));
  const bottom = Math.min(WIN_TALL_H, Math.ceil(rect.bottom + pad));
  return { x, y: 0, width: Math.max(1, right - x), height: Math.max(1, bottom) };
}

/** Đặt lại vùng hình dạng đang lưu. Windows giữ vùng theo điểm vật lý: sang màn khác tỷ lệ DPI mà không đặt lại thì island bị cắt mất. */
export function reapplyIslandShape(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  win.setShape([shapeOn && shapeRect ? shapeBox(shapeRect) : { x: 0, y: 0, width: WIN_TALL_W, height: WIN_TALL_H }]);
}

let settleTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Sau mỗi lần đặt chỗ / hiện lại: giành lại "trên cùng" (ngủ, khóa, cắm dock có thể làm mất) và đặt lại vùng hình dạng, thêm một lần
 * sau 150 ms khi đổi DPI đã xong. Cửa sổ đang ẩn (toàn màn hình, island thông minh) thì giữ nguyên ẩn.
 */
export function settleIsland(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  if (win.isVisible()) { win.setAlwaysOnTop(true, "screen-saver"); win.moveTop(); }
  reapplyIslandShape(win);
  if (settleTimer !== null) clearTimeout(settleTimer);
  settleTimer = setTimeout(() => { settleTimer = null; reapplyIslandShape(win); }, 150);
}

/**
 * Vùng "con trỏ còn ở trên island" cho pointer-watch: chữ nhật island (nới HIT_EXIT_PAD, cạnh trên mở tới mép cửa sổ), không phải cả
 * cửa sổ. Ra khỏi vùng hình dạng thì renderer không còn nhận mousemove, chỉ main biết con trỏ đã đi. Orb/xuyên chuột: cả cửa sổ.
 */
export function islandHitBounds(win: BrowserWindow): { x: number; y: number; width: number; height: number } {
  const b = win.getBounds();
  if (!shapeOn || !shapeRect) return b;
  const x = Math.floor(shapeRect.left - HIT_EXIT_PAD), right = Math.ceil(shapeRect.right + HIT_EXIT_PAD);
  return { x: b.x + x, y: b.y, width: right - x, height: Math.ceil(shapeRect.bottom + HIT_EXIT_PAD) };
}

/** Renderer báo/gỡ điểm neo (core/shrink-linger.ts). Dữ liệu không đúng dạng coi như gỡ. */
export function setIslandLeash(leash: unknown): void {
  const l = leash as Partial<Leash> | null | undefined, f = l?.frame;
  const ok = !!f && [l.x, l.y, f.left, f.top, f.right, f.bottom].every((n) => Number.isFinite(n));
  linger.set(ok ? (l as Leash) : null);
}

/** pointer-watch: con trỏ (toạ độ màn hình) đã ra ngoài vùng island nhưng vẫn được điểm neo giữ lại? */
export function islandPointerHeld(win: BrowserWindow, p: { x: number; y: number }): boolean {
  if (!shapeOn) return false;
  const b = win.getBounds();
  return linger.keeps(p.x - b.x, p.y - b.y);
}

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
 * Island không nhận focus (focusable: false) nên app không phải "ứng dụng đang dùng": Windows chặn focus() thường,
 * và isFocused() vẫn có thể trả true (đo trên bản cài: Notepad giữ tiền cảnh, Cài đặt bị xếp ra sau). Vì vậy không
 * hạ "trên cùng" theo giờ hay theo isFocused(): giữ tới khi người dùng đã vào cửa sổ rồi rời đi (blur).
 * Nghe blur trễ một nhịp để không bắt nhầm lần nhả focus trong lúc đang mở.
 */
export function bringToFront(win: BrowserWindow) {
  if (win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.setAlwaysOnTop(true);
  win.show();
  win.focus();
  win.moveTop();
  setTimeout(() => releaseOnBlur(win), 250);
}

const waitingBlur = new WeakSet<BrowserWindow>();

function releaseOnBlur(win: BrowserWindow): void {
  if (win.isDestroyed() || waitingBlur.has(win)) return;
  waitingBlur.add(win);
  win.once("blur", () => { waitingBlur.delete(win); if (!win.isDestroyed()) win.setAlwaysOnTop(false); });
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
    // Nền đặc, tối: acrylic làm cửa sổ Cài đặt đổi màu (đen → xám) mỗi khi nhận/mất focus; kính chỉ áp cho island.
    backgroundColor: "#0a0a0c",
    webPreferences: secureWebPreferences({ preload: join(__dirname, "preload.js") }),
  });
  let shown = false;
  const reveal = () => { if (shown || win.isDestroyed()) return; shown = true; bringToFront(win); if (focusAfterReveal) ensureFocus(win); };
  win.once("ready-to-show", reveal);
  // Phòng khi ready-to-show không tới (trang lỗi / tải chậm): vẫn hiện cửa sổ sau 1,5 s.
  setTimeout(reveal, 1500);
  return win;
}
