import { app } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { bringToFront, createSettingsWindow, dropKeyboard, ensureFocus } from "../window";
import { alive, safeSend } from "../integrate";
import { attachRendererRecovery } from "../crash-recovery";
import { controlView } from "../cu/control";
import { releaseLog } from "../features/release";
import { ctx, DEV } from "./context";
import { pushState } from "./snapshot";

// Các tệp trong app/ nằm sâu hơn index.ts một cấp (dist/main/main/app/): đường dẫn tương đối thêm một "../".
/** Chế độ dev (máy chủ vite) CHỈ khi chạy từ mã nguồn: bản đóng gói bỏ qua AGENT_ISLAND_DEV (không ai ép được nó nạp trang từ localhost). */
export const DEV_UI = DEV && !app.isPackaged;
export const rendererUrl = (page: string) => (DEV_UI ? `http://localhost:5173/${page}` : pathToFileURL(join(__dirname, "../../../renderer", page)).href);
export const hookJsSource = () => (app.isPackaged ? join(process.resourcesPath, "hook", "hook.js") : join(__dirname, "../../../../hook/hook.js"));

export function openSettings(hash = "") {
  // Đang mở: đưa lên trước (kể cả khi bị thu nhỏ / nằm sau cửa sổ khác) và chuyển trang nếu cần.
  if (ctx.settingsWin && !ctx.settingsWin.isDestroyed()) {
    if (hash) ctx.settingsWin.webContents.send("settings:route", hash);
    bringToFront(ctx.settingsWin);
    if (hash === "#welcome") ensureFocus(ctx.settingsWin);
    return;
  }
  // Hướng dẫn lần đầu (#welcome): bảo đảm có focus + nằm trên cùng (xem ensureFocus).
  const win = createSettingsWindow(ctx.settings, hash === "#welcome");
  ctx.settingsWin = win;
  win.on("closed", () => { if (ctx.settingsWin === win) ctx.settingsWin = null; if (Object.keys(ctx.glassPreview).length) { ctx.glassPreview = {}; pushState(); } });
  win.webContents.on("did-fail-load", (_e, code, desc, url) => {
    console.error(`Không tải được trang Cài đặt (${code} ${desc}): ${url}`);
    // Trang lỗi nằm trong cửa sổ có preload: mọi chuỗi chèn vào PHẢI được thoát HTML (url/desc do nơi khác quyết định) và không có script.
    const esc = (v: unknown) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    void win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<body style="font:14px system-ui;background:#0a0a0c;color:#eee;padding:24px">Không tải được trang Cài đặt (${esc(code)} ${esc(desc)}).<br><small>${esc(url)}</small></body>`)}`);
  });
  attachRendererRecovery(win.webContents, { name: "settings", log: releaseLog() });
  void win.loadURL(rendererUrl("settings.html") + hash);
}

/** Island không nhận bàn phím (không cướp focus); chỉ nhận khi bạn gõ vào ô nhập. */
export function keyboard(take: boolean) {
  if (!alive(ctx.island)) return;
  // Trợ lý đang điều khiển máy: phím nó gõ phải tới ứng dụng đích, không phải ô nhập của island.
  if (take && controlView().phase === "working") return;
  // Trả bàn phím: phải blur thì chữ gõ tiếp mới về ứng dụng trước đó.
  if (!take) { dropKeyboard(ctx.island); return; }
  ctx.island.setFocusable(true);
  ctx.island.focus();
}

export function openAssistant() {
  keyboard(true);
  safeSend(ctx.island, "open-tab", "assistant");
}

export function openLive() {
  safeSend(ctx.island, "open-tab", "live");
}

/**
 * Phím tắt kiểu bật/tắt: renderer biết island đang mở tab đó hay chưa (nhấn lần 1 mở, lần 2 thu lại).
 * Main không đoán trạng thái, chỉ gửi yêu cầu bật/tắt.
 */
export function toggleTab(id: "assistant" | "live" | "voice") {
  safeSend(ctx.island, "toggle-tab", id);
}

/**
 * Phím tắt "Trò chuyện với AI (bóng)": gửi yêu cầu bật/tắt cho renderer (kênh orb:chat). Renderer biết bóng đang mở hay chưa:
 * chưa mở → mở Orb với phiên trò chuyện MỚI; đang mở → đóng. Island đang ẩn không nhận bàn phím nên chỉ ô nhập gọn mới xin bàn phím (renderer).
 */
export function toggleOrbChat(opts?: { test?: boolean }) {
  // test (nút "Thử" ở Cài đặt): mở ô nhập gọn, KHÔNG tự mở mic (như liveHotkey/voiceHotkey).
  safeSend(ctx.island, "orb:chat", { op: "toggle", ...(opts?.test ? { test: true } : {}) });
}

export function openVoice() {
  safeSend(ctx.island, "open-tab", "voice");
}
