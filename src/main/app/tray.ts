import { app, Menu, nativeImage } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { saveSettings } from "../settings";
import { safeSend } from "../integrate";
import { rosterTooltip } from "../../core/agent-roster";
import { ctx, dnd, modOn, store } from "./context";
import { agentRoster, pushState } from "./snapshot";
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

let lastTip = "";

export function refreshTray() {
  if (!ctx.tray) return;
  const live = store.all().filter((s) => s.state !== "ended");
  const waiting = live.filter((s) => s.state === "waiting").length;
  // Đếm theo đơn vị (agent chính + subagent) và "cần bạn" theo lý do; khi module Agents tắt thì dùng cách đếm phiên cũ.
  const tip = modOn("agents") ? rosterTooltip(agentRoster(), dnd()) : "";
  const text = tip || `Agent Island — ${live.length} agent${waiting ? `, ${waiting} đang chờ bạn` : ""}${dnd() ? " (không làm phiền)" : ""}`;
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

export function buildMenu(): Menu {
  return Menu.buildFromTemplate([
    { label: "Bung / thu island", click: () => safeSend(ctx.island, "toggle") },
    { label: "Trò chuyện với trợ lý…", click: openAssistant },
    { label: "Nói chuyện trực tiếp với AI", click: openLive },
    { label: "Cài đặt…", click: () => openSettings() },
    { type: "separator" },
    { label: dnd() ? "Bật lại thông báo" : "Tạm tắt thông báo 30 phút", click: () => snooze(dnd() ? 0 : 30) },
    ...(dnd() ? [] : [{ label: "Tạm tắt thông báo 1 giờ", click: () => snooze(60) }]),
    { type: "separator" },
    { label: "Thoát", click: () => app.quit() },
  ]);
}
