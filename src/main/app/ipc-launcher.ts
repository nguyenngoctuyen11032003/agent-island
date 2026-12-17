import { ipcMain } from "electron";
import { launchAgent } from "../launch";
import { buildResults, hideLauncher, runItem, setLast } from "../launcher";
import { ctx, launcherIndex, modOn, mods, store } from "./context";

/** IPC launcher cũ: launcher:*. Vùng của agent tools-launcher (M8); thay bằng feature `lnc` rồi gỡ khi xong. */
export function registerLauncherIpc() {
  const h = ipcMain.handle.bind(ipcMain);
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
}
