/**
 * Phím tổ hợp: "ctrl+shift+t", "alt+tab", "enter", "f5" và tên kiểu xdotool ("Return", "Page_Down", "super", "ctrl+Tab", "Control_L"…).
 * Chuỗi phím cách nhau bằng dấu cách ("Down Down Return") = nhấn lần lượt. Chuẩn hoá tên, đổi sang mã phím ảo Windows (VK) cho helper SendInput.
 * THUẦN. Tên phím khác bảng này bị từ chối (không có đường "gửi mã tùy ý").
 */
import { LIMITS } from "./types";

export const MODIFIERS = ["ctrl", "alt", "shift", "win"] as const;
export type Modifier = (typeof MODIFIERS)[number];

const ALIASES: Record<string, string> = {
  control: "ctrl", ctl: "ctrl", control_l: "ctrl", control_r: "ctrl", ctrl_l: "ctrl", ctrl_r: "ctrl", option: "alt", opt: "alt", alt_l: "alt", alt_r: "alt", alt_gr: "alt",
  shift_l: "shift", shift_r: "shift", iso_left_tab: "tab",
  cmd: "win", command: "win", super: "win", meta: "win", windows: "win", lwin: "win", rwin: "win", super_l: "win", super_r: "win", win_l: "win", win_r: "win", meta_l: "win", meta_r: "win",
  return: "enter", kp_enter: "enter", escape: "esc", " ": "space", spacebar: "space", bksp: "backspace", del: "delete", ins: "insert",
  pgup: "pageup", pgdn: "pagedown", pgdown: "pagedown", page_up: "pageup", page_down: "pagedown", prior: "pageup", next: "pagedown",
  arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right", print: "printscreen", caps_lock: "capslock",
  menu: "apps", compose: "apps",
  plus: "=", equal: "=", minus: "-", comma: ",", period: ".", dot: ".", slash: "/", backslash: "\\", semicolon: ";", quote: "'", apostrophe: "'", backtick: "`", grave: "`",
  lbracket: "[", rbracket: "]", bracketleft: "[", bracketright: "]", capslock: "capslock",
};

const FIXED_VK: Record<string, number> = {
  ctrl: 0x11, alt: 0x12, shift: 0x10, win: 0x5b,
  enter: 0x0d, esc: 0x1b, tab: 0x09, space: 0x20, backspace: 0x08, delete: 0x2e, insert: 0x2d,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  "-": 0xbd, "=": 0xbb, ",": 0xbc, ".": 0xbe, "/": 0xbf, ";": 0xba, "'": 0xde, "[": 0xdb, "]": 0xdd, "\\": 0xdc, "`": 0xc0,
  printscreen: 0x2c, capslock: 0x14, apps: 0x5d,
};

/** Mã phím ảo của một tên đã chuẩn hoá; null nếu không biết. */
export function vkOf(name: string): number | null {
  const fixed = FIXED_VK[name];
  if (fixed !== undefined) return fixed;
  if (/^[a-z]$/.test(name)) return name.toUpperCase().charCodeAt(0);
  if (/^[0-9]$/.test(name)) return name.charCodeAt(0);
  const f = /^f([1-9]|1\d|2[0-4])$/.exec(name);
  if (f) return 0x6f + Number(f[1]);
  return null;
}

export const isModifier = (k: string): k is Modifier => (MODIFIERS as readonly string[]).includes(k);

export type KeyParse = { ok: true; keys: string[]; vks: number[] } | { ok: false; message: string };

/** "Ctrl + Shift + T" → keys ["ctrl","shift","t"] (bộ sửa đổi trước, phím chính cuối), vks tương ứng. Một chữ cái HOA đứng riêng ("A") = Shift+a (như xdotool). */
export function parseKeyCombo(input: unknown): KeyParse {
  if (typeof input !== "string") return { ok: false, message: "keys must be a string such as \"ctrl+c\"" };
  if (input.length === 0 || input.length > 64) return { ok: false, message: "keys must be 1-64 characters" };
  // "+" tách phím; chuỗi đúng là "+" (hoặc kết thúc bằng "++") nghĩa là phím dấu cộng.
  const parts = input === "+" ? ["plus"] : input.endsWith("++") ? [...input.slice(0, -2).split("+"), "plus"] : input.split("+");
  if (parts.length > LIMITS.maxKeys) return { ok: false, message: `at most ${LIMITS.maxKeys} keys in a combination` };
  const mods = new Set<string>();
  let main: string | null = null;
  for (const raw of parts) {
    const t = raw.trim();
    const cleaned = t.toLowerCase();
    const k = ALIASES[cleaned] ?? ALIASES[raw] ?? cleaned;
    if (k === "") return { ok: false, message: "empty key name in combination" };
    if (vkOf(k) === null) return { ok: false, message: `unknown key "${t.slice(0, 20)}". Use names like ctrl, alt, shift, super, Return, Tab, Escape, BackSpace, Delete, Page_Down, Up, F5, a, 1` };
    if (isModifier(k)) { if (mods.has(k)) return { ok: false, message: `duplicate modifier "${k}"` }; mods.add(k); continue; }
    if (main !== null) return { ok: false, message: "only one non-modifier key is allowed in a combination; to press several keys one after another separate them with spaces (e.g. \"Down Down Return\")" };
    main = k;
    if (/^[A-Z]$/.test(t) && parts.length === 1) mods.add("shift");
  }
  const keys = [...MODIFIERS.filter((m) => mods.has(m)), ...(main !== null ? [main] : [])];
  if (keys.length === 0) return { ok: false, message: "no key given" };
  return { ok: true, keys, vks: keys.map((k) => vkOf(k) as number) };
}

export type KeySeqParse = { ok: true; combos: string[][]; vks: number[][] } | { ok: false; message: string };

/** Chuỗi phím kiểu xdotool: các tổ hợp cách nhau bằng dấu cách, nhấn lần lượt ("ctrl+a Delete", "Down Down Return"). */
export function parseKeySequence(input: unknown): KeySeqParse {
  if (typeof input !== "string") return { ok: false, message: "text must be a string such as \"ctrl+s\" or \"Return\"" };
  if (input.length === 0 || input.length > 200) return { ok: false, message: "the key text must be 1-200 characters" };
  const tokens = input === " " ? ["space"] : input.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return { ok: false, message: "no key given" };
  if (tokens.length > LIMITS.maxKeySeq) return { ok: false, message: `at most ${LIMITS.maxKeySeq} key presses in one call` };
  const combos: string[][] = [], vks: number[][] = [];
  for (const t of tokens) { const r = parseKeyCombo(t); if (!r.ok) return r; combos.push(r.keys); vks.push(r.vks); }
  return { ok: true, combos, vks };
}
