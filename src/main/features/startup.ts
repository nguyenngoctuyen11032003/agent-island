import { app, dialog, Notification } from "electron";
import { copyFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { exitSafe, enableOne, moduleLabel, safeNotice, syncSafeWithModules, type SafeInfo } from "../../core/startup-safe";
import { isAutostartLaunch } from "../../core/startup-delay";
import { driftNotice, type HookAgent, type RepairChoice } from "../../core/startup-hooks";
import { applyAutostart, electronAutostart } from "../autostart";
import { applySettings } from "../app/settings-apply";
import { hookJsSource } from "../app/windows";
import { checkHooks, repairHook, type HookPaths } from "../hooks-repair/check";
import { createDeclineStore, runHookCheck } from "../hooks-repair/flow";
import type { FeatureContext } from "../ipc-registry";
import { CLAUDE_SETTINGS, CODEX_HOOKS, DATA_DIR } from "../paths";
import { lastGate, runStateStore, startupConfig, startupGate } from "../startup";

/**
 * Feature "startup" (Gói 12 / g12-install). Tiền tố IPC `startup:`:
 *   startup:status → { guard, verdict, safe | null, autostart:{ delaySec, launchedAtLogin, delayedMs }, hooks:[{agent,file,state,reasons,withPermission}] }
 *   startup:exit-safe → thoát chế độ an toàn (bật lại mọi module đã tắt về đúng như cũ) · startup:enable-module(id) → bật lại MỘT module
 *   startup:hooks-repair(agent) → người dùng bấm "Cập nhật hook" (đồng ý rõ ràng): sửa có sao lưu
 *   Sự kiện: `startup:changed` (cùng dạng startup:status). Chỉ HỎI/bấm mới ghi vào cấu hình của công cụ khác; không timer thường trú.
 * Việc ở đây: (1) bảo đảm cổng khởi động đã chạy (nếu index.ts chưa nối thì chạy muộn), (2) hộp thoại giải thích chế độ an toàn,
 * (3) giữ mục tự khởi động đúng cờ trễ, (4) kiểm hook sau khi khởi động xong (không chặn).
 */
const HOOK_CHECK_DELAY_MS = 6000;
const AGENTS: readonly HookAgent[] = ["claude", "codex"];

const tilde = (p: string) => { const h = homedir(); return h && p.toLowerCase().startsWith(h.toLowerCase()) ? "~" + p.slice(h.length).replace(/\\/g, "/") : p; };

export function register(f: FeatureContext): void | Promise<void> {
  const vi = () => f.settings().language !== "en";
  const hookPaths = (): HookPaths => ({ claudeSettings: CLAUDE_SETTINGS, codexHooks: CODEX_HOOKS, hookTarget: join(DATA_DIR, "hook.js") });
  const copyHook = () => { const t = join(DATA_DIR, "hook.js"); mkdirSync(dirname(t), { recursive: true }); copyFileSync(hookJsSource(), t); };
  let safe: SafeInfo | undefined;

  const persistSafe = (next: SafeInfo | undefined) => {
    safe = next;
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
      hooks: checkHooks(hookPaths()).map((c) => ({ agent: c.agent, file: tilde(c.file), state: c.drift?.state ?? "unreadable", reasons: c.drift?.reasons ?? [], withPermission: c.drift?.withPermission ?? false })),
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
    if (!safe) return;
    const s = syncSafeWithModules(safe, next.modules);
    if (s === safe) return;
    persistSafe(s);
    changed();
  });

  // Tự khởi động: giữ mục đúng cờ trễ (index.ts cũ ghi mục không có cờ mỗi lần mở/lưu; ghi lại ngay sau đó). Chỉ ghi khi cần.
  const reassertLogin = () => {
    if (process.platform !== "win32") return;
    const r = applyAutostart(electronAutostart(app), !!f.settings().autostart);
    if (!r.ok) f.log(`tự khởi động: ${r.error}`);
  };
  f.onSettings((n, p) => { if (n.autostart !== p.autostart) reassertLogin(); });
  if (app.isPackaged) reassertLogin();

  // ---- cổng khởi động (muộn nếu chưa nối vào index.ts) -------------------------------------------------------------------
  return startupGate(true).then(async (r) => {
    safe = r.safe;
    if (r.late && r.safe) await f.host.sync(f.settings().modules).catch((e) => f.log(`dừng module chế độ an toàn lỗi: ${(e as Error).message}`));
    if (r.enteredSafe && r.safe) setTimeout(() => { void explainSafeMode(r.safe!); }, 1500).unref();
    else if (r.safe && Notification.isSupported()) {
      const n = safeNotice(r.safe, vi());
      setTimeout(() => { try { new Notification({ title: n.title, body: vi() ? `${r.safe!.disabled.length} module đang tạm tắt. Mở Cài đặt › Tính năng để bật lại.` : `${r.safe!.disabled.length} module(s) are temporarily off. Open Settings › Features to turn them back on.` }).show(); } catch { /* không có thông báo thì thôi */ } }, 4000).unref();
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
    } catch (e) { f.log(`hộp thoại chế độ an toàn lỗi: ${(e as Error).message}`); }
    if (exit && safe) { const modules = exitSafe(safe, f.settings().modules); persistSafe(undefined); await modulesApply(modules); changed(); }
  }

  async function hookCheck(): Promise<void> {
    try {
      await runHookCheck({
        paths: hookPaths(), declines: createDeclineStore(join(DATA_DIR, "hooks-repair.json"), (m) => f.log(m)), repair: { copyHook }, log: (m) => f.log(m),
        ask: async (c) => {
          const n = driftNotice(c.drift, tilde(c.file), vi());
          if (!app.isPackaged && process.env.AGENT_ISLAND_STARTUP_ASK && ["update", "later", "never"].includes(process.env.AGENT_ISLAND_STARTUP_ASK)) return process.env.AGENT_ISLAND_STARTUP_ASK as RepairChoice; // chỉ bản dev
          const r = await dialog.showMessageBox({ type: "question", title: n.title, message: n.message, detail: n.detail, buttons: [n.updateLabel, n.laterLabel, n.neverLabel], defaultId: 0, cancelId: 1, noLink: true });
          return (["update", "later", "never"] as const)[r.response] ?? "later";
        },
      });
      changed();
    } catch (e) { f.log(`kiểm hook lỗi: ${(e as Error).message}`); }
  }
}
