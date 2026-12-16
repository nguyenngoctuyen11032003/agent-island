import { contextBridge, ipcRenderer, webUtils } from "electron";

const on = (ch: string) => (cb: (data: any) => void) => {
  const h = (_: unknown, d: unknown) => cb(d);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld("island", {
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
  onOpenTab: on("open-tab"),
  onAssistant: on("assistant:event"),
  onVoice: on("voice:event"),
  onRoute: on("settings:route"),
  onLauncherReset: on("launcher:reset"),
  onChat: on("chat:event"),
});
