// Phím tắt của bảng agent (thuần, test không cần DOM): điều hướng hàng bằng mũi tên (roving tabindex), phím tắt trên hàng, phím tìm kiếm.
// Nguyên tắc a11y: không nuốt phím khi người dùng đang gõ (ô nhập, vùng soạn thảo, bộ gõ IME) và không chiếm tổ hợp có Ctrl/Alt/Meta.
import { isImeKey } from "../../i18n/ime";

export interface KeyInfo { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean; shiftKey: boolean; isComposing?: boolean; keyCode?: number; nativeEvent?: { isComposing?: boolean; keyCode?: number } }

export type RowKeyAction =
  | { type: "nav"; dir: 1 | -1 | "first" | "last" }
  | { type: "open" | "pin" | "hide" | "jump" | "rename" | "snooze" }
  | null;

/**
 * Phím bấm khi tiêu điểm đang ở CHÍNH hàng (`onRow`). Đang gõ ở ô con (đổi tên) thì `onRow = false` và không có gì bị nuốt.
 * `needs`: phiên đang Cần bạn (chỉ khi đó "Z = nhắc lại sau" có nghĩa).
 */
export function rowKeyAction(e: KeyInfo, ctx: { onRow: boolean; needs: boolean }): RowKeyAction {
  if (!ctx.onRow || e.ctrlKey || e.altKey || e.metaKey || isImeKey(e)) return null;
  switch (e.key) {
    case "ArrowDown": return e.shiftKey ? null : { type: "nav", dir: 1 };
    case "ArrowUp": return e.shiftKey ? null : { type: "nav", dir: -1 };
    case "Home": return e.shiftKey ? null : { type: "nav", dir: "first" };
    case "End": return e.shiftKey ? null : { type: "nav", dir: "last" };
    case "Enter": case " ": return e.shiftKey ? null : { type: "open" };
    case "F2": return { type: "rename" };
  }
  switch (e.key.toLowerCase()) {
    case "p": return { type: "pin" };
    case "h": return { type: "hide" };
    case "o": return { type: "jump" };
    case "r": return { type: "rename" };
    case "z": return ctx.needs ? { type: "snooze" } : null;
  }
  return null;
}

/** Phần tử mà người dùng đang gõ chữ vào (phím tắt đơn không được cướp). */
export function isTypingTarget(el: { tagName?: string; type?: string; isContentEditable?: boolean } | null | undefined): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = (el.tagName ?? "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"].includes((el.type ?? "text").toLowerCase());
  return false;
}

/** "/" hoặc Ctrl+F (trong tab Agent) đưa tiêu điểm vào ô tìm. Không áp dụng khi đang gõ ở nơi khác. */
export function isSearchShortcut(e: KeyInfo, typing: boolean): boolean {
  if (typing || isImeKey(e) || e.altKey || e.metaKey) return false;
  if (e.key === "/") return !e.ctrlKey && !e.shiftKey;
  return e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "f";
}

/** Phím trong ô tìm: Esc xóa chữ (hoặc rời ô khi đã rỗng); mũi tên xuống/Enter nhảy tới hàng đầu. */
export function searchKeyAction(e: Pick<KeyInfo, "key" | "isComposing" | "keyCode" | "nativeEvent">, query: string): "clear" | "blur" | "toFirst" | null {
  if (isImeKey(e)) return null;
  if (e.key === "Escape") return query ? "clear" : "blur";
  if (e.key === "ArrowDown" || e.key === "Enter") return "toFirst";
  return null;
}
