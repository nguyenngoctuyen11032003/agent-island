/** Mô tả hành động cho người (overlay, nhật ký) bằng vi/en. THUẦN. Văn bản của model luôn qua sanitize, và có thể bị che hoàn toàn. */
import { redact } from "../redact";
import { drawExtent } from "./draw";
import { appLabel, type TargetInfo } from "./intent";
import type { CuAction, UiTarget } from "./types";
import { sanitizeLine } from "./untrusted";

export type Lang = "vi" | "en";

export interface DescribeOpts { lang: Lang; /** Che chữ đã gõ (nhạy cảm): chỉ nêu độ dài. */ hideText?: boolean; /** Điều khiển/cửa sổ dưới điểm nhấp: nói bằng tên thay vì toạ độ. */ target?: TargetInfo | null }

const BUTTON: Record<Lang, Record<string, string>> = {
  vi: { left: "trái", right: "phải", middle: "giữa" },
  en: { left: "left", right: "right", middle: "middle" },
};

/** Xem trước chữ sắp gõ (đã làm sạch + che bí mật, ≤ max). null khi bị ẩn. */
export function previewText(text: string, hide: boolean, max = 200): string | null {
  return hide ? null : sanitizeLine(redact(text), max);
}

/**
 * Một dòng cho THẺ DUYỆT LÔ (D-F3): chữ gõ hiện tới `textMax` ký tự đầu (đã che bí mật); dài hơn thì ghi rõ còn bao nhiêu ký tự — không cắt cụt âm thầm.
 */
export function describeStepLine(a: CuAction, o: DescribeOpts & { textMax?: number }): string {
  if (a.type !== "type_text" || o.hideText) return sanitizeLine(describeAction(a, o), 160);
  const vi = o.lang === "vi";
  const max = o.textMax ?? 200;
  const chars = Array.from(a.text);
  const shown = previewText(chars.slice(0, max).join(""), false, max + 1) ?? "";
  const rest = chars.length - max;
  if (rest > 0) return vi ? `Gõ “${shown}” (+${rest} ký tự nữa; tổng ${chars.length})` : `Type “${shown}” (+${rest} more characters; ${chars.length} total)`;
  return vi ? `Gõ “${shown}” (${chars.length} ký tự)` : `Type “${shown}” (${chars.length} characters)`;
}

function describeTarget(t: UiTarget, vi: boolean): string {
  if ("n" in t) return vi ? `phần tử #${t.n}` : `control #${t.n}`;
  return `${t.role ? `${sanitizeLine(t.role, 20)} ` : (vi ? "phần tử " : "control ")}“${sanitizeLine(t.name, 60)}”`;
}

/** Tên nút và ứng dụng từ màn hình (không tin cậy): làm sạch, che bí mật, cắt ngắn. */
export function targetWords(t: TargetInfo | null | undefined, vi: boolean): { name: string; app: string } {
  const app = t ? appLabel(t.exe) : "";
  return { name: t ? sanitizeLine(redact(sanitizeLine(t.name, 200)), 48).replace(/[“”]/g, "'") : "", app: app ? ` ${vi ? "trong" : "in"} ${app}` : "" };
}

export function describeAction(a: CuAction, o: DescribeOpts): string {
  const vi = o.lang === "vi";
  const tw = targetWords(o.target, vi);
  switch (a.type) {
    case "screenshot": return vi ? "Chụp màn hình" : "Take a screenshot";
    case "cursor_position": return vi ? "Đọc vị trí con trỏ" : "Read the cursor position";
    case "zoom": return vi ? `Phóng to vùng (${a.x1}, ${a.y1})–(${a.x2}, ${a.y2})` : `Zoom into region (${a.x1}, ${a.y1})–(${a.x2}, ${a.y2})`;
    case "move": return vi ? `Di chuột tới (${a.x}, ${a.y})` : `Move the mouse to (${a.x}, ${a.y})`;
    case "click": {
      const b = BUTTON[o.lang][a.button]!;
      const mod = `${tw.app}${a.mods.length ? ` [${a.mods.join("+")}]` : ""}`;
      if (tw.name) {
        const q = `“${tw.name}”${mod}`;
        if (a.count > 1) return vi ? `Nhấp ${a.count === 3 ? "ba lần" : "đúp"} ${q}` : `${a.count === 3 ? "Triple" : "Double"}-click ${q}`;
        return a.button === "left" ? `${vi ? "Nhấp" : "Click"} ${q}` : vi ? `Nhấp chuột ${b} ${q}` : `${b[0]!.toUpperCase()}${b.slice(1)}-click ${q}`;
      }
      const at = a.x === null || a.y === null ? (vi ? "tại vị trí con trỏ" : "at the cursor") : `${vi ? "tại" : "at"} (${a.x}, ${a.y})`;
      if (a.count === 3) return vi ? `Nhấp ba lần ${at}${mod}` : `Triple-click ${at}${mod}`;
      if (a.count === 2) return vi ? `Nhấp đúp ${at}${mod}` : `Double-click ${at}${mod}`;
      return vi ? `Nhấp chuột ${b} ${at}${mod}` : `${b[0]!.toUpperCase()}${b.slice(1)}-click ${at}${mod}`;
    }
    case "mouse_button": {
      const at = a.x === null || a.y === null ? (vi ? "tại vị trí con trỏ" : "at the cursor") : `${vi ? "tại" : "at"} (${a.x}, ${a.y})`;
      return a.down ? (vi ? `Nhấn giữ chuột trái ${at}` : `Hold the left mouse button ${at}`) : (vi ? `Nhả chuột trái ${at}` : `Release the left mouse button ${at}`);
    }
    case "drag": {
      if (o.target?.drop) {
        const what = tw.name ? ` “${tw.name}”` : "", to = appLabel(o.target.drop.exe) || sanitizeLine(o.target.drop.windowTitle, 40) || (vi ? "ứng dụng khác" : "another app");
        return vi ? `Kéo${what}${tw.app} thả vào ${to}` : `Drag${what}${tw.app} and drop it into ${to}`;
      }
      const from = a.fromX === null || a.fromY === null ? (vi ? "vị trí con trỏ" : "the cursor") : `(${a.fromX}, ${a.fromY})`;
      return vi ? `Kéo từ ${from} tới (${a.toX}, ${a.toY})` : `Drag from ${from} to (${a.toX}, ${a.toY})`;
    }
    case "draw": {
      const e = drawExtent(a.strokes), n = a.strokes.length;
      return vi ? `Vẽ ${n} nét trong vùng (${e.x1}, ${e.y1})–(${e.x2}, ${e.y2})` : `Draw ${n} ${n === 1 ? "stroke" : "strokes"} within (${e.x1}, ${e.y1})–(${e.x2}, ${e.y2})`;
    }
    case "scroll": {
      const dir = a.dy < 0 ? (vi ? "lên" : "up") : a.dy > 0 ? (vi ? "xuống" : "down") : a.dx < 0 ? (vi ? "sang trái" : "left") : (vi ? "sang phải" : "right");
      const n = Math.abs(a.dy || a.dx);
      return vi ? `Cuộn ${dir} ${n} nấc` : `Scroll ${dir} ${n} notches`;
    }
    case "type_text": {
      const n = Array.from(a.text).length;
      if (o.hideText) return `${vi ? `Gõ ${n} ký tự (nội dung ẩn)` : `Type ${n} characters (content hidden)`}${tw.app}`;
      const p = previewText(a.text, false, 60) ?? "";
      return `${vi ? `Gõ “${p}” (${n} ký tự)` : `Type “${p}” (${n} characters)`}${tw.app}`;
    }
    case "key": { const all = [a.keys, ...a.then].map((c) => c.join("+")).join(" "); return `${vi ? `Nhấn phím ${all}` : `Press ${all}`}${tw.app}`; }
    case "hold_key": return vi ? `Giữ phím ${a.keys.join("+")} trong ${a.ms} ms` : `Hold ${a.keys.join("+")} for ${a.ms} ms`;
    case "open_app": return vi ? `Mở ${a.newWindow ? "cửa sổ mới của " : ""}ứng dụng “${sanitizeLine(a.name, 60)}”` : `Open ${a.newWindow ? "a new window of " : ""}the app “${sanitizeLine(a.name, 60)}”`;
    case "list_windows": return vi ? "Liệt kê cửa sổ đang mở" : "List open windows";
    case "focus_window": return vi ? `Chuyển sang cửa sổ ${a.id !== null ? `#${a.id}` : `“${sanitizeLine(a.title ?? "", 60)}”`}` : `Switch to window ${a.id !== null ? `#${a.id}` : `“${sanitizeLine(a.title ?? "", 60)}”`}`;
    case "wait": return vi ? `Đợi ${a.ms} ms` : `Wait ${a.ms} ms`;
    case "ui_elements": return vi ? `Đọc các nút/ô nhập của cửa sổ${a.query ? ` (lọc “${sanitizeLine(a.query, 40)}”)` : ""}` : `Read the window's buttons/fields${a.query ? ` (filter “${sanitizeLine(a.query, 40)}”)` : ""}`;
    case "clipboard": {
      if (a.op === "get") return vi ? "Đọc chữ trong clipboard" : "Read the text on the clipboard";
      const n = Array.from(a.text ?? "").length;
      if (o.hideText) return vi ? `Ghi ${n} ký tự vào clipboard (nội dung ẩn)` : `Put ${n} characters on the clipboard (content hidden)`;
      const p = previewText(a.text ?? "", false, 60) ?? "";
      return vi ? `Ghi “${p}” (${n} ký tự) vào clipboard` : `Put “${p}” (${n} characters) on the clipboard`;
    }
    case "wait_for": {
      const what = a.title !== null ? `${vi ? "cửa sổ" : "window"} “${sanitizeLine(a.title, 60)}”` : `${vi ? "phần tử" : "control"} “${sanitizeLine(a.element ?? "", 60)}”`;
      return vi ? `Đợi ${what} ${a.gone ? "biến mất" : "xuất hiện"} (tối đa ${Math.round(a.timeoutMs / 1000)} s)` : `Wait for ${what} to ${a.gone ? "disappear" : "appear"} (up to ${Math.round(a.timeoutMs / 1000)} s)`;
    }
    case "ui_invoke": if (tw.name) return `${vi ? "Kích hoạt" : "Activate"} “${tw.name}”${tw.app}`; return vi ? `Kích hoạt ${describeTarget(a.target, vi)}` : `Activate ${describeTarget(a.target, vi)}`;
    case "ui_set_value": {
      const n = Array.from(a.value).length;
      if (o.hideText) return vi ? `Đặt giá trị ${n} ký tự cho ${describeTarget(a.target, vi)} (nội dung ẩn)` : `Set a ${n}-character value on ${describeTarget(a.target, vi)} (content hidden)`;
      const p = previewText(a.value, false, 60) ?? "";
      return vi ? `Đặt giá trị “${p}” (${n} ký tự) cho ${describeTarget(a.target, vi)}` : `Set “${p}” (${n} characters) on ${describeTarget(a.target, vi)}`;
    }
    case "read_text": return vi ? `Đọc chữ của ${a.target ? describeTarget(a.target, vi) : "cửa sổ"}` : `Read the text of ${a.target ? describeTarget(a.target, vi) : "the window"}`;
    case "batch": return vi ? `Làm ${a.steps.length} thao tác liền: ${a.steps.map((s, i) => `${i + 1}) ${describeAction(s, o)}`).join("; ")}` : `Do ${a.steps.length} actions in a row: ${a.steps.map((s, i) => `${i + 1}) ${describeAction(s, o)}`).join("; ")}`;
  }
}
