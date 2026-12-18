/**
 * Cảnh báo phím tắt trùng phím của hệ điều hành / phím quen thuộc (THUẦN, không chặn: chỉ báo để người dùng cân nhắc).
 *  - "system": Windows giữ riêng hoặc đăng ký toàn cục vô ích/nguy hiểm (Win+…, Alt+Tab, Alt+F4, Ctrl+Alt+Del, Ctrl+Shift+Esc, Ctrl+Esc, Alt+Space…).
 *  - "common": đăng ký toàn cục sẽ chặn một thao tác ai cũng dùng ở MỌI ứng dụng (Ctrl+C/V/X/Z/A/S…, Alt+Enter, Ctrl+Tab…).
 * Đầu vào là chuỗi kiểu Electron ("CommandOrControl+Alt+K").
 */
export type HotkeyWarning = "system" | "common" | null;

const MOD: Record<string, string> = { commandorcontrol: "ctrl", cmdorctrl: "ctrl", control: "ctrl", ctrl: "ctrl", command: "meta", cmd: "meta", super: "meta", meta: "meta", alt: "alt", option: "alt", altgr: "alt", shift: "shift" };

export function parseAccel(acc: string): { mods: Set<string>; key: string } | null {
  if (typeof acc !== "string" || !acc) return null;
  const parts = acc.split("+").map((p) => p.trim()).filter(Boolean);
  const key = (parts.pop() ?? "").toLowerCase();
  if (!key) return null;
  const mods = new Set<string>();
  for (const p of parts) { const m = MOD[p.toLowerCase()]; if (!m) return null; mods.add(m); }
  return { mods, key };
}

const has = (m: Set<string>, ...want: string[]) => m.size === want.length && want.every((w) => m.has(w));

// Ctrl+<chữ> thuần: chỉ coi là "phổ biến" nhóm chỉnh sửa/duyệt; các chữ còn lại ít bị trùng hơn nên không cảnh báo.
const EDIT_CTRL = new Set(["c", "v", "x", "z", "y", "a", "s", "f", "p", "n", "o", "w", "t", "q", "r"]);

export function hotkeyWarning(acc: string): HotkeyWarning {
  const p = parseAccel(acc);
  if (!p) return null;
  const { mods, key } = p;
  if (mods.has("meta")) return "system"; // Win+<phím>: Windows giữ phần lớn và không cho ứng dụng đăng ký (Win+L, Win+D, Win+E…)
  if (has(mods, "alt") && (key === "tab" || key === "f4" || key === "space" || key === "esc" || key === "escape")) return "system";
  if (has(mods, "ctrl", "alt") && (key === "delete" || key === "del" || key === "tab")) return "system";
  if (has(mods, "ctrl", "shift") && (key === "esc" || key === "escape")) return "system";
  if (has(mods, "ctrl") && (key === "esc" || key === "escape")) return "system";
  if (has(mods, "alt") && key === "return") return "common";
  if (has(mods, "ctrl") && (key === "tab" || EDIT_CTRL.has(key))) return "common";
  if (has(mods, "ctrl", "shift") && (key === "tab" || key === "t" || key === "n" || key === "w")) return "common";
  return null;
}

export const HOTKEY_WARNING_TEXT: Record<Exclude<HotkeyWarning, null>, { vi: string; en: string }> = {
  system: { vi: "Tổ hợp này thuộc về Windows nên có thể không hoạt động hoặc gây khó chịu. Nên chọn Ctrl + Alt + phím khác.", en: "Windows reserves this combo, so it may not work or may get in the way. Prefer Ctrl + Alt + another key." },
  common: { vi: "Tổ hợp này là thao tác quen thuộc ở mọi ứng dụng (sao chép, dán…): đặt làm phím toàn cục sẽ chặn nó khắp nơi. Nên thêm Alt.", en: "This is a familiar shortcut in every app (copy, paste…): a global shortcut would block it everywhere. Consider adding Alt." },
};
