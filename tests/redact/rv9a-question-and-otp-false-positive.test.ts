/**
 * rv9a — hồi quy hai lỗi dương tính giả:
 *  1) redact(): "mật khẩu là gì" / "The password is required" bị đổi thành "… ***" (phá câu hỏi gửi cho mô hình).
 *  2) notif-rules.detectOtp: "Code review requested on 2048 lines", "verify your address: 1234 Main Street"… bị coi là OTP
 *     (hộp thư xóa tiêu đề, island hiện nút "Chép mã").
 */
import { describe, expect, it } from "vitest";
import { redact } from "../../src/core/redact";
import { sanitizeForModel } from "../../src/core/prompt-guard";
import { detectOtp } from "../../src/core/notif-rules";
import { classifySensitivity } from "../../src/core/inbox-normalize";

describe("rv9a: redact không phá câu hỏi về mật khẩu", () => {
  const QUESTIONS = ["mật khẩu là gì", "Mật khẩu là gì?", "The password is required", "password is incorrect", "mật mã là bao nhiêu", "my password is wrong"];
  for (const q of QUESTIONS) {
    it(`giữ nguyên: ${q}`, () => {
      expect(redact(q)).toBe(q);
      expect(sanitizeForModel(q).text).toBe(q);
    });
  }
  const SECRETS: Array<[string, string]> = [
    ["mật khẩu là Abc12345!", "Abc12345"],
    ["The password is hunter2", "hunter2"],
    ["password is P@ssw0rd", "P@ssw0rd"],
    ["mật khẩu mới là MatKhauMoi", "MatKhauMoi"],
    ["mật khẩu của tôi là \"Tr0ub4dor\"", "Tr0ub4dor"],
    ["password: hunter", "hunter"],
    ["mật khẩu = matkhau", "matkhau"],
  ];
  for (const [t, secret] of SECRETS) {
    it(`vẫn che: ${t}`, () => expect(redact(t)).not.toContain(secret));
  }
});

describe("rv9a: detectOtp (notif-rules) không báo nhầm", () => {
  for (const t of [
    "Code review requested on 2048 lines",
    "Please verify your address: 1234 Main Street",
    "New message in #verification-team, last at 1530",
    "Verification of 2048 users finished",
    "Zip code is 100000",
    "Your promo code is 123456",
  ]) {
    it(`không phải OTP: ${t}`, () => {
      expect(detectOtp(t)).toBeUndefined();
      expect(classifySensitivity(t)).not.toBe("otp");
    });
  }
  for (const [t, code] of [
    ["Mã xác thực của bạn là 123456", "123456"],
    ["Your verification code is 482913", "482913"],
    ["Your code is 4829", "4829"],
    ["Code: 556677", "556677"],
    ["Use code 556677 to sign in", "556677"],
    ["482913 is your code", "482913"],
    ["482913 is your Google verification code", "482913"],
    ["Verify your email: 482913", "482913"],
    ["Mã OTP: 771122", "771122"],
  ] as const) {
    it(`vẫn là OTP: ${t}`, () => expect(detectOtp(t)).toBe(code));
  }
});
