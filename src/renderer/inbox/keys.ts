// Phím tắt của tab Hộp thư. Chỉ được gắn vào onKeyDown của gốc tab (nhận phím khi tab đang có focus),
// không đăng ký listener toàn cục, nên không chiếm phím của app khác. Test: tests/inbox-ui/keys-health.test.ts.

export type KeyAct = "next" | "prev" | "handled" | "snooze" | "open";

export interface KeyInput { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean; /** Đang gõ trong input/textarea/contenteditable. */ inField: boolean }

export function keyAction(e: KeyInput): KeyAct | null {
  if (e.inField || e.ctrlKey || e.altKey || e.metaKey) return null;
  switch (e.key) {
    case "j": case "J": case "ArrowDown": return "next";
    case "k": case "K": case "ArrowUp": return "prev";
    case "e": case "E": return "handled";
    case "h": case "H": return "snooze";
    case "Enter": return "open";
    default: return null;
  }
}

/** Dịch chọn trong [0, count); -1 = chưa chọn (bước đầu tiên chọn hàng 0). */
export function moveSelection(index: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  if (index < 0) return 0;
  return Math.max(0, Math.min(count - 1, index + delta));
}

export function isFieldTarget(t: EventTarget | null): boolean {
  const el = t as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el || typeof el.tagName !== "string") return false;
  return el.isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}
