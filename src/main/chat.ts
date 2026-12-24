import { ipcMain } from "electron";
import { registerStopper } from "./app/stop-all";
import type { ChatController } from "./chat-controller";
import type { ChatStore } from "./chat-store";
import { setChatController } from "./providers/runtime";

export function registerChatIpc(c: ChatController, store: ChatStore, openLink: (url: string) => void) {
  // chat:regenerate / chat:set-model đăng ký ở features/providers.ts (không cần sửa index.ts) → cần controller này.
  setChatController(c);
  // Bấm bong bóng chat / phím dừng: ngắt luôn câu trả lời đang chạy.
  registerStopper("chat", () => { void c.stop(); });
  const h = (ch: string, fn: (...a: any[]) => unknown) => ipcMain.handle(ch, (_e, ...a) => fn(...a));
  const str = (v: unknown, n = 200) => (typeof v === "string" ? v.slice(0, n) : "");
  h("chat:list", () => store.list());
  h("chat:get", (id: unknown) => c.conversation(str(id)) ?? null);
  h("chat:delete", (id: unknown) => { store.remove(str(id)); return store.list(); });
  h("chat:rename", (id: unknown, title: unknown) => { store.rename(str(id), str(title, 80)); return store.list(); });
  // Tham số thứ 4 (ChatSendOptions) được ChatController kiểm tra: provider/effort theo whitelist, model đúng dạng id.
  h("chat:send", (convId: unknown, text: unknown, mode: unknown, opts: unknown) => c.submit(convId ? str(convId) : null, typeof text === "string" ? text : "", mode === "voice" ? "voice" : "text", opts));
  h("chat:status", () => ({ busy: c.busy, convId: c.currentConv }));
  h("chat:stop", () => { c.stop(); return true; });
  h("chat:action", (convId: unknown, msgId: unknown, index: unknown, decision: unknown) =>
    c.decide(str(convId), str(msgId), Number(index), decision === "confirm" ? "confirm" : "dismiss"));
  h("chat:link", (url: unknown) => { const u = str(url, 2000); if (/^https?:\/\//i.test(u)) openLink(u); return true; });
}
