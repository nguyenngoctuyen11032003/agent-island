import { app, ipcMain, shell } from "electron";
import { existsSync } from "node:fs";
import { DATA_DIR } from "../paths";
import { launchAgent, type LaunchAgent } from "../launch";
import { targetsNow } from "./launch-now";
import { shareWithWindows } from "../share-windows";
import { alive, safeSend } from "../integrate";
import { fragmentOf } from "../settings-fragments";
import shelfFragment from "../settings-fragments/shelf";
import { ctx, shelf, store } from "./context";
import { createTrayIcon } from "./tray";

/** IPC kệ tệp, mở liên kết: shelf:*, agent:launch, open:*. (launcher:* đã chuyển sang ipc-launcher.ts — vùng agent tools-launcher.) */
export function registerShelfIpc() {
  const h = ipcMain.handle.bind(ipcMain);
  const fileIcons = new Map<string, Electron.NativeImage>();
  // Shelf: giữ đường dẫn (mặc định) hoặc sao chép vào shelf-copies; kéo ra bằng startDrag của hệ điều hành; gửi sang điện thoại bằng liên kết 10 phút.
  // Kênh cũ `shelf:*` vẫn chạy (tương thích); kênh mới `shf:*` ở features/shf.ts dùng cùng đối tượng `shelf`.
  shelf.configure({ settings: () => fragmentOf(ctx.settings, shelfFragment) });
  // Biểu tượng tệp cho hình kéo: startDrag phải gọi đồng bộ khi bắt đầu kéo nên lấy sẵn mỗi khi kệ đổi; mục đã rời kệ bị bỏ khỏi bộ nhớ đệm.
  const warmIcons = () => {
    const live = new Set(shelf.items.map((i) => i.id));
    for (const id of [...fileIcons.keys()]) if (!live.has(id)) fileIcons.delete(id);
    for (const i of shelf.items) {
      if (fileIcons.has(i.id) || warming.has(i.id)) continue;
      warming.add(i.id);
      app.getFileIcon(i.path, { size: "normal" }).then((img) => { if (live.has(i.id)) fileIcons.set(i.id, img); }).catch(() => { /* dùng biểu tượng mặc định khi kéo */ }).finally(() => warming.delete(i.id));
    }
  };
  const warming = new Set<string>();
  shelf.subscribe(warmIcons);
  warmIcons();
  h("shelf:add", async (_e, paths: unknown) => {
    const list = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string").slice(0, 50) : [];
    return (await shelf.add(list)).added.length;
  });
  h("shelf:remove", (_e, id: string) => { fileIcons.delete(id); shelf.remove(String(id)); return true; });
  h("shelf:clear", () => { fileIcons.clear(); shelf.clear(); return true; });
  h("shelf:reveal", (_e, id: string) => { const i = shelf.get(String(id)); if (i && existsSync(i.path)) { shell.showItemInFolder(i.path); return true; } return false; });
  // Bảng Share của Windows cho các mục trên kệ (rỗng = mọi mục còn tồn tại); neo ở giữa island.
  h("shelf:share-windows", async (_e, ids: unknown) => {
    const wanted = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
    const items = shelf.list().filter((i) => !i.missing && (!wanted.length || wanted.includes(i.id)));
    const b = alive(ctx.island) ? ctx.island.getBounds() : { x: 0, y: 0, width: 0, height: 0 };
    return shareWithWindows(items.map((i) => i.path), { x: b.x + b.width / 2, y: b.y + 48 }, ctx.settings.language === "vi");
  });
  h("shelf:share", async (_e, id: string) => {
    try { return { ok: true, ...(await shelf.share(String(id), ctx.settings.language === "vi")) }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  ipcMain.on("shelf:drag", (event, id: string) => {
    const i = shelf.get(String(id));
    if (!i || !existsSync(i.path)) return;
    // i.path = tệp gốc (mode path) hoặc bản sao trong shelf-copies (mode copy). startDrag không bao giờ làm hỏng tệp: kéo thất bại chỉ bỏ qua.
    const icon = fileIcons.get(i.id) ?? createTrayIcon().resize({ width: 32, height: 32 });
    try { event.sender.startDrag({ file: i.path, icon }); } catch { /* bỏ qua */ }
  });
  h("agent:launch", (_e, agent: LaunchAgent, task: string, raw: unknown) => {
    // Lựa chọn từ renderer chỉ là gợi ý: launchAgent đối chiếu với danh sách của main (launch-targets.ts).
    const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const s = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : undefined);
    const folder = s(o.folder, 400), sessionId = s(o.sessionId, 64), model = s(o.model, 100);
    return launchAgent(agent, task, store.all(), undefined, { ...(folder ? { folder } : {}), ...(sessionId ? { sessionId } : {}), ...(model ? { model } : {}) }, targetsNow);
  });
  // Tab công cụ nhanh muốn mở tab khác của island (today, calendar…): chỉ nhận id chữ thường ngắn, island tự bỏ id không có.
  h("open:tab", (_e, id: unknown) => (typeof id === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(id) ? safeSend(ctx.island, "open-tab", id) : false));
  h("open:data", () => shell.openPath(DATA_DIR));
  // Chỉ mở URL web (trình duyệt) hoặc HIỆN file trong thư mục: không bao giờ chạy file do agent chỉ định.
  h("open:link", (_e, link: unknown) => {
    if (typeof link !== "string" || link.length > 2000) return false;
    if (/^https?:\/\//i.test(link)) { void shell.openExternal(link); return true; }
    if (/^[a-z][a-z0-9+.-]*:/i.test(link) && !/^[a-z]:[\\/]/i.test(link)) return false; // scheme lạ (file:, ms-*, javascript:…)
    if (/^(\\\\|\/\/)/.test(link) || !/^([a-z]:[\\/]|\/)/i.test(link)) return false; // đường dẫn mạng (UNC) hoặc tương đối: không chạm tới
    if (existsSync(link)) { shell.showItemInFolder(link); return true; }
    return false;
  });
}
