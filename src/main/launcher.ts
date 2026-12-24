import { BrowserWindow, screen, shell } from "electron";
import { sysClip } from "./clip-api";
import { secureWebPreferences } from "./security/web-prefs";
import { join } from "node:path";
import { calculate, formatNumber, kindOfExt, looksLikeMath, parseAgent, parseKind, parseTimer, parseWeb, searchUrl, KIND_EXT } from "../core/launcher";
import { searchEntries, type Entry, type LauncherIndex } from "./launcher-index";
import { keepTransparent } from "./transparent-window";

export type LauncherAction =
  | { t: "open"; path: string }
  | { t: "copy"; text: string }
  | { t: "timer"; minutes: number; label: string }
  | { t: "agent"; agent: "claude" | "codex"; task: string }
  | { t: "web"; url: string };

export interface LauncherItem { id: number; kind: "app" | "file" | "calc" | "timer" | "agent" | "web"; title: string; sub: string; ext?: string }
export interface Built { items: LauncherItem[]; actions: LauncherAction[] }

export interface BuildDeps {
  apps: Entry[];
  files: Entry[];
  focusMinutes: number;
  vi: boolean;
}

const tail = (p: string) => p.split(/[\\/]/).slice(-3, -1).join("\\") || p;

/** Dựng danh sách kết quả cho một câu gõ. Hành động nằm ở main (renderer chỉ gửi số thứ tự) nên không thể bảo main mở đường dẫn tùy ý. */
export function buildResults(query: string, d: BuildDeps): Built {
  const q = query.trim();
  const items: LauncherItem[] = [];
  const actions: LauncherAction[] = [];
  const add = (item: Omit<LauncherItem, "id">, action: LauncherAction) => { items.push({ ...item, id: items.length }); actions.push(action); };
  if (!q) return { items, actions };
  const vi = d.vi;

  if (looksLikeMath(q)) {
    const v = calculate(q);
    if (v !== null) add({ kind: "calc", title: `= ${formatNumber(v)}`, sub: vi ? "Enter để chép kết quả" : "Enter to copy the result" }, { t: "copy", text: formatNumber(v) });
  }
  const timer = parseTimer(q, d.focusMinutes);
  if (timer) add({ kind: "timer", title: vi ? `Hẹn giờ ${timer.label}` : `Timer ${timer.label}`, sub: vi ? "Đếm ngược hiện trên island" : "Countdown shows on the island" }, { t: "timer", minutes: timer.minutes, label: timer.label });
  const agent = parseAgent(q);
  if (agent) add({ kind: "agent", title: `${agent.agent === "claude" ? "Claude" : "Codex"}: ${agent.task}`, sub: vi ? "Mở terminal mới và giao việc" : "Open a new terminal with this task" }, { t: "agent", ...agent });
  const web = parseWeb(q);
  if (web) add({ kind: "web", title: vi ? `Tìm trên web: ${web}` : `Search the web: ${web}`, sub: "DuckDuckGo" }, { t: "web", url: searchUrl(web) });

  if (!web) {
    const kind = parseKind(q);
    if (kind) {
      const exts = new Set(KIND_EXT[kind.kind]);
      for (const e of searchEntries(d.files, kind.rest, { limit: 10 }, exts)) add({ kind: "file", title: e.name, sub: tail(e.path), ext: e.ext }, { t: "open", path: e.path });
    } else {
      for (const e of searchEntries(d.apps, q, { limit: 5 })) add({ kind: "app", title: e.name, sub: vi ? "Ứng dụng" : "Application" }, { t: "open", path: e.path });
      for (const e of searchEntries(d.files, q, { limit: 7 })) add({ kind: "file", title: e.name, sub: tail(e.path), ext: kindOfExt(e.ext) ? e.ext : undefined }, { t: "open", path: e.path });
    }
    if (!agent) add({ kind: "web", title: vi ? `Tìm “${q}” trên web` : `Search the web for “${q}”`, sub: "DuckDuckGo" }, { t: "web", url: searchUrl(q) });
  }
  return { items, actions };
}

/* ---------------------------------------------------------------- Cửa sổ */

/**
 * Mục tiêu mở < 150 ms (LAUNCHER_OPEN_BUDGET_MS). Cách làm:
 *  - TẠO SẴN cửa sổ ẩn lúc rảnh (prewarmLauncher, gọi sau khi app sẵn sàng): renderer tải và dựng xong trước khi người dùng bấm phím.
 *  - Bấm phím chỉ còn: đặt vị trí + show + focus + gửi "launcher:reset" (không dựng lại, không tải lại).
 *  - Lần bấm đầu khi chưa prewarm (lạnh): tạo cửa sổ và hiện ở `ready-to-show` (khung đầu tiên đã vẽ), không chờ did-finish-load.
 * Đo: openStats() trả thời gian từ lúc gọi toggleLauncher đến lúc cửa sổ hiện (ms) của lần mở gần nhất.
 */
let win: BrowserWindow | null = null;
let last: Built = { items: [], actions: [] };
let lastUrl = "";
let showListener: (() => void) | null = null;
let hideListener: (() => void) | null = null;
const stats = { cold: 0, warm: 0, lastMs: 0, lastCold: false, opens: 0 };
const WIN_W = 660;
const WIN_H = 720;

export function launcherVisible() { return !!win && !win.isDestroyed() && win.isVisible(); }
/** Cửa sổ đã được tạo sẵn (ẩn hoặc hiện)? */
export function launcherCreated() { return !!win && !win.isDestroyed(); }
export function openStats() { return { ...stats }; }
/** Gọi mỗi khi launcher vừa hiện / vừa ẩn (feature `lnc` dùng để làm nóng nguồn và quên kết quả cũ). */
export function setLauncherListeners(onShow: (() => void) | null, onHide: (() => void) | null = null) { showListener = onShow; hideListener = onHide; }

function create(rendererUrl: string): BrowserWindow {
  const w = new BrowserWindow({
    width: WIN_W, height: WIN_H, show: false, frame: false, transparent: true, resizable: false, movable: false, skipTaskbar: true,
    alwaysOnTop: true, fullscreenable: false, hasShadow: false, backgroundColor: "#00000000", title: "Agent Island — Launcher",
    webPreferences: secureWebPreferences({ preload: join(__dirname, "preload.js") }),
  });
  w.setAlwaysOnTop(true, "screen-saver");
  keepTransparent(w);
  w.on("blur", () => { if (!w.isDestroyed() && w.isVisible() && !w.webContents.isDevToolsOpened()) w.hide(); });
  w.on("hide", () => { if (win === w) { last = { items: [], actions: [] }; try { hideListener?.(); } catch { /* bỏ qua */ } } });
  w.on("closed", () => { if (win === w) win = null; });
  w.webContents.on("render-process-gone", () => { if (!w.isDestroyed()) w.destroy(); });
  lastUrl = rendererUrl;
  void w.loadURL(rendererUrl);
  return w;
}

let quitting = false;
/** Gọi ở before-quit. Cửa sổ tạo ra giữa lúc Electron đang đóng cửa sổ để thoát sẽ không được đóng theo → app không bao giờ thoát. */
export function blockPrewarm() { quitting = true; }

/** Tạo sẵn cửa sổ ẩn (idempotent). Không hiện, không lấy focus. */
export function prewarmLauncher(rendererUrl: string) {
  if (quitting || launcherCreated()) return;
  win = create(rendererUrl);
}

/** Hủy cửa sổ tạo sẵn (khi Launcher bị tắt trong Cài đặt) để trả RAM. */
export function destroyLauncher() {
  const w = win;
  win = null;
  if (w && !w.isDestroyed()) w.destroy();
}

/** Vị trí + kích thước theo vùng làm việc: giữa ngang, cách đỉnh 20%, không tràn đáy (màn hình thấp thì thu chiều cao). */
export function launcherBounds(a: { x: number; y: number; width: number; height: number }) {
  const height = Math.min(WIN_H, a.height);
  return { x: Math.round(a.x + (a.width - WIN_W) / 2), y: Math.round(a.y + Math.min(a.height * 0.2, a.height - height)), width: WIN_W, height };
}

function place(w: BrowserWindow) {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  w.setBounds(launcherBounds(d.workArea));
}

export function toggleLauncher(rendererUrl: string, prefill?: string) {
  if (launcherVisible()) return void win!.hide();
  const t0 = performance.now();
  const cold = !launcherCreated();
  if (cold) win = create(rendererUrl);
  const w = win!;
  place(w);
  last = { items: [], actions: [] };
  let done = false;
  const show = () => {
    if (done || w.isDestroyed()) return;
    done = true;
    w.show(); w.focus(); w.webContents.send("launcher:reset");
    if (prefill) w.webContents.send("lnc:prefill", prefill);
    const ms = performance.now() - t0;
    stats.lastMs = Math.round(ms * 10) / 10; stats.lastCold = cold; stats.opens++;
    if (cold) stats.cold = stats.lastMs; else stats.warm = stats.lastMs;
    try { showListener?.(); } catch { /* bỏ qua */ }
  };
  if (!cold && !w.webContents.isLoading()) show();
  else { w.once("ready-to-show", show); w.webContents.once("did-finish-load", show); }
}

/** Điền sẵn chữ vào ô nhập của launcher đang hiện (renderer nghe `lnc:prefill`). */
export function prefillLauncher(text: string) { if (win && !win.isDestroyed()) win.webContents.send("lnc:prefill", text); }

export function hideLauncher() { if (win && !win.isDestroyed()) win.hide(); }
/** Địa chỉ trang đã dùng để tạo cửa sổ (để nơi khác tạo lại đúng trang). */
export function launcherUrl() { return lastUrl; }

export function setLast(b: Built) { last = b; }

export interface RunDeps {
  startTimer(minutes: number, label: string): boolean;
  startAgent(agent: "claude" | "codex", task: string): Promise<{ ok: boolean; message: string }>;
}

/** Chạy kết quả thứ `id`; `alt` = hiện trong thư mục thay vì mở. */
export async function runItem(id: number, alt: boolean, deps: RunDeps): Promise<{ ok: boolean; message: string }> {
  const a = last.actions[id];
  if (!a) return { ok: false, message: "Kết quả đã cũ." };
  switch (a.t) {
    case "open": {
      if (alt) { shell.showItemInFolder(a.path); return { ok: true, message: "" }; }
      const err = await shell.openPath(a.path);
      return err ? { ok: false, message: err } : { ok: true, message: "" };
    }
    case "copy": sysClip.writeText(a.text); return { ok: true, message: "" };
    case "timer": return deps.startTimer(a.minutes, a.label) ? { ok: true, message: "" } : { ok: false, message: "Module Hẹn giờ đang tắt." };
    case "agent": return deps.startAgent(a.agent, a.task);
    case "web": void shell.openExternal(a.url); return { ok: true, message: "" };
  }
}
