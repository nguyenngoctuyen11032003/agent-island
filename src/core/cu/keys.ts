/**
 * Phím tổ hợp: "ctrl+shift+t", "alt+tab", "enter", "f5". Chuẩn hoá tên, đổi sang mã phím ảo Windows (VK) cho helper SendInput.
 * THUẦN. Tên phím khác bảng này bị từ chối (không có đường "gửi mã tùy ý").
 */
import { LIMITS } from "./types";

export const MODIFIERS = ["ctrl", "alt", "shift", "win"] as const;
export type Modifier = (typeof MODIFIERS)[number];

const ALIASES: Record<string, string> = {
  control: "ctrl", ctl: "ctrl", option: "alt", opt: "alt", menu: "alt",
  cmd: "win", command: "win", super: "win", meta: "win", windows: "win", lwin: "win", rwin: "win",
  return: "enter", escape: "esc", " ": "space", spacebar: "space", bksp: "backspace", del: "delete", ins: "insert",
  pgup: "pageup", pgdn: "pagedown", pgdown: "pagedown", arrowup: "up", arrowdown: "down", arrowleft: "left", arrowright: "right",
  plus: "=", minus: "-", comma: ",", period: ".", dot: ".", slash: "/", backslash: "\\", semicolon: ";", quote: "'", backtick: "`", grave: "`",
  lbracket: "[", rbracket: "]", capslock: "capslock",
};

const FIXED_VK: Record<string, number> = {
  ctrl: 0x11, alt: 0x12, shift: 0x10, win: 0x5b,
  enter: 0x0d, esc: 0x1b, tab: 0x09, space: 0x20, backspace: 0x08, delete: 0x2e, insert: 0x2d,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  "-": 0xbd, "=": 0xbb, ",": 0xbc, ".": 0xbe, "/": 0xbf, ";": 0xba, "'": 0xde, "[": 0xdb, "]": 0xdd, "\\": 0xdc, "`": 0xc0,
  printscreen: 0x2c, capslock: 0x14,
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

/** "Ctrl + Shift + T" → keys ["ctrl","shift","t"] (bộ sửa đổi trước, phím chính cuối), vks tương ứng. */
export function parseKeyCombo(input: unknown): KeyParse {
  if (typeof input !== "string") return { ok: false, message: "keys must be a string such as \"ctrl+c\"" };
  if (input.length === 0 || input.length > 64) return { ok: false, message: "keys must be 1-64 characters" };
  // "+" tách phím; chuỗi đúng là "+" (hoặc kết thúc bằng "++") nghĩa là phím dấu cộng.
  const parts = input === "+" ? ["plus"] : input.endsWith("++") ? [...input.slice(0, -2).split("+"), "plus"] : input.split("+");
  if (parts.length > LIMITS.maxKeys) return { ok: false, message: `at most ${LIMITS.maxKeys} keys in a combination` };
  const mods = new Set<string>();
  let main: string | null = null;
  for (const raw of parts) {
    const cleaned = raw.trim().toLowerCase();
    const k = ALIASES[cleaned] ?? ALIASES[raw] ?? cleaned;
    if (k === "") return { ok: false, message: "empty key name in combination" };
    if (vkOf(k) === null) return { ok: false, message: `unknown key "${raw.trim().slice(0, 20)}"` };
    if (isModifier(k)) { if (mods.has(k)) return { ok: false, message: `duplicate modifier "${k}"` }; mods.add(k); continue; }
    if (main !== null) return { ok: false, message: "only one non-modifier key is allowed in a combination" };
    main = k;
  }
  const keys = [...MODIFIERS.filter((m) => mods.has(m)), ...(main !== null ? [main] : [])];
  if (keys.length === 0) return { ok: false, message: "no key given" };
  return { ok: true, keys, vks: keys.map((k) => vkOf(k) as number) };
}
