import { globalShortcut, ipcMain, screen } from "electron";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { install, uninstall } from "../../cli/hooks-config";
import { deployPsHook } from "../../cli/ps-hook";
import { displayLabel, hookInstalledText, hookRemovedText } from "../../core/labels";
import { CLAUDE_SETTINGS, DATA_DIR } from "../paths";
import { hasKeyCached } from "../modules/assistant";
import { restoreHeldHotkeys } from "../cu/held-hotkeys";
import { mergeFeatures } from "../settings-fragments";
import type { Settings } from "../settings";
import { alive } from "../integrate";
import { ctx, inTempDir, mods, store } from "./context";
import { hooksStatus } from "./enrich";
import { setSystemWatch } from "../modules/system";
import { hotkeyRegistry, hotkeyReport, registerHotkeys, testHotkey } from "./hotkeys";
import { applySettings } from "./settings-apply";
import { snapshot } from "./snapshot";
import { hookJsSource } from "./windows";
import { prefAfterUserToggle } from "../../core/first-run";
import { markFirstRunDone } from "../first-run";

/** IPC cài đặt: system:snooze, settings:*, glass:preview, hotkeys:*, hooks:*. */
export function registerSettingsIpc() {
  const h = ipcMain.handle.bind(ipcMain);
  h("system:watch", (_e, on: unknown) => setSystemWatch(on === true));
  h("system:snooze", (_e, minutes: number) => applySettings({ ...ctx.settings, systemAlertSnoozeUntil: Date.now() + minutes * 60_000 }));

  h("settings:get", () => ({
    settings: ctx.settings,
    displays: screen.getAllDisplays().map((d, i) => ({ id: d.id, label: displayLabel(ctx.settings.language, i, d.size.width, d.size.height, d.id === screen.getPrimaryDisplay().id) })),
    hooks: hooksStatus(),
    // Danh sách để đổi tên/ẩn: bỏ thư mục nháp tạm (của công cụ khác) và thư mục làm việc riêng của trợ lý.
    projects: [...new Set(store.all().filter((s) => !/assistant-cwd/i.test(s.cwd ?? "") && !inTempDir(s.cwd)).map((s) => s.projectName))],
    moduleInfo: mods.host.status(),
    hotkeyFailed: ctx.hotkeyFailed,
    hasApiKey: hasKeyCached(),
    featureErrors: Object.fromEntries(Object.entries(ctx.featureStatus).flatMap(([id, st]) => (st.ok ? [] : [[id, st.error]]))),
  }));
  // Gộp module theo từng khóa: bật/tắt hai module liên tiếp không làm mất thay đổi trước.
  h("glass:preview", (_e, p: Record<string, unknown>) => {
    const n = (k: "glassBlur" | "glassTint" | "glassShine", lo: number, hi: number) => (typeof p?.[k] === "number" && Number.isFinite(p[k]) ? { [k]: Math.min(hi, Math.max(lo, Math.round(p[k] as number))) } : {});
    ctx.glassPreview = p ? { ...ctx.glassPreview, ...n("glassBlur", 0, 40), ...n("glassTint", 35, 100), ...n("glassShine", 0, 100) } : {};
    // Gửi thẳng, không đợi debounce 30 ms: thanh trượt phải mượt.
    if (alive(ctx.island)) ctx.island.webContents.send("state", snapshot());
  });
  // Đang ghi phím tắt mới: tạm nhả các phím tắt toàn cục để bấm đúng tổ hợp cũ không kích hoạt chức năng.
  // unregisterAll() cũng gỡ phím dừng khẩn cấp của Điều khiển máy (đang có phiên): đăng ký lại ngay, không để hở khoảng nào không có phím dừng.
  // Cửa sổ Cài đặt đóng giữa chừng khi đang ghi thì renderer không kịp gọi resume: main tự đăng ký lại.
  let paused = false;
  // Gỡ listener "closed" cũ trước khi gắn lại / sau khi resume: mỗi lần ghi phím không được để lại thêm một listener (cảnh báo MaxListeners sau ~10 lần ghi).
  const resume = () => { ctx.settingsWin?.removeListener("closed", resume); if (!paused) return; paused = false; registerHotkeys(); restoreHeldHotkeys(); };
  h("hotkeys:pause", () => { paused = true; hotkeyRegistry.releaseAll(); globalShortcut.unregisterAll(); restoreHeldHotkeys(); ctx.settingsWin?.removeListener("closed", resume); ctx.settingsWin?.once("closed", resume); return true; });
  h("hotkeys:resume", () => { resume(); return true; });
  // Trạng thái thật của từng phím (đọc lại isRegistered) và nút "Thử".
  h("hotkeys:status", () => hotkeyReport());
  h("hotkeys:test", (_e, id: unknown) => (typeof id === "string" ? testHotkey(id) : { ok: false, ran: false, status: hotkeyReport() }));
  // features: vá theo từng namespace và kiểm tra bằng validate() của mảnh cài đặt tương ứng.
  h("settings:set", async (_e, patch: Partial<Settings>) => {
    const next = { ...ctx.settings, ...patch, ...(patch.modules ? { modules: { ...ctx.settings.modules, ...patch.modules } } : {}), features: patch.features ? mergeFeatures(ctx.settings.features, patch.features) : ctx.settings.features };
    // Công tắc Agent do NGƯỜI DÙNG đổi (Cài đặt / Hướng dẫn): nhớ lựa chọn. Tắt tay thì không bao giờ tự bật lại (core/first-run.ts).
    next.agentsPref = prefAfterUserToggle(ctx.settings.modules.agents === true, next.modules.agents === true, ctx.settings.agentsPref ?? "unset");
    const restartNeeded = await applySettings(next);
    if (patch.onboarded === true) markFirstRunDone();
    return { restartNeeded };
  });
  h("hooks:install", (_e, permissions: boolean) => {
    try {
      mkdirSync(DATA_DIR, { recursive: true });
      const target = join(DATA_DIR, "hook.js");
      copyFileSync(hookJsSource(), target);
      if (process.platform === "win32") deployPsHook(hookJsSource(), DATA_DIR);
      const r = install(CLAUDE_SETTINGS, target, permissions);
      // Có cảnh báo = hook đã ghi nhưng KHÔNG chạy được: không báo thành công.
      return { ok: !r.warning, message: hookInstalledText(ctx.settings.language, r.backup, r.warning, r.runtime) };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  h("hooks:uninstall", () => {
    try { const r = uninstall(CLAUDE_SETTINGS); return { ok: true, message: hookRemovedText(ctx.settings.language, r.changed, r.backup) }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
}
