import { describe, expect, it } from "vitest";
import { detectOtp as notifDetect } from "../../src/core/notif-rules";
import { detectOtp as strictDetect } from "../../src/core/otp-detect";

// E-I3: "Chép mã" của Thông báo và hộp thư phải dùng MỘT bộ dò (otp-detect, chặt). Bộ lỏng cũ bắt nhầm số gần chữ "xác thực".
describe("E-I3: một bộ dò OTP", () => {
  const FALSE_POSITIVES = [
    "xác thực xong trước 1530 nhé", "Mình xác thực tài khoản rồi, gửi hồ sơ 2048 trang", "please xac thuc truoc 1700 hom nay", "verify your account before 1530 today",
    "Code review 2048 lines changed",
  ];
  it.each(FALSE_POSITIVES)("không phải mã: %s", (t) => {
    expect(notifDetect(t)).toBeUndefined();
    expect(strictDetect(t)).toBeNull();
  });
  const REAL: Array<[string, string]> = [
    ["Mã xác thực của bạn là 123456", "123456"], ["Your verification code is 482913", "482913"], ["482913 is your Google verification code", "482913"],
    ["Mã OTP: 771122. Không chia sẻ cho ai", "771122"], ["Use code 556677 to sign in", "556677"],
  ];
  it.each(REAL)("là mã: %s", (t, code) => {
    expect(notifDetect(t)).toBe(code);
    expect(strictDetect(t)?.code).toBe(code);
  });
  it("hai bộ luôn cho cùng kết quả trên một lô câu lẫn lộn", () => {
    for (const t of [...FALSE_POSITIVES, ...REAL.map((r) => r[0]), "Số dư 1.250.000đ", "Gọi 0912 345 678", "Đơn hàng 123456 đã giao", "Your code is 4829"]) {
      expect(notifDetect(t)).toBe(strictDetect(t)?.code);
    }
  });
});
