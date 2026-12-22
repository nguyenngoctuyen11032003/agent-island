import { describe, expect, it } from "vitest";
import { findOtps, maskOtps } from "../../src/core/otp-detect";

describe("rv4: gạch ngang có khoảng trắng làm dấu phân cách trước mã, không phải dấu trừ", () => {
  it.each([
    ["Authentication code - 928374", "928374"],
    ["Your OTP - 123456", "123456"],
    ["Mã OTP - 556677. Không chia sẻ", "556677"],
    ["Verification code – 4821", "4821"],
  ])("%s", (text, code) => {
    expect(findOtps(text).map((h) => h.code)).toEqual([code]);
    expect(maskOtps(text)).not.toContain(code);
  });
  it("dấu trừ dính liền số vẫn không phải mã", () => {
    expect(findOtps("OTP balance -123456 USD").map((h) => h.code)).toEqual([]);
  });
});
