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
  hwnd?: number;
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
/** Nút trả tiền có thêm chữ ("Thanh toán ngay", "Pay with card"). Chỉ so với thứ bấm được, để tiêu đề "Thanh toán đơn hàng" không bị hỏi. */
const PURCHASE_PREFIX = /^(?:(?:tiến hành|tiếp tục|xác nhận) )?(?:thanh toán|đặt hàng|đặt mua|đặt cọc|chuyển tiền|chuyển khoản|nạp tiền|rút tiền|mua hàng|mua ngay|mua với|đặt vé|đặt phòng|đặt ngay)(?: |$)|^(?:proceed to )?(?:checkout|check out)(?: |$)|^(?:pay (?:now|with|via|by)|buy (?:now|with)|book now|place (?:your )?order|top up)(?: |$)/;
/** Trên trang web và trong ứng dụng chat: những nút này gửi biểu mẫu, đăng, chia sẻ hoặc gọi đi. Ở ứng dụng thường ("Xác nhận" của Notepad) thì không. */
const ONLINE_SEND = new Set(["xác nhận", "confirm", "submit", "nộp", "bình luận", "comment", "chia sẻ", "share", "kết bạn", "add friend"]);
/** Chỉ trên trang web: trong ứng dụng chat và hộp thư, "Trả lời" mới mở ô soạn, chưa gửi. */
const WEB_SEND = new Set(["trả lời", "reply"]);
const CALL = /^(?:bắt đầu |start )?(?:(?:cuộc )?gọi(?: thoại| video| điện| nhóm| ngay)?|(?:voice|video|audio|group)? ?call)$/;
const LEAVE = /^(?:rời(?: khỏi)? (?:nhóm|cuộc trò chuyện)|giải tán nhóm|leave (?:group|chat|conversation)|thu hồi(?: tin nhắn)?|unsend(?: message)?|remove for everyone|hủy kết bạn|unfriend|chặn|block)$/;
const PURCHASE = /^(?:thanh toán|đặt hàng|đặt mua|mua ngay|chuyển tiền|chuyển khoản|xác nhận (?:thanh toán|chuyển tiền|chuyển khoản|đặt hàng)|pay|pay now|place (?:your )?order|order now|buy now|confirm (?:and pay|payment|order|purchase|transfer)|complete (?:purchase|order|payment)|send money|transfer money)$|^(?:thanh toán|pay) [^\p{L}]{0,3}\d/u;

/** Hộp xác nhận xóa của Windows/ứng dụng: tiêu đề bắt đầu bằng Delete/Xóa. */
const DELETE_DIALOG = /^(?:confirm )?(?:delete|xóa)(?: |$)|^(?:confirm deletion|xác nhận xóa)/;
const YES = new Set(["yes", "yes to all", "có", "có với tất cả", "ok", "đồng ý", "continue", "tiếp tục", "delete", "xóa"]);
const NO = new Set(["no", "không", "cancel", "hủy", "huỷ", "hủy bỏ", "đóng", "close", "skip", "bỏ qua"]);

const exeOf = (s: string | undefined): string => (s ?? "").toLowerCase();
const isCalculator = (t: TargetInfo): boolean => /^calc/.test(exeOf(t.exe)) || /^(?:máy tính|calculator)/i.test(t.windowTitle.normalize("NFC"));

function labelIntent(t: TargetInfo): Intent | null {
  const n = normalizeLabel(t.name), role = t.role.toLowerCase(), chat = isChat(exeOf(t.exe), t.windowTitle), web = BROWSER_EXE.test(exeOf(t.exe));
  // Biểu tượng gửi của nhiều ứng dụng chat không có tên. Không biết nó là gì thì hỏi.
  if (!n) return chat && NAMELESS.has(role) ? "high:send" : null;
  if (DELETE_DIALOG.test(normalizeLabel(t.windowTitle)) && YES.has(n)) return "high:delete";
  if (SEND_EXACT.has(n) && role !== "tabitem") return "high:send";
  if (PURCHASE.test(n)) return "high:purchase";
  if (PRESSABLE.has(role) && n.length <= 60 && SEND_PREFIX.test(n) && !SEND_MENU.has(n)) return "high:send";
  if (PRESSABLE.has(role) && n.length <= 40 && PURCHASE_PREFIX.test(n)) return "high:purchase";
  if ((chat || web) && DRAWN.has(role)) {
    if (ONLINE_SEND.has(n) || CALL.test(n) || (web && !isMailTitle(t.windowTitle) && WEB_SEND.has(n))) return "high:send";
    if (LEAVE.test(n)) return "high:delete";
  }
  if (DELETE_EXACT.has(n)) return "high:delete";
  // "Xóa" trong Explorer là đưa vào Thùng rác (Windows tự hỏi khi xóa hẳn); trong Máy tính là xóa số vừa bấm.
  if (DELETE_PLAIN.test(n) && DRAWN.has(role) && exeOf(t.exe) !== "explorer.exe" && !isCalculator(t)) return "high:delete";
  return null;
}

const NAMELESS = new Set(["", "button", "splitbutton", "image", "custom", "group", "pane"]);
const CHAT_EXE = /^(?:zalo|telegram|whatsapp(?:\.root)?|messenger|discord(?:ptb|canary)?|slack|ms-?teams|teams|skype(?:app)?|viber|signal|line|wechat|weixin|lark|feishu|kakaotalk|mattermost|zoom|webex|ciscocollabhost|element|rocket\.chat|dingtalk|qq)\.exe$/;
const MAIL_EXE = /^(?:outlook|olk|hxoutlook|thunderbird|mailspring)\.exe$/;
const BROWSER_EXE = /^(?:chrome|msedge|firefox|brave|opera|vivaldi|coccoc|browser|arc)\.exe$/;
/** Khung của Windows/WebView2: tên tiến trình không cho biết ứng dụng nào, phải xem tiêu đề. */
const FRAME_EXE = /^(?:applicationframehost|msedgewebview2|webviewhost)\.exe$/;
const MAIL_TITLE = /gmail|outlook|yahoo mail|proton mail|\bmail\b|thư/i;
/** Hộp thư trên web, chỉ nhận tên dịch vụ (không nhận chữ "thư" chung chung như MAIL_TITLE). */
const isMailTitle = (title: string): boolean => /gmail|outlook|yahoo mail|proton mail/i.test(title);
const CHAT_SITE = /(?:^|[^\p{L}\p{N}])(zalo|messenger|telegram|whatsapp|slack|discord|microsoft teams|facebook|instagram|google chat|skype|viber|wechat|mattermost|webex|linkedin)(?:[^\p{L}\p{N}]|$)/iu;
/** Trang soạn tài liệu: Enter chỉ xuống dòng hoặc sang ô kế. */
const DOC_SITE = / - (?:google (?:docs|sheets|slides|tài liệu|trang tính|trang trình bày)|notion|overleaf|colab(?:oratory)?|jupyter\w*)(?: |$)/i;
/** Dịch vụ chat hoặc hộp thư mà một cửa sổ trình duyệt đang mở, theo tiêu đề; "" = trang khác. */
export function onlineService(exe: string, title: string): string {
  if (!BROWSER_EXE.test(exeOf(exe)) && !FRAME_EXE.test(exeOf(exe))) return "";
  const t = title.normalize("NFC");
  return (CHAT_SITE.exec(t)?.[1] ?? /gmail|outlook|yahoo mail|proton mail/i.exec(t)?.[0] ?? "").toLowerCase();
}
const isChat = (exe: string, title: string): boolean => CHAT_EXE.test(exe) || ((BROWSER_EXE.test(exe) || FRAME_EXE.test(exe)) && CHAT_SITE.test(title.normalize("NFC")));
/**
 * Ô tìm kiếm hoặc thanh địa chỉ: tên phải BẮT ĐẦU bằng từ đó (có thể sau "nhập", "ô", "thanh"…). Khớp ở giữa thì tên người nhận "Tìm việc HN" hay kênh "research"
 * biến ô soạn tin thành ô tìm kiếm và tin đi không ai hỏi.
 */
const SEARCHY = /^(?:(?:nhập|gõ|ô|thanh|hộp|nhấn để|type|enter|quick|global)(?: to)? )?(?:(?:từ khóa|từ khoá|nội dung)(?: cần)?(?: |$))?(?:tìm|search|find|lọc|filter|address|địa chỉ|url\b|website\b)|^(?:nhập |gõ )?từ kho[áa]|^(?:enter |type )?(?:a )?(?:keyword|url)/i;
/** Thân thư dài (Gmail, Outlook web): Enter chỉ xuống dòng; gửi bằng Ctrl+Enter hoặc nút. */
const MAIL_BODY = /message body|nội dung thư|thân thư|\bemail body\b/i;
const MESSAGE_FIELD = /tin nhắn|nhắn tin|bình luận|viết phản hồi|viết trả lời|\bmessage\b|\bcomment\b|write a reply|\breply to\b|^aa$/i;

/** Mục danh sách, nút, thẻ…: Enter mở hoặc bấm nó (nút được xét theo tên riêng), không phải gửi chữ đang soạn. */
const NOT_COMPOSER = /button|item|list|tree|menu|\btab|checkbox|hyperlink|image|slider|scrollbar|window|toolbar|header/;
const isField = (f: FocusInfo): boolean => /edit|document|custom|group/i.test(f.controlType ?? "");
/** Ô đang nhận phím là ô soạn tin/bình luận, nơi Enter thường là GỬI. */
export function isMessageField(f: FocusInfo | null | undefined): boolean {
  if (!f) return false;
  const name = (f.name ?? "").normalize("NFC").trim(), exe = exeOf(f.processName), kind = (f.controlType ?? "").toLowerCase(), title = (f.windowTitle ?? "").normalize("NFC");
  if (SEARCHY.test(name) || MAIL_BODY.test(name) || MAIL_EXE.test(exe)) return false;
  // Trong ứng dụng chat, chỗ nào không chắc là danh sách, nút hay ô tìm kiếm thì coi là ô soạn.
  if (CHAT_EXE.test(exe)) return kind !== "" && !NOT_COMPOSER.test(kind);
  if (isChat(exe, title) && !NOT_COMPOSER.test(kind) && kind !== "") return true;
  if (!isField(f)) return false;
  if (MESSAGE_FIELD.test(name)) return true;
  // Trang web bất kỳ: Enter trong ô nhập là gửi biểu mẫu, bình luận hoặc tin nhắn. Trang soạn tài liệu và hộp thư (gửi bằng Ctrl+Enter) thì không.
  return BROWSER_EXE.test(exe) && !kind.includes("document") && !DOC_SITE.test(title) && !isMailTitle(title);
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
const MOVES = new Set(["tab", "up", "down", "left", "right", "home", "end", "pageup", "pagedown", "esc"]);
/** Một lời gọi vừa sửa ô (dán, xóa, gõ) vừa bấm phím gửi: thẻ duyệt hiện nội dung TRƯỚC khi sửa nên không bao giờ đúng. Phải tách làm hai lời gọi. */
export function editsBeforeSend(a: CuAction): boolean {
  if (a.type !== "key") return false;
  const all = [a.keys, ...a.then], at = all.findIndex((c) => c.includes("enter") || c.includes("space") || (c.includes("alt") && c.includes("s")));
  return at > 0 && all.slice(0, at).some((c) => !MOVES.has(c.at(-1) ?? ""));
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
