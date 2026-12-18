import { describe, expect, it } from "vitest";
import { LIVE_ERROR_STRIKES, liveErrorPolicy } from "../../src/core/voice-live-policy";

describe("liveErrorPolicy: lỗi thật nào mới kết thúc Live", () => {
  it("lỗi cần người dùng xử lý → kết thúc ngay (thẻ lỗi có nút xử lý)", () => {
    for (const c of ["not_installed", "not_logged_in", "rate_limited"]) expect(liveErrorPolicy(c, 1)).toBe("end");
  });
  it("lỗi thoáng qua (mạng, hết giờ, lỗi chung, không rõ) → GIỮ Live cho tới khi lặp lại", () => {
    for (const c of ["offline", "timeout", "failed", undefined, "gì-đó-lạ"]) {
      for (let n = 1; n < LIVE_ERROR_STRIKES; n++) expect(liveErrorPolicy(c, n)).toBe("keep");
      expect(liveErrorPolicy(c, LIVE_ERROR_STRIKES)).toBe("end");
    }
  });
});
