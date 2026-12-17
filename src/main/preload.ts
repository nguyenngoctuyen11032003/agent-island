import { contextBridge, ipcRenderer, webUtils } from "electron";

const on = (ch: string) => (cb: (data: any) => void) => {
  const h = (_: unknown, d: unknown) => cb(d);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

/**
 * Cầu IPC theo namespace: window.island.<ns>.invoke("<tên>", …) → kênh "<ns>:<tên>"; .on("<sự kiện>", cb) nghe "<ns>:<sự kiện>".
 * Cửa sổ chạy sandbox nên preload KHÔNG import được file khác: danh sách này phải khớp tay với tiền tố trong
 * src/main/features/index.ts (test tests/rails/ipc-registry.test.ts kiểm tra). Chỉ Phase 0 / người tích hợp sửa.
 */
const NAMESPACES = ["chat", "providers", "codex", "calendar", "controls", "mirror", "peeks", "notif", "media", "update", "platform", "inbox", "profile", "audio", "game", "chips", "study", "perm", "adapters", "remote", "agentx", "input", "place", "cfg", "onb", "pair", "lnc", "focus", "task", "rmd", "note", "clip", "shf", "qt", "la", "priv"];
const NAME = /^[a-zA-Z0-9][a-zA-Z0-9:-]{0,62}$/;
const bridge = (ns: string) => ({
  invoke: (name: string, ...args: unknown[]) => (typeof name === "string" && NAME.test(name) ? ipcRenderer.invoke(`${ns}:${name}`, ...args) : Promise.reject(new Error(`Tên kênh không hợp lệ: ${String(name)}`))),
  on: (event: string, cb: (data: any) => void) => {
    if (typeof event !== "string" || !NAME.test(event)) throw new Error(`Tên sự kiện không hợp lệ: ${String(event)}`);
    return on(`${ns}:${event}`)(cb);
  },
});

contextBridge.exposeInMainWorld("island", {
  ...Object.fromEntries(NAMESPACES.map((ns) => [ns, bridge(ns)])),
  invoke: (ch: string, ...args: unknown[]) => ipcRenderer.invoke(ch, ...args),
  // Kéo file ra khỏi Kệ: main dùng ipcMain.on + startDrag nên phải gửi (send), không phải invoke.
  shelfDrag: (id: string) => ipcRenderer.send("shelf:drag", id),
  // Đường dẫn thật của tệp được thả vào (File.path đã bị Electron bỏ).
  pathForFile: (f: File) => { try { return webUtils.getPathForFile(f); } catch { return ""; } },
  onState: on("state"),
  onNews: on("news"),
  onToast: on("toast"),
  onToggle: on("toggle"),
  onCollapse: on("collapse"),
  onPointerOut: on("pointer-out"),
  onOpenTab: on("open-tab"),
  onAssistant: on("assistant:event"),
  onVoice: on("voice:event"),
  onRoute: on("settings:route"),
  onLauncherReset: on("launcher:reset"),
  onChat: on("chat:event"),
});
