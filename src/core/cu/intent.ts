/**
 * Nhận ra hành động KHÓ RÚT LẠI theo thứ nó chạm vào: gửi tin/đăng bài, xóa, trả tiền. THUẦN. Những việc này luôn hỏi người dùng trước (kèm nội dung sắp gửi/xóa nếu đọc được),
 * kể cả ở mức chỉ hỏi việc rủi ro cao. Dựa trên TÊN nút và ô nhập do ứng dụng công bố (UI Automation): dữ liệu không tin cậy, chỉ dùng để NÂNG mức hỏi, không bao giờ để hạ.
 * Đây là lớp nhắc, không phải ranh giới tuyệt đối: ứng dụng tự vẽ nút không có tên thì không nhận ra được.
 */
import type { CuAction } from "./types";
import type { FocusInfo } from "./risk";

/** Điều khiển và cửa sổ nằm dưới điểm sắp nhấp (hoặc phần tử sắp kích hoạt). Mọi chuỗi KHÔNG tin cậy. */
export interface TargetInfo {
  name: string;
  /** Loại điều khiển chữ thường: button, menuitem, hyperlink… */
  role: string;
  exe: string;
  windowTitle: string;
  /** Chỉ khi kéo: nơi thả thuộc một ứng dụng KHÁC nơi bắt đầu. */
  drop?: { exe: string; windowTitle: string };
}

export type Intent = "high:send" | "high:delete" | "high:purchase" | "high:exec" | "high:drop";

// Ký tự ẩn/đảo chiều chen vào giữa tên nút không được làm trượt phép so khớp.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;
/** Tên nút → dạng so khớp: NFC, chữ thường, bỏ ký tự ẩn, dấu & (phím gạch chân), phím tắt trong ngoặc ở cuối, dấu chấm lửng; "xoá" = "xóa". */
export function normalizeLabel(s: string | undefined): string {
  return (s ?? "").normalize("NFC").replace(HIDDEN, "").toLowerCase().replace(/&/g, "").replace(/xoá/g, "xóa").replace(/\s+/g, " ").trim()
    .replace(/\s*\([^()]*\)$/, "").replace(/[\s.…:!]+$/, "").trim();
}

const PRESSABLE = new Set(["button", "splitbutton", "menuitem", "hyperlink", ""]);
/** Nút tự vẽ bằng thẻ thường của trang web: chỉ có chữ hoặc hình, không có vai trò nút. Tên phải khớp TRỌN mới tính. */
const DRAWN = new Set([...PRESSABLE, "text", "image", "custom", "group", "pane"]);
const SEND_EXACT = new Set(["gửi", "gửi đi", "gửi ngay", "gửi tin", "gửi thư", "đăng", "đăng bài", "đăng tin", "đăng ngay", "đăng bình luận", "đăng tất cả", "xuất bản", "chia sẻ ngay", "nộp bài", "nhấn enter để gửi", "send", "send now", "post", "post now", "post all", "post comment", "publish", "publish now", "share now", "tweet", "press enter to send", "submit assignment"]);
const SEND_PREFIX = /^(?:gửi|send) \S/;
/** Chỉ mở menu/hộp chọn nơi gửi (Explorer), chưa gửi gì. */
const SEND_MENU = new Set(["send to", "gửi tới", "gửi đến"]);
const DELETE_EXACT = new Set(["xóa vĩnh viễn", "xóa mãi mãi", "xóa hẳn", "dọn sạch thùng rác", "làm trống thùng rác", "đổ sạch thùng rác", "delete permanently", "permanently delete", "delete forever", "empty recycle bin", "empty trash", "empty bin", "empty trash now", "delete all forever"]);
const DELETE_PLAIN = /^(?:xóa|delete|xóa tất cả|xóa hết|delete all|(?:xóa|delete) (?:cuộc trò chuyện|trò chuyện|đoạn chat|hội thoại|tin nhắn|thư|email|bài viết|bình luận|tài khoản|tệp|thư mục|ảnh|video|nhóm|dự án|mục|chat|conversation|messages?|mails?|posts?|comments?|account|files?|folders?|photos?|videos?|group|project|repository|items?|this .{1,30}))$/;
const PURCHASE = /^(?:thanh toán|đặt hàng|đặt mua|mua ngay|chuyển tiền|chuyển khoản|xác nhận (?:thanh toán|chuyển tiền|chuyển khoản|đặt hàng)|pay|pay now|place (?:your )?order|order now|buy now|confirm (?:and pay|payment|order|purchase|transfer)|complete (?:purchase|order|payment)|send money|transfer money)$|^(?:thanh toán|pay) [^\p{L}]{0,3}\d/u;

/** Hộp xác nhận xóa của Windows/ứng dụng: tiêu đề bắt đầu bằng Delete/Xóa. */
const DELETE_DIALOG = /^(?:confirm )?(?:delete|xóa)(?: |$)|^(?:confirm deletion|xác nhận xóa)/;
const YES = new Set(["yes", "yes to all", "có", "có với tất cả", "ok", "đồng ý", "continue", "tiếp tục", "delete", "xóa"]);
const NO = new Set(["no", "không", "cancel", "hủy", "huỷ", "hủy bỏ", "đóng", "close", "skip", "bỏ qua"]);

const exeOf = (s: string | undefined): string => (s ?? "").toLowerCase();
const isCalculator = (t: TargetInfo): boolean => /^calc/.test(exeOf(t.exe)) || /^(?:máy tính|calculator)/i.test(t.windowTitle.normalize("NFC"));

function labelIntent(t: TargetInfo): Intent | null {
  const n = normalizeLabel(t.name), role = t.role.toLowerCase();
  if (!n) return null;
  if (DELETE_DIALOG.test(normalizeLabel(t.windowTitle)) && YES.has(n)) return "high:delete";
  if (SEND_EXACT.has(n) && role !== "tabitem") return "high:send";
  if (PURCHASE.test(n)) return "high:purchase";
  if (PRESSABLE.has(role) && n.length <= 60 && SEND_PREFIX.test(n) && !SEND_MENU.has(n)) return "high:send";
  if (DELETE_EXACT.has(n)) return "high:delete";
  // "Xóa" trong Explorer là đưa vào Thùng rác (Windows tự hỏi khi xóa hẳn); trong Máy tính là xóa số vừa bấm.
  if (DELETE_PLAIN.test(n) && DRAWN.has(role) && exeOf(t.exe) !== "explorer.exe" && !isCalculator(t)) return "high:delete";
  return null;
}

const CHAT_EXE = /^(?:zalo|telegram|whatsapp(?:\.root)?|messenger|discord|slack|ms-teams|teams|skype|viber|signal|line|wechat|weixin|lark|feishu|kakaotalk)\.exe$/;
const MAIL_EXE = /^(?:outlook|olk|hxoutlook|thunderbird|mailspring)\.exe$/;
const BROWSER_EXE = /^(?:chrome|msedge|firefox|brave|opera|vivaldi|coccoc|browser|arc)\.exe$/;
const MAIL_TITLE = /gmail|outlook|yahoo mail|proton mail|\bmail\b|thư/i;
const SEARCHY = /tìm|search|find|lọc|filter|address|địa chỉ|\burl\b/i;
/** Thân thư dài (Gmail, Outlook web): Enter chỉ xuống dòng; gửi bằng Ctrl+Enter hoặc nút. */
const MAIL_BODY = /message body|nội dung thư|thân thư|\bemail body\b/i;
const MESSAGE_FIELD = /tin nhắn|nhắn tin|bình luận|viết phản hồi|viết trả lời|\bmessage\b|\bcomment\b|write a reply|\breply to\b|^aa$/i;

const isField = (f: FocusInfo): boolean => /edit|document|custom|group/i.test(f.controlType ?? "");
/** Ô đang nhận phím là ô soạn tin/bình luận, nơi Enter thường là GỬI. */
export function isMessageField(f: FocusInfo | null | undefined): boolean {
  if (!f || !isField(f)) return false;
  const name = (f.name ?? "").normalize("NFC");
  if (SEARCHY.test(name) || MAIL_BODY.test(name)) return false;
  return CHAT_EXE.test(exeOf(f.processName)) || (MESSAGE_FIELD.test(name) && !MAIL_EXE.test(exeOf(f.processName)));
}
const isMail = (f: FocusInfo): boolean => MAIL_EXE.test(exeOf(f.processName)) || (BROWSER_EXE.test(exeOf(f.processName)) && MAIL_TITLE.test((f.windowTitle ?? "").normalize("NFC")));

function keyIntent(keys: readonly string[], f: FocusInfo): Intent | null {
  const isMod = (k: string): boolean => k === "ctrl" || k === "shift" || k === "alt" || k === "win";
  const mods: string[] = keys.filter(isMod), main = keys.find((k) => !isMod(k));
  const press = main === "enter" || main === "space";
  const inDialog = DELETE_DIALOG.test(normalizeLabel(f.windowTitle));
  if (inDialog && !NO.has(normalizeLabel(f.name)) && press) return "high:delete";
  if (inDialog && (main === "y" || main === "c") && !mods.includes("ctrl")) return "high:delete";
  if (press && mods.length === 0 && /button|menuitem|hyperlink/i.test(f.controlType ?? "")) return labelIntent({ name: f.name ?? "", role: (f.controlType ?? "").split(".").pop()!.toLowerCase(), exe: exeOf(f.processName), windowTitle: f.windowTitle ?? "" });
  if (main === "enter" && !mods.includes("shift") && !mods.includes("alt") && isMessageField(f)) return "high:send";
  if (isMail(f) && ((main === "enter" && mods.join() === "ctrl") || (main === "s" && mods.join() === "alt"))) return "high:send";
  return null;
}

/**
 * Một chuỗi phím nhấn liền nhau. Ô đang nhận phím chỉ biết ở phím ĐẦU: sau Tab, tiêu điểm đã rời ô soạn và phím kế thường là nút Gửi (Gmail: Tab rồi Enter), nên coi là gửi.
 */
function sequenceIntent(combos: ReadonlyArray<readonly string[]>, f: FocusInfo): Intent | null {
  let tabbed = false;
  for (const c of combos) {
    const r = keyIntent(c, f); if (r) return r;
    if (tabbed && c.length === 1 && (c[0] === "enter" || c[0] === "space") && (isMessageField(f) || (isMail(f) && isField(f)))) return "high:send";
    if (c.includes("tab")) tabbed = true;
  }
  return null;
}
/** Chữ gõ ra những phím đặc biệt nào (xuống dòng = Enter, tab = Tab, dấu cách sau tab = bấm nút). */
const typedKeys = (text: string): string[][] => Array.from(text.replace(/\r/g, "")).flatMap((ch) => (ch === "\n" ? [["enter"]] : ch === "\t" ? [["tab"]] : ch === " " ? [["space"]] : []));

/** Tệp chạy được trong danh sách tệp: nhấp đúp là chạy chương trình (mở thẳng tệp thực thi bằng open_app vốn đã bị chặn). */
const RUNNABLE = /\.(?:exe|com|bat|cmd|ps1|vbs|vbe|js|jse|wsf|msi|msp|scr|hta|cpl|reg|jar)$/i;
const opensProgram = (t: TargetInfo): boolean => (t.role === "listitem" || t.role === "treeitem" || t.role === "dataitem") && RUNNABLE.test(t.name.normalize("NFC").replace(HIDDEN, "").trim());
export const isDeleteDialog = (windowTitle: string): boolean => DELETE_DIALOG.test(normalizeLabel(windowTitle));

/** Ý định khó rút lại của một hành động, theo ô đang nhận phím và điều khiển dưới điểm nhấp. */
export function intentOf(a: CuAction, focus: FocusInfo | null | undefined, target: TargetInfo | null | undefined): Intent | null {
  switch (a.type) {
    case "click": return a.button === "left" && target ? (a.count >= 2 && opensProgram(target) ? "high:exec" : labelIntent(target)) : null;
    case "mouse_button": return a.down && target ? labelIntent(target) : null;
    // Nhấn rồi nhả ngay trên một nút cũng là bấm nút đó: kéo hay vẽ không được là đường vòng qua bước hỏi.
    // Kéo sang ứng dụng khác: thả một tệp vào khung chat hay trang web là gửi tệp đó đi, không có nút Gửi nào để hỏi.
    case "drag": return target ? labelIntent(target) ?? (target.drop ? "high:drop" : null) : null;
    case "draw": return target ? labelIntent(target) : null;
    case "ui_invoke": return target ? (opensProgram(target) ? "high:exec" : labelIntent(target)) : null;
    case "key": return focus ? sequenceIntent([a.keys, ...a.then], focus) : null;
    case "hold_key": return focus ? keyIntent(a.keys, focus) : null;
    case "type_text": return focus && /[\n\t]/.test(a.text) ? sequenceIntent(typedKeys(a.text), focus) : null;
    default: return null;
  }
}

const APP_NAMES: Readonly<Record<string, string>> = {
  explorer: "File Explorer", msedge: "Edge", chrome: "Chrome", firefox: "Firefox", winword: "Word", excel: "Excel", powerpnt: "PowerPoint", olk: "Outlook", outlook: "Outlook", mspaint: "Paint", calculatorapp: "Calculator", code: "VS Code",
  "ms-teams": "Teams", systemsettings: "Settings", coccoc: "Cốc Cốc",
};
/** "zalo.exe" → "Zalo". Tiến trình khung của Windows (ApplicationFrameHost) không phải tên ứng dụng: trả "" để không gây hiểu nhầm. */
export function appLabel(exe: string): string {
  const b = exe.toLowerCase().replace(/\.exe$/, "").replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 30);
  if (!b || b === "applicationframehost") return "";
  return APP_NAMES[b] ?? b[0]!.toUpperCase() + b.slice(1);
}
