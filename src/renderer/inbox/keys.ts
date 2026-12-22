// Phím tắt của tab Hộp thư. Chỉ được gắn vào onKeyDown của gốc tab (nhận phím khi tab đang có focus),
// không đăng ký listener toàn cục, nên không chiếm phím của app khác. Test: tests/inbox-ui/keys-health.test.ts.

export type KeyAct = "next" | "prev" | "handled" | "snooze" | "open";

export interface KeyInput { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean; /** Đang gõ trong input/textarea/contenteditable. */ inField: boolean; /** Phím đang được giữ (tự lặp). */ repeat?: boolean }

export function keyAction(e: KeyInput): KeyAct | null {
  if (e.inField || e.ctrlKey || e.altKey || e.metaKey) return null;
  switch (e.key) {
    case "j": case "J": case "ArrowDown": return "next";
    case "k": case "K": case "ArrowUp": return "prev";
    // Giữ phím không được xử lý/hoãn hàng loạt tin.
    case "e": case "E": return e.repeat ? null : "handled";
    case "h": case "H": return e.repeat ? null : "snooze";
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

/** Duyệt danh sách nút bằng bàn phím (Lịch, Thông báo): ↑/↓ di chuyển, Home/End nhảy đầu/cuối, không vòng lại. Trả chỉ số mới hoặc null nếu không phải phím điều hướng. */
export function listNavTarget(index: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  const cur = index < 0 ? 0 : index;
  switch (key) {
    case "ArrowDown": return index < 0 ? 0 : Math.min(count - 1, cur + 1);
    case "ArrowUp": return index < 0 ? count - 1 : Math.max(0, cur - 1);
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}

/** Gắn vào onKeyDown của khung chứa: chuyển focus giữa các phần tử khớp `selector` (bỏ qua phần tử bị vô hiệu). Trả true nếu đã xử lý phím. */
export function navigateFocus(e: { key: string; target: EventTarget | null; preventDefault(): void }, root: HTMLElement | null, selector: string): boolean {
  const from = (e.target as HTMLElement | null)?.closest?.(selector) as HTMLElement | null | undefined;
  if (!root || !from || !root.contains(from)) return false;
  const list = [...root.querySelectorAll<HTMLElement>(selector)].filter((x) => !(x as HTMLButtonElement).disabled);
  const to = listNavTarget(list.indexOf(from), e.key, list.length);
  if (to === null) return false;
  e.preventDefault();
  list[to]?.focus();
  return true;
}
