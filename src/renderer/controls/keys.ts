export type KeyAction = "mute" | "vol-up" | "vol-down" | "wifi" | "bluetooth";

/** Phím tắt trong tab Điều khiển. Không bắt khi đang gõ / đang ở thanh trượt (mũi tên đã điều khiển thanh đó) / có phím bổ trợ. */
export function keyAction(e: { key: string; tag: string; ctrl: boolean; alt: boolean; meta: boolean; editable: boolean }): KeyAction | null {
  if (e.ctrl || e.alt || e.meta || e.editable || ["INPUT", "SELECT", "TEXTAREA"].includes(e.tag)) return null;
  switch (e.key) {
    case "m": case "M": return "mute";
    case "ArrowUp": return "vol-up";
    case "ArrowDown": return "vol-down";
    case "w": case "W": return "wifi";
    case "b": case "B": return "bluetooth";
    default: return null;
  }
}
