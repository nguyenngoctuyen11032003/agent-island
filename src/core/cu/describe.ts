/** Mô tả hành động cho người (overlay, nhật ký) bằng vi/en. THUẦN. Văn bản của model luôn qua sanitize, và có thể bị che hoàn toàn. */
import { redact } from "../redact";
import type { CuAction } from "./types";
import { sanitizeLine } from "./untrusted";

export type Lang = "vi" | "en";

export interface DescribeOpts { lang: Lang; /** Che chữ đã gõ (nhạy cảm): chỉ nêu độ dài. */ hideText?: boolean }

const BUTTON: Record<Lang, Record<string, string>> = {
  vi: { left: "trái", right: "phải", middle: "giữa" },
  en: { left: "left", right: "right", middle: "middle" },
};

/** Xem trước chữ sắp gõ (đã làm sạch + che bí mật, ≤ max). null khi bị ẩn. */
export function previewText(text: string, hide: boolean, max = 200): string | null {
  return hide ? null : sanitizeLine(redact(text), max);
}

export function describeAction(a: CuAction, o: DescribeOpts): string {
  const vi = o.lang === "vi";
  switch (a.type) {
    case "screenshot": return vi ? "Chụp màn hình" : "Take a screenshot";
    case "move": return vi ? `Di chuột tới (${a.x}, ${a.y})` : `Move the mouse to (${a.x}, ${a.y})`;
    case "click": {
      const b = BUTTON[o.lang][a.button]!;
      if (a.double) return vi ? `Nhấp đúp tại (${a.x}, ${a.y})` : `Double-click at (${a.x}, ${a.y})`;
      return vi ? `Nhấp chuột ${b} tại (${a.x}, ${a.y})` : `${b[0]!.toUpperCase()}${b.slice(1)}-click at (${a.x}, ${a.y})`;
    }
    case "drag": return vi ? `Kéo từ (${a.fromX}, ${a.fromY}) tới (${a.toX}, ${a.toY})` : `Drag from (${a.fromX}, ${a.fromY}) to (${a.toX}, ${a.toY})`;
    case "scroll": {
      const dir = a.dy < 0 ? (vi ? "lên" : "up") : a.dy > 0 ? (vi ? "xuống" : "down") : a.dx < 0 ? (vi ? "sang trái" : "left") : (vi ? "sang phải" : "right");
      const n = Math.abs(a.dy || a.dx);
      return vi ? `Cuộn ${dir} ${n} nấc` : `Scroll ${dir} ${n} notches`;
    }
    case "type_text": {
      const n = Array.from(a.text).length;
      if (o.hideText) return vi ? `Gõ ${n} ký tự (nội dung ẩn)` : `Type ${n} characters (content hidden)`;
      const p = previewText(a.text, false, 60) ?? "";
      return vi ? `Gõ “${p}” (${n} ký tự)` : `Type “${p}” (${n} characters)`;
    }
    case "key": return vi ? `Nhấn phím ${a.keys.join("+")}` : `Press ${a.keys.join("+")}`;
    case "open_app": return vi ? `Mở ứng dụng “${sanitizeLine(a.name, 60)}”` : `Open the app “${sanitizeLine(a.name, 60)}”`;
    case "list_windows": return vi ? "Liệt kê cửa sổ đang mở" : "List open windows";
    case "focus_window": return vi ? `Chuyển sang cửa sổ ${a.id !== null ? `#${a.id}` : `“${sanitizeLine(a.title ?? "", 60)}”`}` : `Switch to window ${a.id !== null ? `#${a.id}` : `“${sanitizeLine(a.title ?? "", 60)}”`}`;
    case "wait": return vi ? `Đợi ${a.ms} ms` : `Wait ${a.ms} ms`;
  }
}
