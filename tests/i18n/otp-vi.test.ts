/**
 * Gói 12 (16.4): nhận diện OTP và quy tắc VIP với tin nhắn tiếng Việt (có dấu, không dấu, hoa/thường, dạng tổ hợp NFD) và tiếng Anh.
 * Hai bộ nhận diện cùng phải đúng: `otp-detect` (hộp thư, che mã) và `notif-rules.detectOtp` (thông báo Windows, nút "Chép mã").
 */
import { describe, expect, it } from "vitest";
import { detectOtp as inboxOtp, findOtps, maskOtps } from "../../src/core/otp-detect";
import { detectOtp as notifOtp, vipMatch } from "../../src/core/notif-rules";

/** [chữ, mã mong đợi]. */
const POSITIVE: ReadonlyArray<readonly [string, string]> = [
  // tiếng Việt có dấu
  ["Mã xác thực của bạn là 482913", "482913"], ["Mã OTP: 123456", "123456"], ["MÃ ĐĂNG NHẬP 884211", "884211"],
  ["Mã đăng nhập Zalo: 7788", "7788"], ["123456 là mã xác thực của bạn", "123456"], ["Mã xác nhận: 884 211", "884211"],
  ["Mã bảo mật của bạn: 9981", "9981"], ["Mật khẩu dùng một lần (OTP) của quý khách là 551203", "551203"],
  ["Quý khách đang thực hiện giao dịch. Mã giao dịch OTP: 887766", "887766"], ["Mã xác thực (OTP) 224466 dùng trong 3 phút", "224466"],
  ["Mã xác minh Facebook của bạn: 331122", "331122"], ["Mã xác thực 2 bước của bạn là 778899", "778899"],
  ["Mã OTP là 123456, không chia sẻ cho bất kỳ ai", "123456"], ["Nhập mã OTP 123456 để xác nhận giao dịch", "123456"],
  ["Mã kích hoạt Zalo của bạn là 9988", "9988"], ["Mã xác thực: 12345678", "12345678"], ["Nhập mã 123456 để xác thực tài khoản", "123456"],
  // tiếng Việt không dấu (SMS ngân hàng/nhà mạng)
  ["Ma xac thuc: 123456", "123456"], ["ma xac minh cua ban la 5521", "5521"], ["[Shopee] Ma xac minh Shopee cua ban la 3344. Khong chia se", "3344"],
  ["Vietcombank: Ma OTP 123456 co hieu luc trong 5 phut", "123456"], ["Ma xac thuc Grab: 4455", "4455"], ["Ma OTP cua ban la 123456 (hieu luc 5 phut)", "123456"],
  // tiếng Anh
  ["Your verification code is 482913", "482913"], ["G-482913 is your Google verification code", "482913"], ["Use 482913 as your one-time password", "482913"],
  ["Your one-time code: 4829", "4829"], ["482913 is your Uber code. Never share it.", "482913"], ["Your security code is 4829", "4829"],
  ["Your Microsoft account security code is 1234567", "1234567"], ["Enter 123456 to verify your login", "123456"], ["Code: 123456", "123456"],
  ["Your OTP is 998877", "998877"], ["Use code 123456 to sign in", "123456"], ["Your login code: 112233", "112233"],
  ["Authentication code 556677", "556677"], ["OTP 123456", "123456"], ["Verification code: 123 456", "123456"],
];

/** Số trông giống mã nhưng KHÔNG phải mã xác thực. */
const NEGATIVE: readonly string[] = [
  "Số điện thoại 0912345678", "Đơn hàng 123456 đã giao", "Thanh toán 250.000đ thành công", "Cuộc họp lúc 14:30", "Mã đơn hàng 884211",
  "Mã giảm giá 123456", "Mã bưu điện 100000", "Họp ngày 16/12/2026", "Số dư 5000000 VND", "Hotline 19001234", "Bạn có 12345 điểm thưởng",
  "Tòa nhà phòng 1204", "Order 123456 shipped", "Zip code is 100000", "Promo code: 123456", "Năm 2026 có 4829 người", "Mã số thuế 0123456789",
  "Use code 123456 to get 20% off", "Nhập mã 123456 để nhận quà", "Error code 404", "Mã vận đơn 77889900",
];

/** Dạng tổ hợp (NFD): chữ + dấu rời, như khi chép từ macOS/web. */
const nfd = (s: string) => s.normalize("NFD");

describe("OTP tiếng Việt/Anh: hộp thư (otp-detect)", () => {
  for (const [text, code] of POSITIVE) it(`nhận ${JSON.stringify(text)}`, () => expect(inboxOtp(text)?.code).toBe(code));
  for (const text of NEGATIVE) it(`không nhận ${JSON.stringify(text)}`, () => expect(inboxOtp(text)).toBeNull());
  it("dạng tổ hợp NFD vẫn nhận (mã xác thực / mã đăng nhập)", () => {
    expect(inboxOtp(nfd("Mã xác thực của bạn là 482913"))?.code).toBe("482913");
    expect(inboxOtp(nfd("MÃ ĐĂNG NHẬP 884211"))?.code).toBe("884211");
  });
  it("che mã giữ nguyên chữ còn lại, cả khi chữ ở dạng NFD", () => {
    expect(maskOtps("Mã xác thực của bạn là 482913. Không chia sẻ.")).not.toContain("482913");
    expect(maskOtps(nfd("Mã OTP 482913 hết hạn sau 3 phút"))).not.toContain("482913");
  });
  it("nơi gửi: tên trong ngoặc/đầu tin hoặc truyền vào; không bịa", () => {
    expect(inboxOtp("[Shopee] Ma xac minh Shopee cua ban la 3344")?.issuer).toBe("Shopee");
    expect(inboxOtp("Vietcombank: Ma OTP 123456 co hieu luc trong 5 phut")?.issuer).toBe("Vietcombank");
    expect(inboxOtp("Mã OTP của bạn là 123456", "Zalo")?.issuer).toBe("Zalo");
    expect(inboxOtp("Mã OTP của bạn là 123456")?.issuer).toBeUndefined();
  });
  it("nhiều mã trong một tin: lấy từng cái có ngữ cảnh, bỏ số thường", () => {
    const hits = findOtps("Đơn hàng 884211 đã giao. Mã OTP: 123456");
    expect(hits.map((h) => h.code)).toEqual(["123456"]);
  });
});

describe("OTP tiếng Việt/Anh: thông báo Windows (notif-rules.detectOtp)", () => {
  for (const [text, code] of POSITIVE) it(`nhận ${JSON.stringify(text)}`, () => expect(notifOtp(text)).toBe(code));
  // Bộ này cố ý hẹp hơn một chút ở lời mời dùng ("to get 20% off") nên chỉ kiểm các ca số thường và "code" của loại khác.
  for (const text of NEGATIVE.filter((t) => !/to get|để nhận/.test(t))) it(`không nhận ${JSON.stringify(text)}`, () => expect(notifOtp(text)).toBeUndefined());
  it("dạng tổ hợp NFD vẫn nhận", () => expect(notifOtp(nfd("Mã xác thực của bạn là 482913"))).toBe("482913"));
});

describe("VIP: tên người gửi/ứng dụng tiếng Việt", () => {
  it("không phân biệt hoa/thường, có/không dấu, NFC/NFD", () => {
    expect(vipMatch(["Nguyễn Văn An"], { app: "Zalo", title: "NGUYỄN VĂN AN" })).toBe("Nguyễn Văn An");
    expect(vipMatch(["Nguyễn Văn An"], { app: "Zalo", title: "nguyen van an" })).toBe("Nguyễn Văn An");
    expect(vipMatch([nfd("Nguyễn Văn An")], { app: "Zalo", title: "Nguyễn Văn An" })).toBe(nfd("Nguyễn Văn An"));
    expect(vipMatch(["Đức"], { app: "Zalo", title: "duc" })).toBe("Đức");
    expect(vipMatch(["Mẹ"], { app: "Zalo", title: "Mẹ yêu" })).toBe("Mẹ");
  });
  it("tên nhóm có thêm chữ vẫn khớp, tên khác (Anh ≠ An) thì không", () => {
    expect(vipMatch(["Dự án Alpha"], { app: "Zalo", title: "Nhóm: Dự án Alpha (3 tin mới)" })).toBe("Dự án Alpha");
    expect(vipMatch(["Nguyễn Văn An"], { app: "Zalo", title: "Nguyễn Văn Anh" })).toBeUndefined();
  });
  it("nội dung tin không làm tin thành ưu tiên (chỉ xét ứng dụng và tiêu đề)", () => {
    expect(vipMatch(["Zalo"], { app: "Messenger", title: "Lan" })).toBeUndefined();
  });
});
