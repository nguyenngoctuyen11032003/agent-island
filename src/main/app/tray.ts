import { app, Menu, nativeImage } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { saveSettings } from "../settings";
import { safeSend } from "../integrate";
import { boardTooltip } from "../../core/agent-board";
import { TRAY_TEXT, trayTip } from "../../core/tray-text";
import { ctx, dnd, manualDnd, modOn, store } from "./context";
import { agentBoard, pushState } from "./snapshot";
import { getInbox } from "../modules/inbox";
import { openAssistant, openLive, openSettings } from "./windows";

// Tệp này nằm sâu hơn index.ts một cấp (dist/main/main/app/): đường dẫn tương đối tới build/ thêm một "../".
const trayIconFile = () => (app.isPackaged ? join(process.resourcesPath, "tray", "tray.png") : join(__dirname, "../../../../build/tray/tray.png"));

export function createTrayIcon() {
  // Windows/Linux: logo thương hiệu (sinh bằng npm run icon). macOS cần ảnh template đơn sắc nên giữ viên thuốc vẽ tay.
  if (process.platform !== "darwin") {
    const file = trayIconFile();
    if (existsSync(file)) { const img = nativeImage.createFromPath(file); if (!img.isEmpty()) return img; }
  }
  // Dự phòng: viên thuốc + chấm xanh, vẽ trực tiếp (BGRA) để không cần file ảnh.
  const w = 32, h = 32, buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const inPill = y >= 9 && y < 23 && x >= 3 && x < 29 && !((x < 10 || x > 22) && (x < 10 ? (x - 10) ** 2 + (y - 16) ** 2 > 49 : (x - 22) ** 2 + (y - 16) ** 2 > 49));
    const dot = (x - 21) ** 2 + (y - 16) ** 2 <= 16;
    if (dot) { buf[i] = 0x7a; buf[i + 1] = 0xd3; buf[i + 2] = 0x4a; buf[i + 3] = 255; }
    else if (inPill) { buf[i] = buf[i + 1] = buf[i + 2] = process.platform === "darwin" ? 0 : 235; buf[i + 3] = 255; }
  }
  const img = nativeImage.createFromBitmap(buf, { width: w, height: h });
  if (process.platform === "darwin") img.setTemplateImage(true);
  return img;
}

let menuKey = "";
let lastTip = "";
export function refreshTray() {
  if (!ctx.tray) return;
  const live = store.all().filter((s) => s.state !== "ended");
  const waiting = live.filter((s) => s.state === "waiting").length;
  // Đếm theo đơn vị (agent chính + subagent) và "cần bạn" theo lý do; khi module Agents tắt thì dùng cách đếm phiên cũ.
  const tip = modOn("agents") ? boardTooltip(agentBoard(), dnd(), ctx.settings.language) : "";
  // Số tin chưa đọc của hộp thư (cùng số với huy hiệu trên island: popup ↔ hộp thư ↔ roster ↔ khay đồng bộ).
  let unread = 0;
  try { unread = modOn("inbox") ? getInbox()?.counts().unread ?? 0 : 0; } catch { /* hộp thư đang đóng */ }
  const base = tip || trayTip(ctx.settings.language, live.length, waiting, dnd());
  const text = unread > 0 ? `${base} · ${unread} ${ctx.settings.language === "en" ? "unread" : "chưa đọc"}` : base;
  // Menu dựng sẵn theo ngôn ngữ + trạng thái tạm tắt của người dùng: chỉ dựng lại khi một trong hai đổi.
  const key = `${ctx.settings.language}|${manualDnd()}|${modOn("assistant")}`;
  if (key !== menuKey) { menuKey = key; ctx.tray.setContextMenu(buildMenu()); }
  // setToolTip là lời gọi Win32 đồng bộ: bỏ qua khi chữ không đổi (đa số lần đẩy trạng thái).
  if (text === lastTip) return;
  lastTip = text;
  ctx.tray.setToolTip(text);
}

export function snooze(minutes: number) {
  ctx.settings = { ...ctx.settings, dndUntil: minutes ? Date.now() + minutes * 60_000 : 0 };
  saveSettings(ctx.settings);
  pushState();
}

/** Hết hạn tạm tắt: xóa mốc cũ, kể cả khi một module vẫn đang giữ Không làm phiền. true = có đổi (nơi gọi đẩy trạng thái). */
export function expireSnooze(now = Date.now()): boolean {
  if (!ctx.settings.dndUntil || now < ctx.settings.dndUntil) return false;
  ctx.settings = { ...ctx.settings, dndUntil: 0 };
  return true;
}

export function buildMenu(): Menu {
  const t = TRAY_TEXT[ctx.settings.language === "en" ? "en" : "vi"];
  // Chỉ xét lần tạm tắt của NGƯỜI DÙNG: Không làm phiền do tập trung/cuộc gọi giữ thì "Bật lại thông báo" không tắt được. Chốt lúc dựng để nhãn và việc làm luôn khớp.
  const paused = manualDnd();
  menuKey = `${ctx.settings.language}|${paused}|${modOn("assistant")}`;
  return Menu.buildFromTemplate([
    { label: t.toggle, click: () => safeSend(ctx.island, "toggle") },
    ...(modOn("assistant") ? [{ label: t.assistant, click: openAssistant }, { label: t.live, click: openLive }] : []),
    { label: t.settings, click: () => openSettings() },
    { type: "separator" },
    { label: paused ? t.resume : t.snooze30, click: () => snooze(paused ? 0 : 30) },
    ...(paused ? [] : [{ label: t.snooze60, click: () => snooze(60) }]),
    { type: "separator" },
    { label: t.quit, click: () => app.quit() },
  ]);
}
