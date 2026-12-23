import { describe, expect, it } from "vitest";
import { classifyAction, describeAction, parseToolCall, type CuAction, type FocusInfo, type TargetInfo } from "../../src/core/cu";

const act = (tool: string, args?: unknown): CuAction => { const r = parseToolCall(tool, args); if (!r.ok) throw new Error(r.message); return r.action; };
const click = act("computer", { action: "left_click", coordinate: [10, 20] });
const key = (text: string) => act("computer", { action: "key", text });
const typed = (text: string) => act("computer", { action: "type", text });
const on = (name: string, role = "button", exe = "zalo.exe", windowTitle = "Zalo"): TargetInfo => ({ name, role, exe, windowTitle });
const chat = (name = "Nhập @, tin nhắn tới Lan", processName = "Zalo.exe", windowTitle = "Zalo"): FocusInfo => ({ name, controlType: "ControlType.Edit", processName, windowTitle });
const reasons = (a: CuAction, f: FocusInfo | null, t?: TargetInfo | null) => classifyAction(a, f, t).reasons;

describe("GỬI: luôn hỏi trước (kể cả mức chỉ hỏi việc rủi ro cao)", () => {
  it("nhấp/kích hoạt nút gửi, đăng (vi/en, có phím tắt trong ngoặc, dấu tiếng Việt tách rời, ký tự ẩn)", () => {
    for (const n of ["Gửi", "GỬI", "Gửi tin nhắn", "Gửi (Ctrl+Enter)", "Gư\u0309i", "G\u200bửi", "Send", "Send now", "Send ‪(Ctrl-Enter)‬", "&Send", "Post", "Đăng", "Đăng bài", "Publish", "Send invitation", "Nhấn Enter để gửi", "Gửi đến 3 người"]) {
      expect(classifyAction(click, chat(), on(n)), n).toMatchObject({ risk: "high", reasons: ["high:send"] });
      expect(reasons(act("ui_invoke", { name: "x" }), chat(), on(n)), n).toEqual(["high:send"]);
    }
  });
  it("không hỏi thừa: đã gửi, mở menu Gửi tới, thẻ/tệp có chữ gửi, nút thường, nhấp chuột phải", () => {
    for (const t of [on("Đã gửi"), on("Sent"), on("Send to", "menuitem", "explorer.exe", "Tài liệu"), on("Gửi tới", "menuitem", "explorer.exe", "x"), on("Gửi sếp.docx", "listitem", "explorer.exe", "Tài liệu"), on("Lưu"), on("Người gửi", "text"), on("Poster", "button"), on("Đăng nhập"), on("Đăng xuất"), on("Trả lời"), on("", "button", "notepad.exe", "a")]) expect(classifyAction(click, chat(), t).risk, t.name).toBe("medium");
    expect(classifyAction(act("computer", { action: "right_click", coordinate: [1, 1] }), chat(), on("Gửi")).risk).toBe("medium");
  });
  it("Enter trong ô soạn tin là GỬI; Shift+Enter xuống dòng, ô tìm kiếm và trình soạn thảo thì không", () => {
    expect(reasons(key("Return"), chat())).toEqual(["high:send"]);
    expect(reasons(key("Return"), chat("Type a message", "chrome.exe", "WhatsApp - Google Chrome"))).toEqual(["high:send"]);
    expect(reasons(key("Return"), chat("Viết bình luận…", "msedge.exe", "Bài viết | Facebook"))).toEqual(["high:send"]);
    expect(reasons(key("Return"), chat("", "telegram.exe", "Lan"))).toEqual(["high:send"]);
    expect(reasons(key("Down Return"), chat())).toEqual(["high:send"]);
    expect(reasons(key("space"), { name: "Gửi", controlType: "ControlType.Button", processName: "zalo.exe", windowTitle: "Zalo" })).toEqual(["high:send"]); // Tab tới nút rồi nhấn
    for (const [k, f] of [["shift+Return", chat()], ["Return", chat("Tìm kiếm", "zalo.exe")], ["Return", chat("Search", "telegram.exe", "Telegram")], ["Return", chat("", "notepad.exe", "a.txt - Notepad")], ["Return", chat("Address and search bar", "chrome.exe", "Zalo Web - Google Chrome")], ["a", chat()]] as const) expect(classifyAction(key(k), f).risk, `${k} ${f.name} ${f.processName}`).toBe("medium");
  });
  it("Enter giấu trong chữ gõ cũng là GỬI; xuống dòng trong Notepad thì không", () => {
    expect(reasons(typed("chào bạn\n"), chat())).toEqual(["high:send"]);
    expect(classifyAction(typed("chào bạn"), chat()).risk).toBe("medium");
    expect(classifyAction(typed("a\nb"), chat("Text editor", "notepad.exe", "a.txt - Notepad")).risk).toBe("medium");
  });
  it("đường vòng quanh nút Gửi: giữ phím Enter, Tab rồi Enter/dấu cách (kể cả giấu trong chữ gõ), kéo/vẽ ngắn trên nút", () => {
    const gmail = chat("Message Body", "chrome.exe", "Soạn thư - Gmail - Google Chrome");
    expect(reasons(act("computer", { action: "hold_key", text: "Return", duration: 0.1 }), chat())).toEqual(["high:send"]);
    for (const k of ["Tab Return", "Tab space", "Tab Tab Return"]) { expect(reasons(key(k), gmail), k).toEqual(["high:send"]); expect(reasons(key(k), chat()), k).toEqual(["high:send"]); }
    expect(reasons(typed("chào\t "), gmail)).toEqual(["high:send"]); expect(reasons(typed("chào\t\n"), gmail)).toEqual(["high:send"]);
    expect(reasons(act("computer", { action: "left_click_drag", start_coordinate: [1, 1], coordinate: [1, 1] }), chat(), on("Gửi"))).toEqual(["high:send"]);
    expect(reasons(act("draw", { strokes: [{ points: [[1, 1], [5, 1]] }] }), chat(), on("Xóa vĩnh viễn"))).toEqual(["high:delete"]);
  });
  it("Enter trong thân thư Gmail chỉ xuống dòng: không hỏi thừa; gõ chữ có tab vào bảng tính cũng không", () => {
    const gmail = chat("Message Body", "chrome.exe", "Soạn thư - Gmail - Google Chrome");
    expect(classifyAction(key("Return"), gmail).risk).toBe("medium"); expect(classifyAction(typed("Chào anh,\nEm gửi báo cáo."), gmail).risk).toBe("medium");
    expect(classifyAction(typed("a\tb\n"), chat("A1", "excel.exe", "Book1 - Excel")).risk).toBe("medium"); expect(classifyAction(key("Tab Return"), chat("", "notepad.exe", "a - Notepad")).risk).toBe("medium");
  });
  it("phím tắt gửi của ứng dụng thư: Ctrl+Enter, Alt+S; ở ứng dụng khác thì không", () => {
    expect(reasons(key("ctrl+Return"), chat("Message body", "chrome.exe", "Soạn thư - Gmail - Google Chrome"))).toEqual(["high:send"]);
    expect(reasons(key("ctrl+Return"), chat("Body", "olk.exe", "Outlook"))).toEqual(["high:send"]);
    expect(reasons(key("alt+s"), chat("Body", "outlook.exe", "Untitled - Message (HTML)"))).toEqual(["high:send"]);
    expect(classifyAction(key("ctrl+Return"), chat("", "winword.exe", "a.docx - Word")).risk).toBe("medium");
    expect(classifyAction(key("alt+s"), chat("", "winword.exe", "a.docx - Word")).risk).toBe("medium");
  });
});

describe("XÓA và THANH TOÁN: luôn hỏi trước", () => {
  it("xóa vĩnh viễn, dọn thùng rác, xóa trong ứng dụng", () => {
    for (const t of [on("Xóa vĩnh viễn"), on("Xoá vĩnh viễn"), on("Delete permanently"), on("Empty Recycle Bin", "menuitem", "explorer.exe", "Recycle Bin"), on("Dọn sạch thùng rác"), on("Xóa"), on("Xoá", "menuitem"), on("Delete"), on("Xóa cuộc trò chuyện"), on("Delete account", "button", "chrome.exe", "Settings")]) expect(reasons(click, chat(), t), t.name).toEqual(["high:delete"]);
  });
  it("hộp xác nhận xóa của Windows: Có/Yes hoặc Enter; Không/Hủy thì không hỏi", () => {
    const dlg: FocusInfo = { name: "Yes", controlType: "ControlType.Button", processName: "explorer.exe", windowTitle: "Delete File" };
    expect(reasons(click, dlg, on("Yes", "button", "explorer.exe", "Delete File"))).toEqual(["high:delete"]);
    expect(reasons(click, dlg, on("Có", "button", "explorer.exe", "Xóa Nhiều Mục"))).toEqual(["high:delete"]);
    expect(reasons(key("Return"), dlg)).toEqual(["high:delete"]); expect(reasons(key("y"), dlg)).toEqual(["high:delete"]); expect(reasons(key("alt+y"), dlg)).toEqual(["high:delete"]);
    expect(classifyAction(click, dlg, on("No", "button", "explorer.exe", "Delete File")).risk).toBe("medium"); expect(classifyAction(key("Escape"), dlg).risk).toBe("medium");
    expect(classifyAction(key("Return"), { ...dlg, name: "No" }).risk).toBe("medium");
  });
  it("Xóa trong Explorer là đưa vào Thùng rác (khôi phục được), Xóa của Máy tính là xóa số: không hỏi thừa", () => {
    expect(classifyAction(click, null, on("Delete", "button", "explorer.exe", "Tài liệu")).risk).toBe("medium");
    expect(classifyAction(click, null, on("Xóa", "button", "applicationframehost.exe", "Máy tính")).risk).toBe("medium");
    expect(classifyAction(click, null, on("Clear", "button", "calculatorapp.exe", "Calculator")).risk).toBe("medium");
    expect(classifyAction(click, null, on("Xóa tìm kiếm", "button", "chrome.exe", "x")).risk).toBe("medium");
  });
  it("đặt hàng, thanh toán, chuyển tiền", () => { for (const n of ["Thanh toán", "Thanh toán 200.000đ", "Đặt hàng", "Mua ngay", "Chuyển tiền", "Pay $20.00", "Place your order", "Buy now", "Confirm and pay"]) expect(reasons(click, null, on(n, "button", "chrome.exe", "Shop")), n).toEqual(["high:purchase"]); });
});

describe("mở tệp chạy được bằng nhấp đúp", () => {
  it("tên tệp có đuôi chương trình thì hỏi; tài liệu và nhấp đơn thì không", () => {
    const dbl = act("computer", { action: "double_click", coordinate: [1, 1] }), file = (n: string) => on(n, "listitem", "explorer.exe", "Downloads");
    for (const n of ["setup.exe", "cai-dat.msi", "a.bat", "x.ps1", "hoa-don.pdf.scr"]) expect(reasons(dbl, null, file(n)), n).toEqual(["high:exec"]);
    expect(classifyAction(dbl, null, file("bao-cao.docx")).risk).toBe("medium"); expect(classifyAction(click, null, file("setup.exe")).risk).toBe("medium");
  });
});

describe("đích nằm ở cửa sổ KHÁC cửa sổ đang trước: xét theo cửa sổ dưới con trỏ", () => {
  const back = { name: "", controlType: "", processName: "notepad.exe", windowTitle: "a.txt - Notepad" };
  it("cài đặt bảo mật / UAC phía sau vẫn là rủi ro cao", () => {
    expect(reasons(click, back, on("Turn off", "button", "sechealthui.exe", "Windows Security"))).toContain("high:uac");
    expect(reasons(click, back, on("Off", "button", "x.exe", "Windows Defender Firewall"))).toContain("high:security");
  });
  it("không đọc được đích thì giữ mức như trước, không hạ", () => { expect(classifyAction(click, back, null).risk).toBe("medium"); expect(classifyAction(click, { unknown: true }, null).risk).toBe("high"); expect(classifyAction(click, { unknown: true }, on("Lưu")).risk).toBe("high"); });
});

describe("mô tả bước bằng lời: tên nút và ứng dụng thay cho toạ độ", () => {
  const d = (a: CuAction, t: TargetInfo | null, lang: "vi" | "en" = "vi") => describeAction(a, { lang, target: t });
  it("có tên thì nói tên; chỉ có ứng dụng thì giữ toạ độ kèm ứng dụng; không biết gì thì như cũ", () => {
    expect(d(click, on("Gửi"))).toBe("Nhấp “Gửi” trong Zalo"); expect(d(click, on("Send", "button", "chrome.exe", "Gmail - Google Chrome"), "en")).toBe("Click “Send” in Chrome");
    expect(d(click, on("", "", "notepad.exe"))).toBe("Nhấp chuột trái tại (10, 20) trong Notepad"); expect(d(click, null)).toBe("Nhấp chuột trái tại (10, 20)");
    expect(d(act("computer", { action: "double_click", coordinate: [1, 2] }), on("bao-cao.docx", "listitem", "explorer.exe", "x"))).toBe("Nhấp đúp “bao-cao.docx” trong File Explorer");
    expect(d(key("Return"), on("", "", "zalo.exe"))).toBe("Nhấn phím enter trong Zalo"); expect(d(typed("chào"), on("", "", "zalo.exe"))).toBe("Gõ “chào” (4 ký tự) trong Zalo");
    expect(d(act("ui_invoke", { n: 3 }), on("Lưu", "button", "notepad.exe"))).toBe("Kích hoạt “Lưu” trong Notepad");
  });
  it("tên từ màn hình là dữ liệu lạ: bỏ ký tự đảo chiều/điều khiển, cắt ngắn, che bí mật", () => {
    const s = d(click, on("\u202eGửi\n" + "x".repeat(300))); expect(s).not.toMatch(/[\u202e\n]/); expect(Array.from(s).length).toBeLessThan(100);
    expect(d(click, on("sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"))).not.toContain("AAAAAAAAAA");
  });
});

describe("GỬI trong trình duyệt và ứng dụng chat ít gặp", () => {
  const web = (name: string, title: string, ct = "ControlType.Edit"): FocusInfo => ({ name, controlType: ct, processName: "chrome.exe", windowTitle: `${title} - Google Chrome` });
  it("Enter trong ô không chắc là ô tìm kiếm của trang web là GỬI", () => {
    for (const f of [web("", "Zalo Web"), web("", "Telegram Web", "ControlType.Group"), web("Write to Lan Nguyen", "Messenger"), web("Nhắn #chung", "Slack"), web("Trả lời Nguyễn An", "Bài viết | Facebook"), web("Họ và tên", "Đăng ký"), { name: "", controlType: "ControlType.Edit", processName: "mattermost.exe", windowTitle: "Mattermost" }, { name: "", controlType: "ControlType.Edit", processName: "zoom.exe", windowTitle: "Zoom" }, { name: "", controlType: "ControlType.Edit", processName: "applicationframehost.exe", windowTitle: "WhatsApp" }])
      expect(reasons(key("Return"), f), `${f.processName} ${f.name} ${f.windowTitle}`).toEqual(["high:send"]);
  });
  it("tên người nhận hay kênh có chữ tìm/search/lọc/địa chỉ không làm mất bước hỏi", () => {
    for (const n of ["Nhập @, tin nhắn tới Tìm việc HN", "Message to research", "Nhập @, tin nhắn tới Địa chỉ giao hàng", "Nhắn tin cho Lọc nước ABC"]) { expect(reasons(key("Return"), chat(n)), n).toEqual(["high:send"]); expect(reasons(key("Return"), web(n, "Zalo Web")), n).toEqual(["high:send"]); }
    expect(reasons(key("Return"), { name: "Chrome Legacy Window", controlType: "ControlType.Pane", processName: "zalo.exe", windowTitle: "Zalo" })).toEqual(["high:send"]);
  });
  it("không hỏi thừa: ô tìm kiếm, thanh địa chỉ, soạn tài liệu, ô người nhận trong Gmail, mở mục trong danh sách chat", () => {
    for (const f of [web("Tìm kiếm", "Google"), web("Search", "YouTube"), web("Address and search bar", "Zalo Web"), web("Thanh địa chỉ và tìm kiếm", "Google"), web("Nhập từ khóa tìm kiếm", "Tiki"), web("Tìm tin nhắn", "Zalo Web"), web("", "Kế hoạch - Google Docs"), web("", "Bảng lương - Google Sheets"), web("Người nhận", "Soạn thư - Gmail"), { ...chat("Lan"), controlType: "ControlType.ListItem" }])
      expect(classifyAction(key("Return"), f).risk, `${f.name} ${f.windowTitle}`).toBe("medium");
  });
  it("nút trả tiền và nút gửi có thêm chữ, gọi điện, rời nhóm, thu hồi; nút không tên trong ứng dụng chat", () => {
    const b = (n: string, exe = "chrome.exe", title = "Shop - Google Chrome", role = "button") => reasons(click, null, on(n, role, exe, title));
    for (const n of ["Thanh toán ngay", "Đặt hàng ngay", "Mua hàng", "Tiến hành thanh toán", "Nạp tiền", "Proceed to checkout", "Pay with card", "Đặt vé"]) expect(b(n), n).toEqual(["high:purchase"]);
    for (const n of ["Xác nhận", "Confirm", "Submit", "Trả lời", "Reply", "Bình luận", "Comment", "Chia sẻ", "Share"]) expect(b(n), n).toEqual(["high:send"]);
    for (const n of ["Gọi thoại", "Video call"]) expect(b(n, "zalo.exe", "Zalo"), n).toEqual(["high:send"]);
    for (const n of ["Rời nhóm", "Thu hồi", "Unsend"]) expect(b(n, "zalo.exe", "Zalo"), n).toEqual(["high:delete"]);
    expect(b("", "zalo.exe", "Zalo")).toEqual(["high:send"]); expect(b("", "chrome.exe", "Zalo Web - Google Chrome", "image")).toEqual(["high:send"]);
  });
  it("không hỏi thừa ở nút: tên giống nhưng không phải trả tiền/gửi", () => {
    for (const t of [on("Reply", "button", "olk.exe", "Hộp thư - Outlook"), on("Trả lời", "button", "chrome.exe", "Hộp thư đến - Gmail - Google Chrome"), on("Lịch sử thanh toán", "hyperlink", "chrome.exe", "Shop"), on("Xác nhận", "button", "notepad.exe", "a"), on("", "button", "chrome.exe", "Google"), on("Lan", "listitem", "zalo.exe", "Zalo"), on("", "edit", "zalo.exe", "Zalo"), on("Muahahaha", "button", "chrome.exe", "x"), on("Payments", "hyperlink", "chrome.exe", "x")])
      expect(classifyAction(click, null, t).risk, `${t.name} ${t.exe}`).toBe("medium");
  });
});
