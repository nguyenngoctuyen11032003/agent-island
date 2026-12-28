import { app, dialog, Notification } from "electron";
import { copyFileSync, mkdirSync } from "node:fs";
import { deployPsHook } from "../../cli/ps-hook";
import { codexHookSource, syncHookFile } from "../../cli/codex-cli";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { exitSafe, enableOne, moduleLabel, safeNotice, syncSafeWithModules, type SafeInfo } from "../../core/startup-safe";
import { isAutostartLaunch } from "../../core/startup-delay";
import { driftNotice, type HookAgent, type RepairChoice } from "../../core/startup-hooks";
import { applySettings } from "../app/settings-apply";
import { holdModules } from "../settings";
import { fragmentOf } from "../settings-fragments";
import codexSettings from "../settings-fragments/codex";
import { hookJsSource } from "../app/windows";
import { checkHooks, hookPathsFor, repairHook, type HookPaths } from "../hooks-repair/check";
import { createDeclineStore, runHookCheck } from "../hooks-repair/flow";
import type { FeatureContext } from "../ipc-registry";
import { CLAUDE_SETTINGS, CODEX_HOOKS, DATA_DIR } from "../paths";
import { lastGate, runStateStore, startSafeRestorer, startupConfig, startupGate, startupLog } from "../startup";

/**
 * Feature "startup" (Gói 12 / g12-install). Tiền tố IPC `startup:`:
 *   startup:status → { guard, verdict, safe | null, autostart:{ delaySec, launchedAtLogin, delayedMs }, hooks:[{agent,file,state,reasons,withPermission}] }
 *   startup:exit-safe → thoát chế độ an toàn (bật lại mọi module đã tắt về đúng như cũ) · startup:enable-module(id) → bật lại MỘT module
 *   startup:hooks-repair(agent) → người dùng bấm "Cập nhật hook" (đồng ý rõ ràng): sửa có sao lưu
 *   Sự kiện: `startup:changed` (cùng dạng startup:status). Chỉ HỎI/bấm mới ghi vào cấu hình của công cụ khác; không timer thường trú.
 * Việc ở đây: (1) bảo đảm cổng khởi động đã chạy (nếu index.ts chưa nối thì chạy muộn), (2) hộp thoại giải thích chế độ an toàn,
 * (3) kiểm hook sau khi khởi động xong (không chặn).
 */
const HOOK_CHECK_DELAY_MS = 6000;
const AGENTS: readonly HookAgent[] = ["claude", "codex"];

const tilde = (p: string) => { const h = homedir(); return h && p.toLowerCase().startsWith(h.toLowerCase()) ? "~" + p.slice(h.length).replace(/\\/g, "/") : p; };

export function register(f: FeatureContext): void | Promise<void> {
  const vi = () => f.settings().language !== "en";
  const hookPaths = (): HookPaths => hookPathsFor(DATA_DIR, CLAUDE_SETTINGS, CODEX_HOOKS);
  const copyHook = () => {
    const t = join(DATA_DIR, "hook.js");
    mkdirSync(dirname(t), { recursive: true });
    copyFileSync(hookJsSource(), t);
    syncHookFile(codexHookSource(), join(DATA_DIR, "codex-hook.js"));
    if (process.platform === "win32") deployPsHook(hookJsSource(), DATA_DIR);
  };
  let safe: SafeInfo | undefined;

  const wantPermission = () => {
    const on = !!f.settings().approveFromIsland;
    return { claude: on, codex: on && fragmentOf(f.settings(), codexSettings).permissions };
  };
  let wanted = JSON.stringify(wantPermission());

  const persistSafe = (next: SafeInfo | undefined) => {
    safe = next;
    holdModules(next?.restore);
    const store = runStateStore();
    const s = store.load();
    if (s.current) { const { safe: _old, ...rest } = s; store.save(next ? { ...rest, safe: next } : rest); }
  };
  const status = () => {
    const g = lastGate();
    const cfg = startupConfig();
    return {
      guard: g?.guard ?? false,
      verdict: g?.verdict ?? null,
      safe: safe ? { since: safe.since, reason: safe.reason, disabled: safe.disabled.map((id) => ({ id, label: moduleLabel(id, vi()) })) } : null,
      autostart: { delaySec: cfg.delaySec, launchedAtLogin: isAutostartLaunch(process.argv), delayedMs: g?.delayedMs ?? 0 },
      hooks: checkHooks(hookPaths(), { wantPermission: wantPermission() }).map((c) => ({ agent: c.agent, file: tilde(c.file), state: c.drift?.state ?? "unreadable", reasons: c.drift?.reasons ?? [], withPermission: c.drift?.withPermission ?? false, missingPermission: !!c.drift?.missingPermission })),
    };
  };
  const changed = () => f.broadcast("startup:changed", status());

  // ---- IPC ---------------------------------------------------------------------------------------------------------------
  f.handle("startup:status", () => status());
  const modulesApply = async (modules: Record<string, boolean>) => { await applySettings({ ...f.settings(), modules }); };
  f.handle("startup:exit-safe", async () => {
    if (safe) { const modules = exitSafe(safe, f.settings().modules); persistSafe(undefined); await modulesApply(modules); changed(); }
    return status();
  });
  f.handle("startup:enable-module", async (_e, id: unknown) => {
    if (typeof id !== "string" || !safe || !safe.disabled.includes(id)) return status();
    const r = enableOne(safe, f.settings().modules, id);
    persistSafe(r.safe);
    await modulesApply(r.modules);
    changed();
    return status();
  });
  f.handle("startup:hooks-repair", (_e, agent: unknown) => {
    if (typeof agent !== "string" || !AGENTS.includes(agent as HookAgent)) return { ok: false, error: "bad-agent" };
    const c = checkHooks(hookPaths()).find((x) => x.agent === agent);
    if (!c?.drift || c.drift.state !== "drift") return { ok: false, error: "not-needed" };
    const r = repairHook(agent as HookAgent, hookPaths(), c.drift, { copyHook });
    changed();
    return r.ok ? { ok: true, backup: r.backup ? tilde(r.backup) : null, ...(r.warning ? { warning: r.warning } : {}) } : { ok: false, error: r.error };
  });

  // Người dùng tự bật lại module trong Cài đặt khi đang ở chế độ an toàn: cập nhật danh sách (hết danh sách = thoát chế độ an toàn).
  f.onSettings((next) => {
    const w = JSON.stringify(wantPermission());
    if (w !== wanted) { wanted = w; changed(); } // cảnh báo thiếu hook xin quyền theo cài đặt mới
    if (!safe) return;
    const s = syncSafeWithModules(safe, next.modules);
    if (s === safe) return;
    persistSafe(s);
    changed();
  });

  // ---- cổng khởi động (muộn nếu chưa nối vào index.ts) -------------------------------------------------------------------
  return startupGate(true).then(async (r) => {
    safe = r.safe;
    if (r.late && r.safe) await f.host.sync(f.settings().modules).catch((e) => startupLog(`dừng module chế độ an toàn lỗi: ${(e as Error).message}`));
    startSafeRestorer(r, { modules: () => ({ ...f.settings().modules }), apply: modulesApply, onChange: () => { safe = undefined; holdModules(undefined); changed(); } });
    if (r.enteredSafe && r.safe) setTimeout(() => { void explainSafeMode(r.safe!); }, 1500).unref();
    else if (r.safe && Notification.isSupported()) {
      // Còn ở chế độ an toàn từ lần trước: một thông báo nhẹ; bấm vào để xem giải thích và bật lại tất cả.
      setTimeout(() => {
        try {
          const info = safe;
          if (!info) return;
          const n = new Notification({ title: safeNotice(info, vi()).title, body: vi() ? `${info.disabled.length} module đang tạm tắt và sẽ tự bật lại khi app chạy ổn. Bấm để bật lại ngay.` : `${info.disabled.length} module(s) are temporarily off and will turn back on once the app runs steadily. Click to turn them on now.` });
          n.on("click", () => { if (safe) void explainSafeMode(safe); });
          n.show();
        } catch { /* không có thông báo thì thôi */ }
      }, 4000).unref();
    }
    const cfg = startupConfig();
    if (cfg.checkHooks) setTimeout(() => { void hookCheck(); }, HOOK_CHECK_DELAY_MS).unref();
  });

  async function explainSafeMode(info: SafeInfo): Promise<void> {
    const n = safeNotice(info, vi());
    let exit = false;
    try {
      if (!app.isPackaged && process.env.AGENT_ISLAND_STARTUP_ASK) exit = process.env.AGENT_ISLAND_STARTUP_ASK === "exit-safe"; // chỉ bản dev (thử tự động)
      else exit = (await dialog.showMessageBox({ type: "warning", title: n.title, message: n.message, detail: n.detail, buttons: [n.exitLabel, n.keepLabel], defaultId: 1, cancelId: 1, noLink: true })).response === 0;
    } catch (e) { startupLog(`hộp thoại chế độ an toàn lỗi: ${(e as Error).message}`); }
    if (exit && safe) { const modules = exitSafe(safe, f.settings().modules); persistSafe(undefined); await modulesApply(modules); changed(); }
  }

  async function hookCheck(): Promise<void> {
    try {
      await runHookCheck({
        paths: hookPaths(), declines: createDeclineStore(join(DATA_DIR, "hooks-repair.json"), startupLog), repair: { copyHook }, log: startupLog,
        ask: async (c) => {
          const n = driftNotice(c.drift, tilde(c.file), vi());
          if (!app.isPackaged && process.env.AGENT_ISLAND_STARTUP_ASK && ["update", "later", "never"].includes(process.env.AGENT_ISLAND_STARTUP_ASK)) return process.env.AGENT_ISLAND_STARTUP_ASK as RepairChoice; // chỉ bản dev
          const r = await dialog.showMessageBox({ type: "question", title: n.title, message: n.message, detail: n.detail, buttons: [n.updateLabel, n.laterLabel, n.neverLabel], defaultId: 0, cancelId: 1, noLink: true });
          return (["update", "later", "never"] as const)[r.response] ?? "later";
        },
      });
      changed();
    } catch (e) { startupLog(`kiểm hook lỗi: ${(e as Error).message}`); }
  }
}
