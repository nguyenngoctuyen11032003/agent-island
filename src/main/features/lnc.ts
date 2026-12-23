import { app, BrowserWindow, globalShortcut, shell } from "electron";
import { sysClip } from "../clip-api";
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { IpcMainInvokeEvent } from "electron";
import { HOTKEY_KEYS } from "../../core/hotkey";
import { commandAvailable } from "../../core/lnc-commands";
import { Frecency } from "../../core/lnc-frecency";
import type { FeatureContext } from "../ipc-registry";
import { safeSend } from "../integrate";
import { launchAgent } from "../launch";
import { blockPrewarm, destroyLauncher, hideLauncher, launcherUrl, openStats, prewarmLauncher, setLauncherListeners } from "../launcher";
import { checkHotkeyWith, createChannels, type HotkeyCheck } from "../launcher/channels";
import { createLauncherEngine, type LauncherEngine } from "../launcher/engine";
import { createRecentSource, defaultRecentDir } from "../launcher/recent";
import type { ActionResult, LauncherDeps } from "../launcher/types";
import { snooze } from "../app/tray";
import { ctx, launcherIndex, modOn, mods, store } from "../app/context";
import { openSettings, rendererUrl } from "../app/windows";
import { fragmentOf } from "../settings-fragments";
import lncFragment from "../settings-fragments/lnc";
import { DATA_DIR } from "../paths";

/**
 * Feature "lnc" (M8, Prompt mục 12.1: Launcher và bảng lệnh). TIỀN TỐ IPC `lnc:`, nhóm kênh LNC_CHANNELS (core/m8-types.ts).
 *
 *   lnc:query(text, seq?)            → LauncherResponse (≤ 8 dòng, gộp nhóm; seq trả lại nguyên vẹn để renderer bỏ trả lời cũ)
 *   lnc:run(id, { alt?, confirm? })  → LauncherRunResult (dòng thư nháp/sự kiện chỉ chạy khi confirm === true)
 *   lnc:hide()                       → ẩn launcher
 *   lnc:status()                     → { indexing, count, folders, ready, apps, openMs, usage }
 *   lnc:reindex()                    → dựng lại chỉ mục (nền), trả status
 *   lnc:clearUsage()                 → xóa lịch sử mở dùng để xếp hạng (RAM + tệp)
 *   lnc:checkHotkey(accelerator)     → { ok, reason? } reason: "invalid" | "duplicate" | "taken"
 *
 * Các kênh cũ `launcher:*` (ipc-launcher.ts) vẫn chạy cho giao diện cũ; người tích hợp gỡ sau khi UI mới nối.
 * Nguồn dữ liệu của vùng khác (hộp thư, lịch, ghi chú, clipboard, việc) nối bằng `connectLauncher()` bên dưới.
 */

/** Phần người tích hợp/feature khác nối vào Launcher mà không phải sửa file này. */
export type LauncherExtras = Partial<Pick<LauncherDeps, "inbox" | "calendar" | "notes" | "clipboard" | "tasks" | "addTask" | "addNote" | "confirmMail" | "confirmEvent" | "startTimer" | "startAgent" | "runCommand" | "commandAvailable" | "recent">>;
const extras: LauncherExtras = {};

/** Nối (hoặc ghi đè) các hàm truy cập dữ liệu. Trả hàm gỡ. Gọi bất cứ lúc nào (trước hoặc sau register). */
export function connectLauncher(e: LauncherExtras): () => void {
  Object.assign(extras, e);
  return () => { for (const k of Object.keys(e) as Array<keyof LauncherExtras>) if (extras[k] === e[k]) delete extras[k]; };
}

let engine: LauncherEngine | null = null;
export const launcherEngine = (): LauncherEngine | null => engine;

const nodeFs = {
  readFile: (p: string) => readFile(p, "utf8"),
  writeFile: (p: string, d: string) => writeFile(p, d, "utf8"),
  rename, unlink: (p: string) => unlink(p),
  mkdir: async (d: string) => { await mkdir(d, { recursive: true }); },
};

/** Phím tắt Launcher hiện tại (settings.launcherHotkey; mặc định của app: CommandOrControl+Alt+Space). */
const currentHotkey = () => ctx.settings.launcherHotkey;

export function checkHotkey(acc: unknown): HotkeyCheck {
  return checkHotkeyWith(acc, {
    own: currentHotkey(),
    others: HOTKEY_KEYS.filter((k) => k !== "launcherHotkey").map((k) => ctx.settings[k]),
    isRegistered: (a) => globalShortcut.isRegistered(a),
    tryRegister: (a) => { const ok = globalShortcut.register(a, () => {}); if (ok) globalShortcut.unregister(a); return ok; },
  });
}

export function register(f: FeatureContext): void {
  const cfg = () => fragmentOf(f.settings(), lncFragment);
  const vi = () => f.settings().language === "vi";

  // ── Lịch sử mở (xếp hạng): RAM + JSON cục bộ, ghi nguyên tử, xóa được. Ghi ngay sau mỗi lần chạy (hiếm) nên không timer nào nằm chờ.
  const frecency = new Frecency({ path: join(DATA_DIR, "launcher-usage.json"), fs: nodeFs, now: () => Date.now(), log: (m) => f.log(m) });
  void frecency.load();

  const applyIndexConfig = (): boolean => {
    const c = cfg();
    return launcherIndex.configure({ indexFiles: c.indexFiles, folders: c.folders, scanDrives: c.scanDrives });
  };
  applyIndexConfig();

  const recent = createRecentSource({
    dir: defaultRecentDir(), fs: { readdir, stat },
    resolve: (lnk) => { try { return shell.readShortcutLink(lnk).target || null; } catch { return null; } },
  });

  const commandRunner = async (id: string, arg?: number): Promise<ActionResult> => {
    if (id.startsWith("tab:")) { safeSend(ctx.island, "open-tab", id.slice(4)); return { ok: true }; }
    switch (id) {
      case "dnd:on": snooze(60); return { ok: true };
      case "dnd:off": snooze(0); return { ok: true };
      case "focus:start": {
        if (!modOn("pomodoro")) return { ok: false, message: vi() ? "Module Hẹn giờ đang tắt." : "The Timer module is off." };
        mods.pomodoroMod.begin("focus", arg ?? ctx.settings.focusMinutes);
        return { ok: true };
      }
      case "focus:cancel": mods.pomodoroMod.cancel(); return { ok: true };
      case "settings:open": openSettings(); return { ok: true };
      case "island:toggle": safeSend(ctx.island, "toggle"); return { ok: true };
      case "lnc:reindex": launcherIndex.resume(); void launcherIndex.refresh(true); return { ok: true };
      case "lnc:clearUsage": await frecency.clear(); return { ok: true };
      case "app:quit": setTimeout(() => app.quit(), 50); return { ok: true };
      default: return { ok: false, message: vi() ? "Lệnh không tồn tại." : "Unknown command." };
    }
  };

  const deps: LauncherDeps = {
    now: () => Date.now(),
    vi,
    settings: cfg,
    focusMinutes: () => ctx.settings.focusMinutes,
    localZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    apps: () => launcherIndex.apps,
    files: () => launcherIndex.files,
    indexReady: () => launcherIndex.ready(),
    indexing: () => launcherIndex.indexing,
    get recent() { return extras.recent ?? recent; },
    openPath: (p) => shell.openPath(p),
    showInFolder: (p) => shell.showItemInFolder(p),
    openExternal: async (url) => { if (/^https?:\/\//i.test(url)) await shell.openExternal(url); },
    copyText: (t) => sysClip.writeText(t),
    startTimer: (m, l) => (extras.startTimer ? extras.startTimer(m, l) : modOn("pomodoro") ? (mods.pomodoroMod.begin("timer", m, l), true) : false),
    startAgent: (a, t) => (extras.startAgent ? extras.startAgent(a, t) : launchAgent(a, t, store.all())),
    runCommand: (id, arg) => (extras.runCommand ? extras.runCommand(id, arg) : commandRunner(id, arg)),
    commandAvailable: (id) => (extras.commandAvailable ?? ((x: string) => commandAvailable(x, ctx.settings.modules, ((ctx.settings.features?.quick as { enabled?: unknown[] } | undefined)?.enabled ?? []).length)))(id),
    get inbox() { return extras.inbox; },
    get calendar() { return extras.calendar; },
    get notes() { return extras.notes; },
    get clipboard() { return extras.clipboard; },
    get tasks() { return extras.tasks; },
    get addTask() { return extras.addTask; },
    get addNote() { return extras.addNote; },
    get confirmMail() { return extras.confirmMail; },
    get confirmEvent() { return extras.confirmEvent; },
    // Frecency tự hẹn MỘT lần ghi (debounce); flush khi thoát (before-quit): không ghi đĩa mỗi lần chạy kết quả.
    frecency: { bonus: (k) => frecency.bonus(k), record: (k) => frecency.record(k) },
    log: (m) => f.log(m),
  };
  const eng = createLauncherEngine(deps);
  engine = eng;

  setLauncherListeners(() => eng.warm(), () => eng.reset());

  // ── Cửa sổ: tạo sẵn ẩn lúc rảnh (một lần, sau khi app đã sẵn sàng). Tắt Launcher → hủy cửa sổ trả RAM.
  let prewarmTimer: NodeJS.Timeout | undefined;
  const schedulePrewarm = (ms: number) => {
    if (prewarmTimer || !cfg().enabled) return;
    prewarmTimer = setTimeout(() => { prewarmTimer = undefined; if (cfg().enabled) prewarmLauncher(launcherUrl() || rendererUrl("launcher.html")); }, ms);
    prewarmTimer.unref?.();
  };
  schedulePrewarm(3000);

  f.onSettings((next, prev) => {
    const a = fragmentOf(next, lncFragment), b = fragmentOf(prev, lncFragment);
    if (a.enabled !== b.enabled) {
      if (a.enabled) schedulePrewarm(1000);
      else { if (prewarmTimer) { clearTimeout(prewarmTimer); prewarmTimer = undefined; } destroyLauncher(); launcherIndex.clear(); eng.reset(); }
    }
    if (a.indexFiles !== b.indexFiles || a.scanDrives !== b.scanDrives || JSON.stringify(a.folders) !== JSON.stringify(b.folders)) {
      const changed = applyIndexConfig();
      // Chỉ dựng lại nếu chỉ mục đã từng được dùng; chưa dùng thì để lần mở đầu tiên dựng (như trước).
      if (changed && a.enabled && a.indexFiles && (launcherIndex.ready() || launcherIndex.indexing)) { launcherIndex.resume(); void launcherIndex.refresh(true); }
    }
  });

  // ── Kênh IPC (mọi tham số là unknown, kiểm chặt).
  const trusted = (e: IpcMainInvokeEvent): boolean => {
    const w = BrowserWindow.fromWebContents(e.sender);
    return !!w && !w.isDestroyed();
  };
  const guard = (e: IpcMainInvokeEvent) => { if (!trusted(e)) throw new Error("lnc: người gọi không hợp lệ"); };
  const status = () => ({ ...launcherIndex.status(), ready: launcherIndex.ready(), apps: launcherIndex.apps.length, openMs: openStats(), usage: frecency.size });

  const ch = createChannels({
    engine: eng, enabled: () => cfg().enabled, vi, indexing: () => launcherIndex.indexing,
    hide: hideLauncher, resumeIndex: () => launcherIndex.resume(), status,
    reindex: () => { if (cfg().enabled && cfg().indexFiles) { launcherIndex.resume(); void launcherIndex.refresh(true); } },
    clearUsage: () => frecency.clear(), hotkey: checkHotkey,
  });
  f.handle("lnc:query", (e, q, seq) => { guard(e); return ch.query(q, seq); });
  f.handle("lnc:run", (e, id, opts) => { guard(e); return ch.run(id, opts); });
  f.handle("lnc:hide", (e) => { guard(e); ch.hide(); });
  f.handle("lnc:status", (e) => { guard(e); return ch.status(); });
  f.handle("lnc:reindex", (e) => { guard(e); return ch.reindex(); });
  f.handle("lnc:clearUsage", (e) => { guard(e); return ch.clearUsage(); });
  f.handle("lnc:checkHotkey", (e, acc) => { guard(e); return ch.checkHotkey(acc); });

  // Thoát: ghi nốt lịch sử nếu còn chờ (bình thường đã ghi ngay sau mỗi lần chạy).
  app.once("before-quit", () => { blockPrewarm(); void frecency.flush(); });
}
