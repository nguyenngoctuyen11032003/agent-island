import { DEFAULT_HOTKEYS, prettyAccelerator } from "../core/hotkey";

/**
 * Giá trị MẶC ĐỊNH của các cài đặt hiện trên trang Cài đặt (Prompt 16.3: "mỗi cài đặt có mô tả một dòng và giá trị mặc định").
 * Bản sao có chủ đích của `DEFAULTS` ở src/main/settings.ts (renderer không nạp được file main); test
 * tests/settings-ui/defaults.test.ts đọc file main và báo lệch.
 */
export const CORE_DEFAULTS = {
  port: 47631, sound: true, collapseSec: 6, staleSec: 120, storePrompt: true, autostart: false, display: "primary",
  notchOffset: 0, language: "vi", privacyMode: false, hideFromCapture: false, cpuThreshold: 90, ramThreshold: 90, notesDir: "",
  focusMinutes: 25, breakMinutes: 5, assistantModel: "", assistantDailyTokens: 0, theme: "classic", assistantProvider: "cli",
  voiceLang: "vi", voiceQuality: "auto", voiceEngine: "auto", voiceMic: "", voiceNoise: false, voiceGpu: true, assistantWithAgents: true, bargeIn: true,
  speak: false, assistantWeb: false, glass: true, glassBlur: 22, glassTint: 72, glassShine: 60, artTint: true, openOnHover: true,
  passThrough: false, motion: "system", languageAuto: false, shelfKeep: true, doubleCtrl: false, approveFromIsland: false,
  hotkey: DEFAULT_HOTKEYS.hotkey, assistantHotkey: DEFAULT_HOTKEYS.assistantHotkey, liveHotkey: DEFAULT_HOTKEYS.liveHotkey,
  voiceHotkey: DEFAULT_HOTKEYS.voiceHotkey, launcherHotkey: DEFAULT_HOTKEYS.launcherHotkey,
} as const;
export type DefaultKey = keyof typeof CORE_DEFAULTS;

export interface DefaultWords { on: string; off: string; empty: string }
/** Định dạng một giá trị mặc định để hiện cho người dùng: Bật/Tắt, số kèm đơn vị, "(trống)", phím tắt dạng Ctrl + Alt + K. */
export function fmtDefault(v: unknown, w: DefaultWords, unit?: string, labels?: Record<string, string>): string {
  if (typeof v === "boolean") return v ? w.on : w.off;
  if (typeof v === "number") return !unit ? String(v) : unit === "%" || unit.startsWith(" ") ? `${v}${unit}` : `${v} ${unit}`;
  if (typeof v === "string") {
    if (labels && labels[v]) return labels[v]!;
    return v === "" ? w.empty : v;
  }
  return w.empty;
}
/** Phím tắt: hiện "Ctrl + Alt + K" thay vì chuỗi accelerator. */
export function fmtHotkeyDefault(accel: string, w: DefaultWords): string {
  return accel ? prettyAccelerator(accel, false) : w.empty;
}
