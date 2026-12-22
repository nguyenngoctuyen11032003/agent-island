import { describe, expect, it } from "vitest";
import { classifySensitivity, normalize } from "../../src/core/inbox-normalize";
import type { RawInboxItem } from "../../src/core/inbox-types";

// E-I2: classifySensitivity quá rộng làm trống nội dung thông báo CI/agent (statement, sd, balance, stk, test results, diagnosis, pin code…).
describe("E-I2: bớt từ chung chung, vẫn bảo thủ với ngân hàng/y tế thật", () => {
  const BENIGN = [
    "SQL statement timeout after 30s", "CI: test results: 3 failed, 120 passed", "diagnosis: lint error in foo.ts line 4", "Run diagnosis on build agent #3",
    "Set the pin code of the stepper to 4", "Load balance across 3 nodes", "Insert SD card into reader", "SD 2 tabs open", "stk-js v2.1 released",
    "Unit test results uploaded", "Statement coverage 82%", "Account balance feature merged (PR 482)", "Chẩn đoán lỗi build số 12", "Chạy chẩn đoán cho hệ thống",
    "Kiểm tra balance của load balancer", "sd-webui đã cập nhật",
  ];
  it.each(BENIGN)("không nhạy cảm: %s", (t) => { expect(classifySensitivity(t)).toBe("none"); });

  const SENSITIVE: Array<[string, string]> = [
    ["Your bank statement for November is ready", "bank"],
    ["Sao kê tài khoản tháng 11 đã sẵn sàng", "bank"],
    ["Số dư tài khoản của bạn: 1.200.000đ", "bank"],
    ["SD: 12,300,000VND", "bank"],
    ["STK 0123456789 vừa nhận 500,000 VND", "bank"],
    ["Your available balance is $1,204.33", "bank"],
    ["Current balance: $88.10", "bank"],
    ["Mã PIN của bạn đã được đặt lại", "credential"],
    ["Your covid test results are ready", "health"],
    ["Medical test results available in the patient portal", "health"],
    ["Kết quả xét nghiệm máu đã có", "health"],
    ["Your diagnosis and prescription are available", "health"],
    ["Chẩn đoán bệnh của bạn đã cập nhật", "health"],
  ];
  it.each(SENSITIVE)("vẫn nhạy cảm: %s", (t, want) => { expect(classifySensitivity(t)).toBe(want); });

  it("PIN của người dùng vẫn nhạy cảm", () => {
    expect(classifySensitivity("Your PIN code is 4821")).not.toBe("none");
    expect(classifySensitivity("Your PIN has been reset")).toBe("credential");
  });
  it("nguồn agent/lịch: chỉ dùng dấu hiệu có cấu trúc (số tài khoản, thẻ Luhn, mã, khóa), không dùng từ khóa chung", () => {
    expect(classifySensitivity("Claude đang chờ bạn: statement diagnosis balance", { patternsOnly: true })).toBe("none");
    expect(classifySensitivity("password reset test results", { patternsOnly: true })).toBe("none");
    expect(classifySensitivity("Card 4111 1111 1111 1111 was charged", { patternsOnly: true })).toBe("bank");
    expect(classifySensitivity("sk-proj-AAAAAAAAAAAAAAAAAAAAAAAA", { patternsOnly: true })).toBe("credential");
  });
  it("normalize: tin agent có chữ 'statement' vẫn giữ tiêu đề; tin toast ngân hàng vẫn bị ẩn", () => {
    const base: RawInboxItem = { sourceId: "agent", channel: "hook", routeHint: "claude", kind: "agent", logicalSource: "agent", receivedAt: 1_700_000_000_000, title: "Claude đang hỏi bạn: SQL statement nào?", body: "proj", deepLink: { kind: "none" } } as RawInboxItem;
    const a = normalize(base, { now: 1_700_000_000_000 });
    expect(a.ok && a.item.title).toContain("statement");
    const b = normalize({ ...base, sourceId: "windows-toast", channel: "windows-toast", logicalSource: undefined, routeHint: "Zalo.App", kind: "message", title: "Sao kê tài khoản tháng 11 đã có" } as RawInboxItem, { now: 1_700_000_000_000 });
    expect(b.ok && b.item.title).toBe("");
  });
});
