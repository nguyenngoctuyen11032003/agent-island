import { app, ipcMain, shell } from "electron";
import { existsSync } from "node:fs";
import { DATA_DIR } from "../paths";
import { launchAgent, type LaunchAgent } from "../launch";
import { buildResults, hideLauncher, runItem, setLast } from "../launcher";
import { shareWithWindows } from "../share-windows";
import { alive } from "../integrate";
import { ctx, launcherIndex, modOn, mods, phone, shelf, store } from "./context";
import { createTrayIcon } from "./tray";

/** IPC kệ tệp, launcher, điện thoại, mở liên kết: shelf:*, launcher:*, phone:*, agent:launch, open:*. */
export function registerShelfIpc() {
  const h = ipcMain.handle.bind(ipcMain);
  const fileIcons = new Map<string, Electron.NativeImage>();
  // Shelf: tham chiếu tệp; kéo ra bằng startDrag của hệ điều hành; gửi sang điện thoại bằng liên kết 10 phút.
  h("shelf:add", async (_e, paths: unknown) => {
    const list = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === "string").slice(0, 50) : [];
    const added = shelf.add(list);
    for (const i of added) { try { fileIcons.set(i.id, await app.getFileIcon(i.path, { size: "normal" })); } catch { /* dùng biểu tượng mặc định khi kéo */ } }
    return added.length;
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
    const icon = fileIcons.get(i.id) ?? createTrayIcon().resize({ width: 32, height: 32 });
    try { event.sender.startDrag({ file: i.path, icon }); } catch { /* bỏ qua */ }
  });
  h("launcher:query", (_e, q: unknown) => {
    const built = buildResults(typeof q === "string" ? q.slice(0, 500) : "", { apps: launcherIndex.apps, files: launcherIndex.files, focusMinutes: ctx.settings.focusMinutes, vi: ctx.settings.language === "vi" });
    setLast(built);
    return { items: built.items, indexing: !launcherIndex.ready() };
  });
  h("launcher:run", async (_e, id: unknown, alt: unknown) => {
    const r = await runItem(Number(id), alt === true, {
      startTimer: (minutes, label) => { if (!modOn("pomodoro")) return false; mods.pomodoroMod.begin("timer", minutes, label); return true; },
      startAgent: (agent, task) => launchAgent(agent, task, store.all()),
    });
    if (r.ok) hideLauncher();
    return r;
  });
  h("launcher:hide", () => hideLauncher());
  h("phone:start", async () => {
    try { const i = await phone.start(ctx.settings.language === "vi"); return { ok: true, ...i }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  h("phone:stop", () => { phone.stop(); return true; });
  h("phone:status", () => phone.info);
  h("agent:launch", (_e, agent: LaunchAgent, task: string) => launchAgent(agent, task, store.all()));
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
