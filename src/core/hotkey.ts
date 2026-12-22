/** Chuyển một phím bấm thành chuỗi phím tắt kiểu Electron ("CommandOrControl+Alt+J"), và hiển thị cho dễ đọc. */
export interface KeyLike { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }

const NAMED: Record<string, string> = {
  Space: "Space", Enter: "Return", NumpadEnter: "Return", Tab: "Tab", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
  Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Insert: "Insert",
  Minus: "-", Equal: "=", Comma: ",", Period: ".", Slash: "/", Backquote: "`", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Backslash: "\\",
  NumpadAdd: "numadd", NumpadSubtract: "numsub", NumpadMultiply: "nummult", NumpadDivide: "numdiv", NumpadDecimal: "numdec",
};
const MODIFIER_CODES = /^(Control|Shift|Alt|Meta|OS)(Left|Right)?$/;

export const isModifierKey = (code: string) => MODIFIER_CODES.test(code);

/** Tên phím chính từ `KeyboardEvent.code` (theo vị trí phím, không phụ thuộc bàn phím tiếng Việt/Telex); null nếu không dùng được. */
export function mainKey(code: string): string | null {
  let m: RegExpExecArray | null;
  if ((m = /^Key([A-Z])$/.exec(code))) return m[1]!;
  if ((m = /^Digit(\d)$/.exec(code))) return m[1]!;
  if ((m = /^Numpad(\d)$/.exec(code))) return `num${m[1]}`;
  if ((m = /^F(\d{1,2})$/.exec(code)) && +m[1]! >= 1 && +m[1]! <= 24) return `F${m[1]}`;
  return NAMED[code] ?? null;
}

export type Captured = { ok: true; accelerator: string } | { ok: false; reason: "modifier-only" | "need-modifier" | "unsupported" };

export function captureAccelerator(e: KeyLike, isMac = false): Captured {
  if (isModifierKey(e.code)) return { ok: false, reason: "modifier-only" };
  const key = mainKey(e.code);
  if (!key) return { ok: false, reason: "unsupported" };
  const mods: string[] = [];
  if (isMac) { if (e.metaKey) mods.push("CommandOrControl"); if (e.ctrlKey) mods.push("Control"); }
  else { if (e.ctrlKey) mods.push("CommandOrControl"); if (e.metaKey) mods.push("Super"); }
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  // Phím đơn / chỉ Shift sẽ chặn việc gõ chữ ở mọi ứng dụng: bắt buộc có Ctrl/Alt/Win, trừ phím F.
  const strong = e.ctrlKey || e.altKey || e.metaKey;
  if (!strong && !/^F\d+$/.test(key)) return { ok: false, reason: "need-modifier" };
  return { ok: true, accelerator: [...mods, key].join("+") };
}

export function prettyAccelerator(acc: string, isMac = false): string {
  return acc.split("+").map((p) => (p === "CommandOrControl" ? (isMac ? "⌘" : "Ctrl") : p === "Super" ? (isMac ? "⌘" : "Win") : p === "Return" ? "Enter" : p)).join(" + ");
}

/**
 * So sánh hai phím tắt không phân biệt thứ tự/hoa thường và các tên khác nhau của cùng một phím bổ trợ:
 * trên Windows/Linux CommandOrControl = CmdOrCtrl = Control = Ctrl; Option = Alt; Meta = Super.
 * Trên macOS CommandOrControl là Cmd (khác Control); Cmd/Command luôn giữ riêng (không phải Ctrl trên Windows).
 */
export function sameAccelerator(a: string, b: string, isMac = false): boolean {
  const ALIAS: Record<string, string> = {
    commandorcontrol: isMac ? "cmd" : "ctrl", cmdorctrl: isMac ? "cmd" : "ctrl", control: "ctrl", command: "cmd", option: "alt", meta: "super",
  };
  const n = (s: string) => s.split("+").map((x) => { const t = x.trim().toLowerCase(); return ALIAS[t] ?? t; }).filter(Boolean).sort().join("+");
  return !!a && !!b && n(a) === n(b);
}

/* ----------------------------------------------------------- Phím tắt mặc định */

/** Các khóa cài đặt là phím tắt toàn cục (thứ tự = thứ tự trong Cài đặt). */
export const HOTKEY_KEYS = ["hotkey", "assistantHotkey", "liveHotkey", "voiceHotkey", "launcherHotkey"] as const;
export type HotkeyKey = (typeof HOTKEY_KEYS)[number];

/**
 * Mặc định (bản 2). Bản cũ (Ctrl+Shift+A, Alt+Space, Ctrl+Alt+L) bị xóa trống vì trùng phím đã có:
 * Alt+Space = menu cửa sổ của Windows / PowerToys Run; Ctrl+Shift+A = tìm tab của Chrome/Edge, CHỮ HOA của Word;
 * Ctrl+Alt+L = ListNum của Word, chữ "ł" trên bàn phím Ba Lan (Ctrl+Alt = AltGr).
 * Bộ mới chỉ dùng Ctrl+Alt+<phím> không thấy trùng với Windows, VS Code, Office, Teams, Zalo, trình duyệt:
 *  - tránh Ctrl+Alt+A (chụp màn hình QQ/WeChat), S (chụp màn hình Zalo), I (Copilot Chat VS Code), B (thanh bên phụ VS Code),
 *    C/R/T/E (©®™€), D/F/M/V/H/N/O/P/U/Y/Z/1-3 (Word), Q (@ trên bàn phím Đức), L/X (Ba Lan), J (Outlook: không phải thư rác).
 * "Nói chuyện trực tiếp" để trống: mở mic liên tục và AI nói lại, nên người dùng tự chọn (Cài đặt › Phím tắt có gợi ý).
 */
export const DEFAULT_HOTKEYS: Readonly<Record<HotkeyKey, string>> = {
  hotkey: "CommandOrControl+Alt+K",
  assistantHotkey: "CommandOrControl+Alt+G",
  liveHotkey: "",
  voiceHotkey: "CommandOrControl+Alt+W",
  launcherHotkey: "CommandOrControl+Alt+Space",
};

/**
 * Áp mặc định bản 2 MỘT LẦN cho config cũ (có cờ hotkeysDefaults2 thì bỏ qua). Không ghi đè lựa chọn của người dùng:
 * chỉ điền khi CẢ năm ô đều trống (dấu vết của lần xóa trống bắt buộc trước đây, người dùng chưa từng tự đặt).
 * Đã tự đặt dù chỉ một phím → coi các ô trống còn lại là chủ ý, giữ nguyên. Trả về cùng đối tượng (đã sửa).
 */
export function applyHotkeyDefaults<T extends Record<string, unknown>>(j: T): T {
  const o = j as Record<string, unknown>;
  if (o.hotkeysDefaults2) return j;
  const untouched = HOTKEY_KEYS.every((k) => typeof o[k] !== "string" || o[k] === "");
  if (untouched) for (const k of HOTKEY_KEYS) o[k] = DEFAULT_HOTKEYS[k];
  o.hotkeysDefaults2 = true;
  return j;
}

const MODS = new Set(["commandorcontrol", "cmdorctrl", "control", "ctrl", "command", "cmd", "alt", "option", "altgr", "shift", "super", "meta"]);
const KEY_RE = /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|num[0-9]|Space|Return|Tab|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|numadd|numsub|nummult|numdiv|numdec|[-=,./`[\]\\;'])$/; // gồm cả dấu \ (phím Backslash do captureAccelerator tạo ra)

/** Kiểm chuỗi phím tắt nhận từ renderer (IPC): "" (tắt) hoặc dạng captureAccelerator tạo ra. */
export function isValidAccelerator(v: unknown): v is string {
  if (v === "") return true;
  if (typeof v !== "string" || v.length > 64) return false;
  const parts = v.split("+");
  const key = parts.pop() ?? "";
  if (!KEY_RE.test(key)) return false;
  if (parts.some((p) => !MODS.has(p.toLowerCase())) || new Set(parts.map((p) => p.toLowerCase())).size !== parts.length) return false;
  // Như captureAccelerator: phải có Ctrl/Alt/Win (Shift đơn sẽ chặn gõ chữ), trừ phím F.
  return parts.some((p) => p.toLowerCase() !== "shift") || /^F\d+$/.test(key);
}
