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
const NAMESPACES = ["chat", "providers", "codex", "calendar", "controls", "peeks", "notif", "media", "update", "platform", "inbox", "profile", "perm", "adapters", "remote", "agentx", "input", "place", "cfg", "onb", "pair", "lnc", "focus", "task", "rmd", "note", "clip", "shf", "qt", "priv", "health", "smart", "orb", "startup", "trouble", "cu", "work", "quota", "venom", "symbi"];
const RAW_INVOKE: ReadonlySet<string> = new Set(["agent:launch", "app:icons", "system:watch", "app:quit", "app:settings", "assistant:cli-status", "assistant:models", "assistant:set-key", "chat:link", "glass:preview", "history:clear", "hooks:install", "hooks:uninstall", "hotkeys:pause", "hotkeys:resume", "hotkeys:status", "hotkeys:test", "island:expanded", "island:hit", "island:shape", "island:inside", "island:leash", "island:keyboard", "island:pinned", "launcher:hide", "launcher:query", "launcher:run", "media:cmd", "media:seek", "media:shuffle", "media:repeat", "menu:context", "notes:open-dir", "notes:save", "open:data", "open:link", "open:tab", "perm:decide", "perm:decideBatch", "pomodoro:begin", "pomodoro:cancel", "schedule:dismiss", "schedule:remove", "session:focus", "session:hide", "session:unhide", "settings:get", "settings:set", "shelf:add", "shelf:clear", "shelf:remove", "shelf:reveal", "shelf:share", "shelf:share-windows", "state:get", "system:snooze", "tts:install", "tts:speak", "tts:status", "tts:uninstall", "voice:ensure", "voice:install", "voice:prefs", "voice:repair", "voice:status", "voice:transcribe", "voice:uninstall", "voice:warm", "stt:plan", "stt:start", "stt:stop", "stt:cancel", "stt:recheck", "stt:open-windows-settings", "voice:open-app", "voice:open-app-run", "island:cursor"]);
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
  // Kênh thô chỉ gồm danh sách đóng dưới đây (test tests/hardening/preload-allowlist.test.ts đối chiếu với renderer).
  invoke: (ch: string, ...args: unknown[]) => (typeof ch === "string" && RAW_INVOKE.has(ch) ? ipcRenderer.invoke(ch, ...args) : Promise.reject(new Error(`Kênh không được phép: ${String(ch)}`))),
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
  onRetest: on("island:retest"),
  onOpenTab: on("open-tab"),
  onToggleTab: on("toggle-tab"),
  onAssistant: on("assistant:event"),
  onVoice: on("voice:event"),
  onRoute: on("settings:route"),
  onLauncherReset: on("launcher:reset"),
  onChat: on("chat:event"),
});
