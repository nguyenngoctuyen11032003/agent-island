/**
 * Phím tắt DỪNG KHẨN CẤP toàn cục. THUẦN. Phải đủ khó bấm nhầm và KHÔNG đụng phím hệ thống/thường dùng:
 * ≥ 2 phím sửa đổi trong đó có Ctrl hoặc Alt, không có Win/Meta, phím chính là chữ/số/F1–F24; không phải tổ hợp hệ thống.
 */
import { isValidAccelerator } from "../hotkey";

export const DEFAULT_STOP_HOTKEY = "Ctrl+Alt+Shift+S";

const MOD_CANON: Record<string, string> = { ctrl: "Ctrl", control: "Ctrl", commandorcontrol: "Ctrl", cmdorctrl: "Ctrl", alt: "Alt", option: "Alt", shift: "Shift" };
const FORBIDDEN = new Set(["ctrl+alt+delete", "ctrl+alt+del", "alt+f4", "ctrl+shift+esc", "ctrl+alt+tab", "alt+tab", "ctrl+alt+esc"]);

export type StopHotkeyCheck = { ok: true; accelerator: string } | { ok: false; reason: "invalid" | "weak" | "system" | "meta" };

export function checkStopHotkey(v: unknown): StopHotkeyCheck {
  if (typeof v !== "string" || v === "" || !isValidAccelerator(v)) return { ok: false, reason: "invalid" };
  const parts = v.split("+");
  const key = parts.pop() ?? "";
  const mods: string[] = [];
  for (const p of parts) {
    const low = p.toLowerCase();
    if (low === "super" || low === "meta" || low === "command" || low === "cmd") return { ok: false, reason: "meta" };
    const c = MOD_CANON[low];
    if (!c) return { ok: false, reason: "invalid" };
    mods.push(c);
  }
  const uniq = [...new Set(mods)];
  if (uniq.length < 2 || !(uniq.includes("Ctrl") || uniq.includes("Alt"))) return { ok: false, reason: "weak" };
  if (!/^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4]))$/.test(key)) return { ok: false, reason: "invalid" };
  const canonMods = ["Ctrl", "Alt", "Shift"].filter((m) => uniq.includes(m));
  const norm = [...canonMods, key].join("+");
  if (FORBIDDEN.has(norm.toLowerCase())) return { ok: false, reason: "system" };
  return { ok: true, accelerator: norm };
}
