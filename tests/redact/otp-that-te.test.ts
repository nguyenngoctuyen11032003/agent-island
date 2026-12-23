// Tin nhắn thật hay gặp: nhận nhầm số khác thành mã thì thông báo bị giấu nội dung và xóa sớm (mất tin), bỏ sót thì mã lộ ra.
import { describe, expect, it } from "vitest";
import { findOtps } from "../../src/core/otp-detect";

const codes = (t: string) => findOtps(t).map((h) => h.code);

describe("không phải mã xác thực", () => {
  it.each([
    "Mã giao dịch: 12345678. Bạn đã chuyển 500.000đ tới NGUYEN VAN A",
    "Giao dịch thành công. Mã giao dịch 48291034, số dư 1.250.000đ",
    "Ma giao dich 482913 da duoc ghi nhan luc 10:20",
    "Tổng đài 19001234 hỗ trợ mã OTP",
    "Mã OTP sẽ hết hạn sau 2026", "2FA enabled on 2026", "authorization code flow RFC 6749", "PR 4821 cần security code review 5000 lines",
    "Your order code: 48291034", "QR code: 48291034", "Your booking code is 482910", "Employee code: 48291", "Student code = 482910", "Your tracking code is 482910",
    "Mã đơn hàng: 48291034 đang giao tới bạn", "Mã đặt chỗ: 482910", "Mã nhân viên: 48291",
  ])("%s", (t) => { expect(codes(t)).toEqual([]); });
  it("số khác đứng cạnh mã thật: chỉ lấy đúng mã", () => {
    expect(codes("Họp lúc 1430, passcode: 482913, meeting ID 829 1034 5678")).toEqual(["482913"]);
    expect(codes("Join Zoom Meeting ID 82910345 passcode 482913")).toEqual(["482913"]);
  });
});

describe("vẫn nhận mã xác thực", () => {
  it.each([
    ["Mã giao dịch của Quý khách là 482913, hiệu lực 3 phút. Không cung cấp cho bất kỳ ai", "482913"],
    ["Ma giao dich OTP: 482913", "482913"], ["Ma xac thuc giao dich: 55621", "55621"],
    ["482913 OTP", "482913"], ["482913 - mã OTP của bạn", "482913"], ["482913 is your Google verification code.", "482913"], ["482913 (mã xác thực)", "482913"],
    ["Mã PIN tạm thời: 4829", "4829"], ["Microsoft: Use code 4829134 for authentication", "4829134"],
    ["Your OTP is 2026", "2026"], ["Mã OTP: 2026", "2026"], ["Ma OTP cua Quy khach la 2026", "2026"],
    ["VCB: OTP 583920 cho GD 2.500.000 VND den TK 0123456789. Hieu luc 3 phut", "583920"], ["Telegram code: 48291", "48291"], ["Shopee: Nhap ma xac minh 482913 trong 10 phut", "482913"],
  ])("%s", (t, want) => { expect(codes(t)).toEqual([want]); });
});
