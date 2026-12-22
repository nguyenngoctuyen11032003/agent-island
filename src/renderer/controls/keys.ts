export type KeyAction = "mute" | "vol-up" | "vol-down" | "wifi" | "bluetooth" | "hotspot" | "airplane" | "mic" | "shot" | "record";

/** Phím tắt trong tab Điều khiển. Không bắt khi đang gõ / đang ở thanh trượt (mũi tên đã điều khiển thanh đó) / có phím bổ trợ. */
export function keyAction(e: { key: string; tag: string; ctrl: boolean; alt: boolean; meta: boolean; editable: boolean; repeat?: boolean }): KeyAction | null {
  if (e.ctrl || e.alt || e.meta || e.editable || ["INPUT", "SELECT", "TEXTAREA"].includes(e.tag)) return null;
  // Giữ phím: chỉ âm lượng được lặp; công tắc (tắt tiếng, Wi-Fi…) không bật/tắt liên tục.
  if (e.repeat && e.key !== "ArrowUp" && e.key !== "ArrowDown") return null;
  switch (e.key) {
    case "m": case "M": return "mute";
    case "ArrowUp": return "vol-up";
    case "ArrowDown": return "vol-down";
    case "w": case "W": return "wifi";
    case "b": case "B": return "bluetooth";
    case "h": case "H": return "hotspot";
    case "a": case "A": return "airplane";
    case "c": case "C": return "mic";
    case "s": case "S": return "shot";
    case "r": case "R": return "record";
    default: return null;
  }
}
