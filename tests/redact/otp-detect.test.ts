import { describe, expect, it } from "vitest";
import { detectOtp, findOtps, maskOtps, OTP_MAX_CANDIDATES } from "../../src/core/otp-detect";

// Chuỗi giả; không phải mã thật.
const POS: Array<[string, string, string, string?]> = [
  // [tên, văn bản, mã mong đợi, issuer mong đợi (nếu suy ra được)]
  ["vi: Mã OTP của bạn là", "Mã OTP của bạn là 482913. Không chia sẻ cho ai.", "482913"],
  ["vi: Ma OTP la (không dấu)", "Vietcombank: Ma OTP la 739104. Hieu luc 5 phut", "739104", "Vietcombank"],
  ["vi: mã xác thực giao dịch", "Mã xác thực giao dịch: 55621", "55621"],
  ["vi: mã xác minh", "Mã xác minh của bạn là 8841", "8841"],
  ["vi: mã đăng nhập", "Mã đăng nhập Zalo: 120394", "120394"],
  ["vi: mã bảo mật", "Mã bảo mật: 7731", "7731"],
  ["vi: mã kích hoạt", "Mã kích hoạt tài khoản 902817", "902817"],
  ["vi: mật khẩu một lần", "Mật khẩu một lần của bạn: 4417", "4417"],
  ["vi: mã sau số", "123456 là mã OTP của bạn", "123456"],
  ["vi: định dạng 3-3", "Mã xác thực: 482 913", "482913"],
  ["en: verification code is", "Your verification code is 739104", "739104"],
  ["en: Google G-", "G-582039 is your Google verification code.", "582039", "Google"],
  ["en: one-time password", "Use one-time password 884201 to sign in", "884201"],
  ["en: OTP colon", "OTP: 120394", "120394"],
  ["en: security code", "Your security code: 4471", "4471"],
  ["en: login code 3-3", "Your login code is 481-207", "481207"],
  ["en: is your code", "7731 is your code", "7731"],
  ["en: the code is", "The code is 902817. It expires in 10 minutes.", "902817"],
  ["en: passcode", "Passcode 55102 for Microsoft sign-in", "55102"],
  ["en: from <Tên>", "Your code is 667788 from Acme Bank", "667788", "Acme Bank"],
  ["8 chữ số", "OTP 12345678", "12345678"],
  ["số khác có trong câu (hết hạn 10 phút)", "Mã OTP 664201 hết hạn sau 10 phút", "664201"],
  ["xuống dòng", "Ma OTP la\n918273", "918273"],
  ["từ khóa sau số", "918273 OTP", "918273"],
  ["MB Bank: thẻ đầu tin", "MB: Ma xac thuc 662910. KHONG chia se.", "662910", "MB"],
];

describe("detectOtp: có ngữ cảnh xác thực → trả mã", () => {
  it.each(POS)("%s", (_n, text, code, issuer) => {
    const hit = detectOtp(text);
    expect(hit, text).not.toBeNull();
    expect(hit!.code).toBe(code);
    expect(hit!.issuer).toBe(issuer);
    // vị trí khớp đúng chỗ trong văn bản gốc
    expect(text.slice(hit!.start, hit!.end).replace(/\D/g, "")).toBe(code);
  });
});

const NEG: Array<[string, string]> = [
  ["số điện thoại", "Gọi 0912 345 678 hoặc 0912345678 để được hỗ trợ"],
  ["số điện thoại +84", "Liên hệ +84 912 345 678"],
  ["hotline", "Hotline 19001234 hỗ trợ 24/7"],
  ["mã đơn hàng", "Mã đơn hàng 123456 đã được giao"],
  ["mã vận đơn", "Mã vận đơn: 88221133 đang trên đường"],
  ["order", "Your order 48291 has shipped"],
  ["số tiền VND", "Số dư 1.250.000 VND, giao dịch 500000 VND"],
  ["số tiền USD", "You were charged $4829 USD"],
  ["ngày", "Họp ngày 16/12/2026 lúc 14:30"],
  ["ngày ISO", "2026-12-17 deploy xong"],
  ["giờ", "Hẹn 14:30"],
  ["mã bưu điện", "Mã bưu điện 700000, Zip 94105"],
  ["số hóa đơn", "Hóa đơn số 20261217 đã phát hành"],
  ["số hóa đơn INV", "Invoice 20261217"],
  ["năm", "Năm 2026 là năm tốt"],
  ["số tài khoản", "STK 1234567890 tại Vietcombank"],
  ["số phiên bản", "build 123456 thành công"],
  ["PR", "pull request 1234 merged"],
  ["văn bản không có số", "Mã OTP của bạn sẽ hết hạn sau 5 phút"],
  ["số một mình", "482913"],
  ["số 4 chữ số một mình", "Còn 4829 chỗ"],
  ["'code' trần", "Please review the code 4829 lines"],
  ["code review", "code 123456 trong repo"],
  ["thẻ 16 số", "Thẻ 4111 1111 1111 1111 hết hạn"],
  ["số seri", "Số seri 99887766 của máy"],
  ["thời lượng sau từ khóa", "OTP có hiệu lực 300 giây"],
  ["mã giảm giá", "Mã giảm giá SALE2026 giảm 50%"],
  ["chữ dính số", "OTP ab123456 không hợp lệ"],
  ["xe bus", "Tuyến 1234 đi Quận 1"],
];
describe("detectOtp: không có ngữ cảnh → null (không nhầm)", () => {
  it.each(NEG)("%s", (_n, text) => {
    expect(detectOtp(text), text).toBeNull();
    expect(findOtps(text)).toEqual([]);
    expect(maskOtps(text)).toBe(text);
  });
});

describe("detectOtp: người gửi / tên ứng dụng", () => {
  it("issuer lấy từ tên người gửi truyền vào, không bịa", () => {
    expect(detectOtp("Your code is 123456", "Techcombank")?.issuer).toBe("Techcombank");
    expect(detectOtp("Your code is 123456")?.issuer).toBeUndefined();
  });
  it("số điện thoại/đầu số/tên chung chung KHÔNG được coi là nơi gửi", () => {
    for (const s of ["0912345678", "+84 912 345 678", "8149", "Windows", "Trình duyệt", "unknown", "x", ""]) {
      expect(detectOtp("OTP: 482913", s)?.issuer, s).toBeUndefined();
    }
  });
  it("tên có điều khiển/quá dài bị loại, tên hợp lệ được làm sạch", () => {
    expect(detectOtp("OTP: 482913", "A".repeat(80))?.issuer).toBeUndefined();
    expect(detectOtp("OTP: 482913", "Ngân\nhàng  A")?.issuer).toBe("Ngân hàng A");
  });
  it("suy ra từ chữ: 'từ <Tên>', '<Tên> verification code', thẻ đầu tin", () => {
    expect(detectOtp("Mã OTP 482913 từ VPBank")?.issuer).toBe("VPBank");
    expect(detectOtp("Your Slack verification code is 482913")?.issuer).toBe("Slack");
    expect(detectOtp("[Agribank] Ma OTP: 482913")?.issuer).toBe("Agribank");
  });
  it("không có dấu hiệu nơi gửi → issuer trống ('Mã xác thực')", () => {
    expect(detectOtp("Mã OTP của bạn là 482913. Không chia sẻ cho ai.")?.issuer).toBeUndefined();
  });
});

describe("maskOtps / findOtps", () => {
  it("che mã (kể cả 3-3), giữ nguyên phần còn lại", () => {
    expect(maskOtps("Mã OTP của bạn là 482 913. Cảm ơn.")).toBe("Mã OTP của bạn là ••••. Cảm ơn.");
    expect(maskOtps("OTP 111222 và OTP 333444")).toBe("OTP •••• và OTP ••••");
  });
  it("không che số khác trong cùng tin", () => {
    const t = "Mã đơn hàng 123456. Mã OTP: 654321";
    expect(maskOtps(t)).toBe("Mã đơn hàng 123456. Mã OTP: ••••");
  });
  it("giới hạn số ứng viên, vẫn tuyến tính", () => {
    const t = "OTP 1234 ".repeat(100_000);
    const s = performance.now();
    const hits = findOtps(t);
    expect(performance.now() - s).toBeLessThan(1500);
    expect(hits.length).toBeLessThanOrEqual(OTP_MAX_CANDIDATES);
  });
});

describe("otp-detect: hiệu năng (ReDoS)", () => {
  const MB = 1_000_000;
  const adversarial: Array<[string, string]> = [
    ["số lặp", "1".repeat(MB)],
    ["số cách nhau", "1234 ".repeat(MB / 5)],
    ["3-3 lặp", "123-456 ".repeat(MB / 8)],
    ["từ khóa lặp", "otp ".repeat(MB / 4)],
    ["từ khóa tiếng Việt lặp", "mã xác thực ".repeat(MB / 12)],
    ["từ khóa + số lặp", "mã OTP 1234 ".repeat(MB / 12)],
    ["your code lặp", "your code ".repeat(MB / 10)],
    ["your + chữ dài", "your " + "a ".repeat(MB / 2)],
    ["Unicode", "ệ".repeat(MB)],
    ["dấu hai chấm", ":".repeat(MB)],
    ["từ + chữ hoa lặp (issuer)", "từ Aa Aa Aa Aa ".repeat(MB / 15)],
    ["tin 4-8 chữ số dài kèm OTP", "OTP " + "9".repeat(MB)],
  ];
  it.each(adversarial)("1 MB %s", (_n, input) => {
    const t = performance.now();
    findOtps(input);
    maskOtps(input);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe("detectOtp: 'code' không phải mã xác thực (zip/promo/error…)", () => {
  for (const s of ["The zip code is 100000", "Postal code: 700000", "Your promo code is 123456 at checkout", "error code is 504100", "Area code: 2838", "mã bưu điện là 700000"]) {
    it(`không phải OTP: ${s}`, () => expect(detectOtp(s)).toBeNull());
  }
  it("nhưng 'your code is' thật vẫn là OTP", () => expect(detectOtp("Your code is 482913")?.code).toBe("482913"));
});
