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

/** So sánh hai phím tắt không phân biệt thứ tự/hoa thường. */
export function sameAccelerator(a: string, b: string): boolean {
  const n = (s: string) => s.split("+").map((x) => x.trim().toLowerCase()).filter(Boolean).sort().join("+");
  return !!a && !!b && n(a) === n(b);
}
