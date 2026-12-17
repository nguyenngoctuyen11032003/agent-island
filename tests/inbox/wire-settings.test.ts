import { describe, expect, it } from "vitest";
import inbox from "../../src/main/settings-fragments/inbox";
import { FRAGMENTS, loadFeatures, mergeFeatures } from "../../src/main/settings-fragments";
import { DEFAULT_INBOX_SETTINGS } from "../../src/core/inbox-ipc";

describe("cài đặt hộp thư", () => {
  it("đã đăng ký, mặc định lưu bền TẮT", () => {
    expect(FRAGMENTS.some((f) => f.ns === "inbox")).toBe(true);
    expect((loadFeatures({}).inbox as typeof DEFAULT_INBOX_SETTINGS).persist).toBe(false);
  });
  it("dữ liệu hỏng quay về mặc định, số bị kẹp, danh sách được làm sạch", () => {
    const v = inbox.validate({ persist: "yes", retentionDaysMessages: 9999, maxItems: 1, vipNames: ["  An  ", "An", "", "B\u0007"], remindMinutes: [0, "x", 40, 50, 60] }, inbox.defaults);
    expect(v.persist).toBe(false);
    expect(v.retentionDaysMessages).toBe(365);
    expect(v.maxItems).toBe(500);
    expect(v.vipNames).toEqual(["An", "B"]);
    expect(v.remindMinutes).toEqual([1, 15, 40]);
  });
  it("bản vá chỉ đổi trường được gửi", () => {
    const next = mergeFeatures(loadFeatures({}), { inbox: { persist: true } });
    expect((next.inbox as typeof DEFAULT_INBOX_SETTINGS)).toMatchObject({ persist: true, retentionDaysMessages: 7 });
  });
});
