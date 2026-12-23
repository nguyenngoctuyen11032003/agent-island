/**
 * LỜI DẪN bước đang làm cho người không rành kỹ thuật (thẻ phiên): nói trợ lý đang làm gì bằng câu thường, không toạ độ, không tham số. THUẦN.
 * Khác `describeAction` (thẻ duyệt, nhật ký): ở đó phải chính xác từng chi tiết để người dùng quyết định và tra lại; ở đây chỉ để theo dõi. Chuỗi từ màn hình và từ model đều được làm sạch, che bí mật.
 */
import { previewText, targetWords, type DescribeOpts } from "./describe";
import type { CuAction, UiTarget } from "./types";
import { sanitizeLine } from "./untrusted";

/** Tên phím hiện cho người dùng; phím không có ở đây thì viết hoa chữ đầu. */
const KEY_LABEL: Record<string, string> = { ctrl: "Ctrl", win: "Windows", pageup: "Page Up", pagedown: "Page Down", printscreen: "Print Screen", capslock: "Caps Lock", apps: "Menu" };
const keyLabel = (k: string): string => KEY_LABEL[k] ?? k[0]!.toUpperCase() + k.slice(1);
const comboLabel = (keys: readonly string[]): string => keys.map(keyLabel).join("+");
/** Nghĩa phổ biến của phím tắt: [vi, en]. Chỉ là lời giải thích trong ngoặc, ứng dụng có thể hiểu khác. */
const MEANING: Record<string, readonly [string, string]> = {
  "ctrl+s": ["lưu", "save"], "ctrl+c": ["sao chép", "copy"], "ctrl+x": ["cắt", "cut"], "ctrl+v": ["dán", "paste"], "ctrl+z": ["hoàn tác", "undo"], "ctrl+y": ["làm lại", "redo"], "ctrl+a": ["chọn tất cả", "select all"],
  "ctrl+f": ["tìm trong trang", "find"], "ctrl+p": ["in", "print"], "ctrl+n": ["tạo mới", "new"], "ctrl+o": ["mở tệp", "open"], "ctrl+t": ["mở thẻ mới", "new tab"], "ctrl+w": ["đóng thẻ", "close tab"], "ctrl+l": ["tới thanh địa chỉ", "address bar"],
  "alt+tab": ["đổi cửa sổ", "switch window"], "alt+f4": ["đóng cửa sổ", "close window"], f5: ["tải lại", "refresh"], f2: ["đổi tên", "rename"], esc: ["thoát ra", "dismiss"], delete: ["xóa", "delete"], backspace: ["xóa lùi", "erase"],
  pagedown: ["xuống một trang", "one page down"], pageup: ["lên một trang", "one page up"], win: ["mở menu Start", "Start menu"],
};
const FIELD = new Set(["edit", "combobox", "document", "spinner"]);
const quoted = (s: string): string => `“${sanitizeLine(s, 60).replace(/[“”]/g, "'")}”`;
const nameOf = (t: UiTarget): string => ("n" in t ? "" : quoted(t.name));

export function narrateAction(a: CuAction, o: DescribeOpts): string {
  const vi = o.lang === "vi", L = (v: string, e: string): string => (vi ? v : e);
  const tw = targetWords(o.target, vi);
  /** "“Lưu” trong Word" | "một chỗ trong Word" | "một chỗ trên màn hình". */
  const spot = (into: boolean): string => {
    if (!tw.name) return `${L(into ? "vào một chỗ" : "một chỗ", "a spot")}${tw.app || L(" trên màn hình", " on the screen")}`;
    const field = FIELD.has((o.target?.role ?? "").toLowerCase());
    return `${field ? L("vào ô ", "the field ") : into ? L("vào ", "") : ""}“${tw.name}”${tw.app}`;
  };
  switch (a.type) {
    case "screenshot": return L("Đang nhìn màn hình", "Looking at the screen");
    case "cursor_position": return L("Đang xem con trỏ chuột ở đâu", "Checking where the mouse pointer is");
    case "zoom": return L("Đang nhìn kỹ một phần màn hình", "Taking a closer look at part of the screen");
    case "move": return L("Đang đưa chuột tới chỗ cần", "Moving the mouse into place");
    case "click":
      if (a.button === "right") return `${L("Đang bấm chuột phải ", "Right-clicking ")}${spot(true)}`;
      if (a.button === "middle") return `${L("Đang bấm chuột giữa ", "Middle-clicking ")}${spot(true)}`;
      if (a.count === 3) return `${L("Đang bấm ba lần ", "Triple-clicking ")}${spot(true)}`;
      if (a.count === 2) return `${L("Đang bấm đúp ", "Double-clicking ")}${spot(!tw.name)}`;
      return `${L("Đang bấm ", "Clicking ")}${spot(!tw.name)}`;
    case "mouse_button": return a.down ? L("Đang nhấn giữ chuột", "Holding the mouse button down") : L("Đang thả chuột", "Letting go of the mouse button");
    case "drag": return tw.name ? `${L("Đang kéo ", "Dragging ")}“${tw.name}”${L(" sang chỗ khác", " to another spot")}` : L("Đang kéo sang chỗ khác", "Dragging to another spot");
    case "draw": return L(`Đang vẽ ${a.strokes.length} nét`, `Drawing ${a.strokes.length} ${a.strokes.length === 1 ? "line" : "lines"}`);
    case "scroll": return a.dy < 0 ? L("Đang cuộn lên", "Scrolling up") : a.dy > 0 ? L("Đang cuộn xuống", "Scrolling down") : a.dx < 0 ? L("Đang cuộn sang trái", "Scrolling left") : L("Đang cuộn sang phải", "Scrolling right");
    case "type_text": {
      const into = tw.app ? tw.app.replace(/^ \S+ /, L(" vào ", " into ")) : "";
      return (o.hideText ? L("Đang gõ nội dung (đã ẩn)", "Typing text (hidden)") : `${L("Đang gõ ", "Typing ")}“${(previewText(a.text, false, 40) ?? "").replace(/[“”]/g, "'")}”`) + into;
    }
    case "key": {
      const seq = [a.keys, ...a.then], m = seq.length === 1 ? MEANING[a.keys.join("+")] : undefined;
      return `${L("Đang nhấn ", "Pressing ")}${seq.map(comboLabel).join(", ")}${m ? ` (${m[vi ? 0 : 1]})` : ""}`;
    }
    case "hold_key": return `${L("Đang giữ phím ", "Holding ")}${comboLabel(a.keys)}`;
    case "open_app": return `${L("Đang mở ", "Opening ")}${sanitizeLine(a.name, 60)}`;
    case "list_windows": return L("Đang xem những cửa sổ nào đang mở", "Checking which windows are open");
    case "focus_window": return a.title ? `${L("Đang chuyển sang cửa sổ ", "Switching to the window ")}${quoted(a.title)}` : L("Đang chuyển sang cửa sổ khác", "Switching to another window");
    case "wait": { const s = Math.round(a.ms / 1000); return `${L("Đang chờ máy xử lý", "Waiting for the computer")}${s >= 1 ? L(` (${s} giây)`, ` (${s} s)`) : ""}`; }
    case "ui_elements": return a.query ? `${L("Đang tìm ", "Looking for ")}${quoted(a.query)}${L(" trong cửa sổ", " in the window")}` : L("Đang tìm các nút và ô nhập trong cửa sổ", "Finding the buttons and fields in the window");
    case "clipboard": return a.op === "get" ? L("Đang xem nội dung vừa sao chép", "Reading what was copied") : L("Đang chuẩn bị nội dung để dán", "Getting text ready to paste");
    case "wait_for": { const w = quoted(a.title ?? a.element ?? ""); return a.gone ? L(`Đang chờ ${w} biến mất`, `Waiting for ${w} to go away`) : L(`Đang chờ ${w} hiện ra`, `Waiting for ${w} to appear`); }
    case "ui_invoke": return tw.name ? `${L("Đang bấm ", "Clicking ")}“${tw.name}”${tw.app}` : `${L("Đang bấm ", "Clicking ")}${nameOf(a.target) || L("một nút trong cửa sổ", "a button in the window")}`;
    case "ui_set_value": {
      const field = nameOf(a.target);
      if (o.hideText) return field ? L(`Đang điền ô ${field} (nội dung đã ẩn)`, `Filling in ${field} (text hidden)`) : L("Đang điền một ô nhập (nội dung đã ẩn)", "Filling in a field (text hidden)");
      const v = `“${(previewText(a.value, false, 40) ?? "").replace(/[“”]/g, "'")}”`;
      return field ? L(`Đang điền ${v} vào ô ${field}`, `Filling ${v} into ${field}`) : L(`Đang điền ${v} vào một ô nhập`, `Filling ${v} into a field`);
    }
    case "read_text": return L("Đang đọc chữ trong cửa sổ", "Reading the text in the window");
    case "batch": return L(`Đang làm ${a.steps.length} thao tác liền nhau`, `Doing ${a.steps.length} actions in a row`);
  }
}
