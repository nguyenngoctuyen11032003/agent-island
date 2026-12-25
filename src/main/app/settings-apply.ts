import { app } from "electron";
import { fragmentOf } from "../settings-fragments";
import peeksSettings from "../settings-fragments/peeks";
import { saveSettings, type Settings } from "../settings";
import { layoutFor, pickDisplay, positionWindow } from "../window";
import { boundOrb } from "../placement";
import { alive } from "../integrate";
import { resolveLanguage, sanitizeMotion, sanitizeTabIds } from "../../core/prefs";
import { HOTKEY_KEYS, isValidAccelerator } from "../../core/hotkey";
import { sanitizePowerMode } from "../../core/power";
import { isAgentsPref } from "../../core/first-run";
import { canRegisterAutostart, setUserAutostart } from "../autostart";
import { broker, ctx, log, modOn, mods, settingsListeners, store } from "./context";
import { registerHotkeys } from "./hotkeys";
import { pushState, snapshot } from "./snapshot";

export const clampInt = (v: unknown, lo: number, hi: number, d: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
/** Giá trị số sai (ô trống = 0, NaN, quá lớn) không bao giờ được lưu. */
export function sanitize(n: Settings, prev: Settings): Settings {
  return {
    ...n,
    port: clampInt(n.port, 1024, 65535, prev.port),
    collapseSec: clampInt(n.collapseSec, 2, 60, prev.collapseSec),
    staleSec: clampInt(n.staleSec, 30, 3600, prev.staleSec),
    cpuThreshold: clampInt(n.cpuThreshold, 50, 100, prev.cpuThreshold),
    ramThreshold: clampInt(n.ramThreshold, 50, 100, prev.ramThreshold),
    focusMinutes: clampInt(n.focusMinutes, 1, 180, prev.focusMinutes),
    breakMinutes: clampInt(n.breakMinutes, 1, 60, prev.breakMinutes),
    notchOffset: clampInt(n.notchOffset, -300, 300, prev.notchOffset),
    assistantDailyTokens: clampInt(n.assistantDailyTokens, 0, 1e9, prev.assistantDailyTokens),
    glassBlur: clampInt(n.glassBlur, 0, 40, prev.glassBlur),
    glassTint: clampInt(n.glassTint, 35, 100, prev.glassTint),
    glassShine: clampInt(n.glassShine, 0, 100, prev.glassShine),
    voiceQuality: (["auto", "fast", "accurate"] as const).includes(n.voiceQuality) ? n.voiceQuality : prev.voiceQuality,
    voiceEngine: (["auto", "windows", "whisper"] as const).includes(n.voiceEngine) ? n.voiceEngine : prev.voiceEngine,
    voiceMic: typeof n.voiceMic === "string" ? n.voiceMic.slice(0, 200) : prev.voiceMic,
    voiceNoise: !!n.voiceNoise,
    voiceGpu: n.voiceGpu !== false,
    openOnHover: n.openOnHover !== false,
    passThrough: n.passThrough === true,
    motion: sanitizeMotion(n.motion),
    languageAuto: n.languageAuto === true,
    language: resolveLanguage(n.languageAuto === true, n.language === "en" ? "en" : "vi", systemLanguages()),
    tabOrder: sanitizeTabIds(n.tabOrder),
    hiddenTabs: sanitizeTabIds(n.hiddenTabs),
    pinnedTabs: sanitizeTabIds(n.pinnedTabs),
    shelfKeep: n.shelfKeep !== false,
    doubleCtrl: n.doubleCtrl === true,
    // Phím tắt từ renderer (settings:set): chỉ nhận "" hoặc tổ hợp hợp lệ, sai thì giữ giá trị cũ.
    ...(Object.fromEntries(HOTKEY_KEYS.map((k) => [k, isValidAccelerator(n[k]) ? n[k] : prev[k]])) as Pick<Settings, (typeof HOTKEY_KEYS)[number]>),
    powerSaver: sanitizePowerMode(n.powerSaver, prev.powerSaver),
    agentsPref: isAgentsPref(n.agentsPref) ? n.agentsPref : prev.agentsPref ?? "unset",
  };
}

/** Ngôn ngữ ưu tiên của Windows (app.getPreferredSystemLanguages; lỗi thì rỗng → giữ lựa chọn). */
function systemLanguages(): string[] {
  try { return app.getPreferredSystemLanguages(); } catch { return []; }
}

export async function applySettings(raw: Settings) {
  const next = sanitize(raw, ctx.settings);
  ctx.glassPreview = {};
  // Tắt duyệt quyền từ island: trả các yêu cầu đang giữ về terminal ngay, không để hook treo tới hết giờ.
  if (ctx.settings.approveFromIsland && modOn("agents") && (!next.approveFromIsland || next.modules.agents === false)) broker.releaseAll();
  const portChanged = next.port !== ctx.settings.port;
  const modulesChanged = JSON.stringify(next.modules) !== JSON.stringify(ctx.settings.modules);
  const prev = ctx.settings;
  ctx.settings = next;
  saveSettings(ctx.settings);
  store.staleMs = ctx.settings.staleSec * 1000;
  if (prev.storePrompt && !ctx.settings.storePrompt) store.forgetPrompts();
  if (prev.autostart !== ctx.settings.autostart) { try { setUserAutostart(app, ctx.settings.autostart, canRegisterAutostart({ isPackaged: app.isPackaged, env: process.env, platform: process.platform })); } catch (e) { log(`[autostart] ${(e as Error).message}`); } }
  if (alive(ctx.island)) ctx.island.setContentProtection(ctx.settings.hideFromCapture);
  registerHotkeys();
  if (prev.display !== next.display && boundOrb()?.active) boundOrb()!.moveTo(pickDisplay(next).id);
  if (alive(ctx.island)) {
    if (ctx.placement) ctx.placement.refresh(); else positionWindow(ctx.island, ctx.settings);
    // Đổi căn lề: cửa sổ vừa dời, gửi ngay bố cục mới (không chờ nhịp gộp của pushState) để island không nhảy hai bước.
    const d = pickDisplay(next);
    if (layoutFor(d, prev).contentAlign !== layoutFor(d, next).contentAlign) ctx.island.webContents.send("state", snapshot());
  }
  syncBackground();
  if (modulesChanged) await mods.host.sync(ctx.settings.modules);
  if (prev.powerSaver !== ctx.settings.powerSaver) mods.powerMod.refresh();
  for (const l of settingsListeners) l(ctx.settings, prev); // registry đã bọc try/catch cho từng feature
  pushState();
  return portChanged;
}

/** Tiến trình nền tuỳ chọn: tránh toàn màn hình (Cài đặt › Peeks) và Ctrl hai lần. Bật/tắt theo cài đặt, gọi lại an toàn. */
export function syncBackground() {
  if (ctx.fullscreenWatch) {
    if (fragmentOf(ctx.settings, peeksSettings).avoidFullscreen) { ctx.fullscreenWatch.start(); ctx.fullscreenWatch.refresh(); }
    else ctx.fullscreenWatch.stop();
  }
  if (ctx.settings.doubleCtrl) mods.doubleCtrl.start(); else mods.doubleCtrl.stop();
}
