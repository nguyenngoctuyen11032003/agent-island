/**
 * Nhận ra hành động KHÓ RÚT LẠI theo thứ nó chạm vào: gửi tin/đăng bài, xóa, gỡ ứng dụng, định dạng ổ, đặt lại máy, trả tiền. THUẦN. Những việc này luôn hỏi người dùng trước (kèm nội dung sắp gửi/xóa nếu đọc được),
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
    .replace(/\s*\([^()]*\)$/, "").replace(/[\s.…:!>»]+$/, "").trim();
}

const PRESSABLE = new Set(["button", "splitbutton", "menuitem", "hyperlink", ""]);
/** Nút tự vẽ bằng thẻ thường của trang web: chỉ có chữ hoặc hình, không có vai trò nút. Tên phải khớp TRỌN mới tính. */
const DRAWN = new Set([...PRESSABLE, "text", "image", "custom", "group", "pane"]);
const SEND_EXACT = new Set(["gửi", "gửi đi", "gửi ngay", "gửi tin", "gửi thư", "đăng", "đăng bài", "đăng tin", "đăng ngay", "đăng bình luận", "đăng tất cả", "xuất bản", "chia sẻ ngay", "nộp bài", "nhấn enter để gửi", "send", "send now", "post", "post now", "post all", "post comment", "publish", "publish now", "share now", "tweet", "press enter to send", "submit assignment"]);
const SEND_PREFIX = /^(?:gửi|send) \S/;
/** Chỉ mở menu/hộp chọn nơi gửi (Explorer), chưa gửi gì. */
const SEND_MENU = new Set(["send to", "gửi tới", "gửi đến"]);
const DELETE_EXACT = new Set(["xóa vĩnh viễn", "xóa mãi mãi", "xóa hẳn", "dọn sạch thùng rác", "làm trống thùng rác", "đổ sạch thùng rác", "delete permanently", "permanently delete", "delete forever", "empty the recycle bin", "move to recycle bin", "move to trash", "move to bin", "chuyển vào thùng rác", "clear data", "xóa dữ liệu", "clear browsing data", "xóa dữ liệu duyệt web", "empty recycle bin", "empty trash", "empty bin", "empty trash now", "delete all forever"]);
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

// Mức chỉ hỏi việc cao là mặc định: những nút dưới đây không được lọt xuống "vừa".
/** Mua, đăng ký gói, quyên góp, chuyển tiền: chữ ngắn đứng một mình trên thứ bấm được. */
const PURCHASE_WORD = /^(?:buy|mua|purchase|subscribe(?: now)?|start (?:your )?(?:membership|free trial)|donate(?: now)?|transfer(?: now| funds)?|upgrade now|mua gói|mua khóa học|nâng cấp ngay|nâng cấp gói|quyên góp(?: ngay)?|ủng hộ ngay)$/;
const PURCHASE_MORE = /^(?:(?:buy|donate|quyên góp) |mua (?!sắm)|upgrade (?:to|plan)(?: |$)|nâng cấp (?:lên|gói)(?: |$))/;
/** Xóa dữ liệu, gỡ hết, bỏ thay đổi chưa lưu, ghi đè tệp. */
const DISCARD = new Set(["delete data", "delete browsing data", "delete all data", "delete selected", "remove all", "gỡ tất cả", "clear history", "clear all history", "xóa lịch sử", "xóa toàn bộ lịch sử", "xóa mục đã chọn", "xóa các mục đã chọn",
  "don't save", "don’t save", "dont save", "không lưu", "không lưu thay đổi", "discard", "discard all", "discard changes", "discard all changes", "bỏ thay đổi", "hủy thay đổi",
  "replace the file in the destination", "replace the files in the destination", "thay thế tệp ở đích", "thay thế các tệp ở đích", "thay thế tệp trong đích", "thay thế các tệp trong đích"]);
/** "Delete my account", "Delete 3 items", "I understand, delete this repository". */
const DELETE_MORE = /^(?:(?:(?:i understand|yes|tôi hiểu|có|vâng)(?=[ ,])[^,]{0,40}, )(?:delete|remove|xóa)(?: |$)|(?:delete|xóa) (?:my .{1,30}|\d{1,6} .{1,20})$)/;
// Danh sách đóng ở trên không kể hết được tên nút thật ("Đồng ý và thanh toán", "Delete Server"): trên thứ BẤM ĐƯỢC còn xét ĐỘNG TỪ đứng đầu.
const PAY_VERB = /^(?:(?:đồng ý|xác nhận|hoàn tất|hoàn thành|tiếp tục|tiến hành)(?: và)? )?(?:thanh toán|chốt đơn|đặt (?:đơn|lệnh|món|xe|chỗ)|đăng ký (?:gói|hội viên|premium)|nạp (?:ngay|tiền|thẻ|\d)|trả (?:nợ|tiền|phí|góp))(?: |$)|^(?:xác nhận|hoàn tất|hoàn thành|gửi) đơn(?: hàng)?(?: |$)|^xác nhận chuyển(?: |$)|(?: và thanh toán| and pay)(?: |$)|^review pay(?: |$)/;
const PAY_VERB_EN = /^(?:(?:submit|confirm|complete|place|finish) (?:(?:your|my|the|a) )?(?:order|payment|purchase|booking|bid|reservation)|(?:proceed|continue) to (?:pay|payment|buy|checkout|check out|purchase))(?: |$)|^(?:order|book|reserve)(?: now)?$|^subscribe (?:to|and|now|for)(?: |$)/;
/** Nút chỉ ghi giá ("$9.99") là nút mua. Chỉ nút thật: liên kết ghi giá thường là thẻ sản phẩm. */
const PRICE_ONLY = /^(?:[$€£¥₫] ?\d[\d.,]*|\d[\d.,]* ?(?:[$€£¥₫]|đ|vnđ|vnd|usd))(?: ?\/ ?\p{L}{1,10})?$/u;
const DELETE_VERB = /^(?:delete|erase|destroy|terminate|purge|wipe|deactivate|revoke|kick|uninstall|discard|unregister)(?: |$)|^ban(?: (?:member|user|account|from .{1,30}|@?[\w.#-]{1,30}))?$|^remove (?:member|user|account|device|files?|permanently)(?: |$)|^clean now$|^(?:xóa|vô hiệu|khóa tài khoản|hủy đơn|tiêu hủy|dọn dẹp ngay|thu hồi quyền|đuổi|gỡ thành viên)(?: |$)/;
/** Xóa bộ lọc, ô tìm hay định dạng không mất dữ liệu. */
const HARMLESS_CLEAR = /^xóa (?:(?:tất cả |mọi )?(?:bộ lọc|định dạng)|lọc|tìm kiếm|ô tìm|từ khóa|nội dung tìm|lựa chọn)(?: |$)/;
/** Liên kết tới trang hướng dẫn hay trang thiết lập ("Delete filter help") không làm việc đó. */
const ABOUT_PAGE = / (?:help|guide|settings|options|trợ giúp|hướng dẫn)$/;
const SEND_VERB = /^(?:(?:post(?! office)|repost|retweet|publish|force[- ]push|deploy|redeploy|schedule (?:send|post))(?: |$)|(?:(?:squash and|rebase and|confirm|create a) )?merge(?: (?:pull|merge) request| branch.{0,30})?$)|^(?:đăng(?! (?:nhập|xuất|ký|kí))|lên lịch (?:gửi|đăng)|xuất bản|chia sẻ bài)(?: |$)/;

function verbIntent(n: string, role: string): Intent | null {
  if (ABOUT_PAGE.test(n)) return null;
  if (PAY_VERB.test(n) || PAY_VERB_EN.test(n) || ((role === "button" || role === "splitbutton") && PRICE_ONLY.test(n))) return "high:purchase";
  if (DELETE_VERB.test(n) && !HARMLESS_CLEAR.test(n)) return "high:delete";
  return SEND_VERB.test(n) && !SEND_MENU.has(n) ? "high:send" : null;
}

/** Trang tiện ích của trình duyệt: "Remove" ở đó là gỡ tiện ích. */
const EXTENSIONS_TITLE = /^(?:extensions|tiện ích(?: mở rộng)?) - /;
const EXTENSION_REMOVE = new Set(["remove", "remove extension", "gỡ", "gỡ bỏ", "xóa"]);

/** Hộp xác nhận xóa của Windows/ứng dụng: tiêu đề bắt đầu bằng Delete/Xóa. */
const DELETE_DIALOG = /^(?:confirm )?(?:delete|xóa)(?: |$)|^(?:confirm deletion|xác nhận xóa)/;
/** Hộp ghi đè tệp có sẵn: trả lời "Có" là mất nội dung cũ. */
const REPLACE_DIALOG = /^(?:confirm save as|xác nhận lưu (?:dưới dạng|thành|như)|confirm (?:file|folder) replace|replace or skip files|thay thế hoặc bỏ qua (?:các )?tệp|xác nhận thay thế tệp)/;
const YES = new Set(["yes", "yes to all", "có", "có với tất cả", "ok", "đồng ý", "continue", "tiếp tục", "delete", "xóa", "replace", "thay thế"]);
const losesData = (windowTitle: string | undefined): boolean => { const t = normalizeLabel(windowTitle); return DELETE_DIALOG.test(t) || REPLACE_DIALOG.test(t); };
const NO = new Set(["no", "không", "cancel", "hủy", "huỷ", "hủy bỏ", "đóng", "close", "skip", "bỏ qua"]);

// ---- gỡ ứng dụng, định dạng ổ, đặt lại máy
/** Nhãn không lẫn được: thấy ở đâu cũng là gỡ/định dạng/đặt lại. "Gỡ bỏ" phải đứng một mình hoặc kèm ứng dụng/tiện ích ("Gỡ bỏ định dạng" chỉ là bỏ định dạng chữ). */
const REMOVAL_SURE = /^(?:(?:uninstall|gỡ cài đặt|gỡ ứng dụng|gỡ chương trình|reset (?:this )?(?:pc|computer)|đặt lại (?:pc|máy tính|máy)|khôi phục cài đặt gốc|factory (?:data )?reset|remove everything|xóa mọi thứ|(?:remove|delete) (?:app|application|program|extension)|(?:format|erase|clean) (?:disk|drive|volume)|định dạng (?:ổ đĩa|ổ|đĩa|phân vùng)|delete (?:volume|partition)|xóa (?:phân vùng|ổ đĩa)|(?:remove from|gỡ bỏ khỏi) (?:chrome|edge|firefox))(?: |\/|$)|gỡ bỏ(?: (?:ứng dụng|chương trình|phần mềm|tiện ích))?$)/;
/** Chữ mơ hồ ("Remove", "Định dạng", "Đặt lại"…): chỉ tính khi cửa sổ cho biết đang gỡ/định dạng/đặt lại. Menu Định dạng của Word không tính. */
const REMOVAL_WORD = /^(?:uninstall|remove|gỡ|reset|đặt lại|format|định dạng)(?: |$)/;
/** Nút đi tiếp trong hộp thoại gỡ/định dạng/đặt lại. */
const REMOVAL_GO = new Set(["yes", "yes to all", "có", "có với tất cả", "ok", "đồng ý", "continue", "tiếp tục", "next", "tiếp theo", "delete", "xóa", "start", "bắt đầu", "keep my files", "giữ tệp của tôi"]);
const INSTALL = /^(?:install|cài đặt)(?: now| ngay)?$/;
const UNINSTALLER_EXE = /^(?:unins\d{0,3}|un_[a-z]|au_|systemreset|.{0,80}(?:uninstall|uninst)(?:er)?)\.exe$/;
const SETUP_EXE = /^(?:msiexec|.{0,80}(?:setup|installer)[\w .()-]{0,40})\.exe$/;
const REMOVAL_TITLE = /^(?:(?:uninstall|gỡ cài đặt|gỡ bỏ|reset this pc|đặt lại (?:pc|máy tính))(?: |$)|(?:format|định dạng) (?:.{0,80}\([a-z]:\)|[a-z]:))| (?:uninstall(?:er|ation)?|gỡ cài đặt)$/;
const PROGRAMS_TITLE = /^(?:programs and features|chương trình và tính năng|apps (?:&|and) features|installed apps|ứng dụng đã cài đặt)(?: |$)/;
/** Trình soạn thảo: tên tệp "uninstall.ps1" trên tiêu đề không biến cửa sổ thành hộp thoại gỡ. */
const WRITING_EXE = /^(?:winword|excel|powerpnt|notepad|notepad\+\+|wordpad|onenote|code|cursor|devenv|sublime_text|obsidian|notion|idea64|pycharm64|webstorm64)\.exe$/;

type Surface = "removal" | "programs" | "settings" | "disk" | "setup" | null;
/** Loại cửa sổ theo tiến trình và tiêu đề. Trang web (trình duyệt) không bao giờ là một trong các loại này. */
export function removalSurface(exe: string | undefined, windowTitle: string | undefined): Surface {
  const e = (exe ?? "").toLowerCase(), title = (windowTitle ?? "").normalize("NFC").replace(HIDDEN, "").toLowerCase().trim();
  if (BROWSER_EXE.test(e)) return null;
  if (UNINSTALLER_EXE.test(e)) return "removal";
  if (!WRITING_EXE.test(e)) {
    if (REMOVAL_TITLE.test(title)) return "removal";
    if (PROGRAMS_TITLE.test(title)) return "programs";
  }
  if (e === "systemsettings.exe" || (e === "applicationframehost.exe" && /^(?:settings|cài đặt)$/.test(title))) return "settings";
  if (e === "mmc.exe" && /disk management|quản lý đĩa|computer management|quản lý máy tính/.test(title)) return "disk";
  return SETUP_EXE.test(e) ? "setup" : null;
}
function removalIntent(n: string, role: string, exe: string, title: string): Intent | null {
  if (n.length > 60) return null;
  if (REMOVAL_SURE.test(n)) return "high:delete";
  // Menu chuột phải của một ổ đĩa trong File Explorer: "Format…".
  if (exe === "explorer.exe" && (n === "format" || n === "định dạng") && (role === "menuitem" || role === "button")) return "high:delete";
  const where = removalSurface(exe, title);
  if (!where) return null;
  if (REMOVAL_WORD.test(n) || (where === "removal" && REMOVAL_GO.has(n))) return "high:delete";
  return where === "setup" && INSTALL.test(n) ? "high:exec" : null;
}

const exeOf = (s: string | undefined): string => (s ?? "").toLowerCase();
const isCalculator = (t: TargetInfo): boolean => /^calc/.test(exeOf(t.exe)) || /^(?:máy tính|calculator)/i.test(t.windowTitle.normalize("NFC"));

function labelIntent(t: TargetInfo): Intent | null {
  const n = normalizeLabel(t.name), role = t.role.toLowerCase(), chat = isChat(exeOf(t.exe), t.windowTitle), web = BROWSER_EXE.test(exeOf(t.exe));
  // Biểu tượng gửi của nhiều ứng dụng chat không có tên. Không biết nó là gì thì hỏi.
  if (!n) return chat && NAMELESS.has(role) ? "high:send" : null;
  if (losesData(t.windowTitle) && YES.has(n)) return "high:delete";
  if (DRAWN.has(role)) { const r = removalIntent(n, role, exeOf(t.exe), t.windowTitle); if (r) return r; }
  if (SEND_EXACT.has(n) && role !== "tabitem") return "high:send";
  if (PURCHASE.test(n)) return "high:purchase";
  if (PRESSABLE.has(role) && n.length <= 60 && SEND_PREFIX.test(n) && !SEND_MENU.has(n)) return "high:send";
  if (PRESSABLE.has(role) && n.length <= 40 && PURCHASE_PREFIX.test(n)) return "high:purchase";
  if ((chat || web) && DRAWN.has(role)) {
    if (ONLINE_SEND.has(n) || CALL.test(n) || (web && !isMailTitle(t.windowTitle) && WEB_SEND.has(n))) return "high:send";
    if (LEAVE.test(n)) return "high:delete";
  }
  if (DELETE_EXACT.has(n) || DISCARD.has(n)) return "high:delete";
  if (n.length <= 60 && DRAWN.has(role)) {
    if (PURCHASE_WORD.test(n) || (PRESSABLE.has(role) && PURCHASE_MORE.test(n))) return "high:purchase";
    if (DELETE_MORE.test(n)) return "high:delete";
    if (web && EXTENSION_REMOVE.has(n) && EXTENSIONS_TITLE.test(normalizeLabel(t.windowTitle))) return "high:delete";
  }
  // "Xóa" trong Explorer đưa vào Thùng rác: vẫn là xóa tệp của người dùng nên hỏi. Trong Máy tính là xóa số vừa bấm.
  if (DELETE_PLAIN.test(n) && DRAWN.has(role) && !isCalculator(t)) return "high:delete";
  return PRESSABLE.has(role) && n.length <= 60 && !isCalculator(t) ? verbIntent(n, role) : null;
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
/** Ứng dụng hoặc trang chat: nhiều nút gửi ngay một phát (nhãn dán, thích nhanh) không có tên để nhận ra. */
export const isChatApp = (exe: string, title: string): boolean => isChat(exeOf(exe), title);
export const isBrowserExe = (exe: string | undefined): boolean => BROWSER_EXE.test((exe ?? "").toLowerCase());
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
/** Riêng ứng dụng chat: tiêu điểm báo là cả cửa sổ (hoặc không báo loại) vẫn có thể là ô soạn đang gõ, nên không loại "window". */
const NOT_CHAT_COMPOSER = /button|item|list|tree|menu|\btab|checkbox|hyperlink|image|slider|scrollbar|toolbar|header/;
const isField = (f: FocusInfo): boolean => /edit|document|custom|group/i.test(f.controlType ?? "");
/** Ô đang nhận phím là ô soạn tin/bình luận, nơi Enter thường là GỬI. */
export function isMessageField(f: FocusInfo | null | undefined): boolean {
  if (!f) return false;
  const name = (f.name ?? "").normalize("NFC").trim(), exe = exeOf(f.processName), kind = (f.controlType ?? "").toLowerCase(), title = (f.windowTitle ?? "").normalize("NFC");
  if (SEARCHY.test(name) || MAIL_BODY.test(name) || MAIL_EXE.test(exe)) return false;
  // Trong ứng dụng chat, chỗ nào không chắc là danh sách, nút hay ô tìm kiếm thì coi là ô soạn.
  if (CHAT_EXE.test(exe)) return !NOT_CHAT_COMPOSER.test(kind);
  if (isChat(exe, title) && !NOT_COMPOSER.test(kind) && kind !== "") return true;
  if (!isField(f)) return false;
  if (MESSAGE_FIELD.test(name)) return true;
  // Trang web bất kỳ: Enter trong ô nhập là gửi biểu mẫu, bình luận hoặc tin nhắn. Trang soạn tài liệu và hộp thư (gửi bằng Ctrl+Enter) thì không.
  return BROWSER_EXE.test(exe) && !kind.includes("document") && !DOC_SITE.test(title) && !isMailTitle(title);
}
const isMail = (f: FocusInfo): boolean => MAIL_EXE.test(exeOf(f.processName)) || (BROWSER_EXE.test(exeOf(f.processName)) && MAIL_TITLE.test((f.windowTitle ?? "").normalize("NFC")));

/** Mục đang chọn trong danh sách (tệp, thư): phím Delete xóa nó. */
const LISTED = /listitem|treeitem|dataitem|datagrid|\.list$|\.tree$|\.table$/i;
function keyIntent(keys: readonly string[], f: FocusInfo): Intent | null {
  const isMod = (k: string): boolean => k === "ctrl" || k === "shift" || k === "alt" || k === "win";
  const mods: string[] = keys.filter(isMod), main = keys.find((k) => !isMod(k));
  const press = main === "enter" || main === "space";
  const inDialog = losesData(f.windowTitle);
  if (inDialog && !NO.has(normalizeLabel(f.name)) && press) return "high:delete";
  if (inDialog && (main === "y" || main === "c") && !mods.includes("ctrl")) return "high:delete";
  const exe = exeOf(f.processName), kind = f.controlType ?? "", surface = removalSurface(exe, f.windowTitle);
  if (press && surface === "removal" && !/edit/i.test(kind) && !NO.has(normalizeLabel(f.name))) return "high:delete";
  if (press && mods.length === 0 && surface === "programs" && LISTED.test(kind)) return "high:delete";
  // Delete (Ctrl+D trong Explorer) trên một mục đang chọn là xóa tệp/thư. Trong ô nhập chữ thì chỉ xóa chữ; ô của bảng tính chỉ xóa nội dung ô (Ctrl+Z được).
  const erase = (main === "delete" && (mods.length === 0 || mods.join() === "shift")) || (exe === "explorer.exe" && main === "d" && mods.join() === "ctrl");
  if (erase && exe !== "excel.exe" && (LISTED.test(kind) || (exe === "explorer.exe" && kind !== "" && !isField(f)))) return "high:delete";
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
const isEntry = (t: TargetInfo): boolean => t.role === "listitem" || t.role === "treeitem" || t.role === "dataitem";
const opensProgram = (t: TargetInfo): boolean => isEntry(t) && RUNNABLE.test(t.name.normalize("NFC").replace(HIDDEN, "").trim());
/** Mở một mục mà việc mở chính là gỡ: lối tắt "Uninstall X", hoặc chương trình trong Programs and Features. */
const opensRemoval = (t: TargetInfo): boolean => isEntry(t) && (REMOVAL_SURE.test(normalizeLabel(t.name)) || UNINSTALLER_EXE.test(t.name.replace(HIDDEN, "").trim().toLowerCase()) || removalSurface(t.exe, t.windowTitle) === "programs");
/** Nhấp đúp / kích hoạt một mục: gỡ, chạy chương trình, hay như bấm thường. */
const openIntent = (t: TargetInfo): Intent | null => (opensRemoval(t) ? "high:delete" : opensProgram(t) ? "high:exec" : labelIntent(t));
export const isDeleteDialog = (windowTitle: string): boolean => losesData(windowTitle);

/** Ý định khó rút lại của một hành động, theo ô đang nhận phím và điều khiển dưới điểm nhấp. */
/** Bấm vào chỗ KHÔNG đọc được tên trong cửa sổ gỡ/định dạng/đặt lại (trình gỡ tự vẽ): không biết là nút gì thì hỏi. */
function blindRemovalPress(a: CuAction, focus: FocusInfo | null | undefined, target: TargetInfo | null | undefined): boolean {
  const press = (a.type === "click" && a.button === "left") || (a.type === "mouse_button" && a.down) || a.type === "ui_invoke";
  return press && !normalizeLabel(target?.name) && removalSurface(target?.exe ?? focus?.processName, target?.windowTitle ?? focus?.windowTitle) === "removal";
}
export function intentOf(a: CuAction, focus: FocusInfo | null | undefined, target: TargetInfo | null | undefined): Intent | null {
  if (blindRemovalPress(a, focus, target)) return "high:delete";
  switch (a.type) {
    case "click": return a.button === "left" && target ? (a.count >= 2 ? openIntent(target) : labelIntent(target)) : null;
    case "mouse_button": return a.down && target ? labelIntent(target) : null;
    // Nhấn rồi nhả ngay trên một nút cũng là bấm nút đó: kéo hay vẽ không được là đường vòng qua bước hỏi.
    // Kéo sang ứng dụng khác: thả một tệp vào khung chat hay trang web là gửi tệp đó đi, không có nút Gửi nào để hỏi.
    case "drag": return target ? labelIntent(target) ?? (target.drop ? "high:drop" : null) : null;
    case "draw": return target ? labelIntent(target) : null;
    case "ui_invoke": return target ? openIntent(target) : null;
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
