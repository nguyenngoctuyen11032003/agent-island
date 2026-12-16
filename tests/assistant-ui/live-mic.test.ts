import { describe, expect, it } from "vitest";
import { routeProblem, routeTranscript } from "../../src/renderer/assistant/live-mic";

describe("routeTranscript: chữ nhận dạng về tới thì làm gì", () => {
  it("phiên thu đã bị hủy (bấm Kết thúc lúc đang chép lời) → bỏ, không gửi", () => {
    expect(routeTranscript(null, null)).toBe("drop");
    expect(routeTranscript(null, "confirm")).toBe("drop");
  });
  it("đọc chính tả → điền vào ô nhập, kể cả khi câu giống 'đồng ý'", () => {
    expect(routeTranscript("dictate", null)).toBe("dictate");
    expect(routeTranscript("dictate", "confirm")).toBe("dictate");
  });
  it("nói trực tiếp / một lần: câu xác nhận ngắn cho thẻ đang chờ → quyết định; còn lại → gửi", () => {
    expect(routeTranscript("live", "confirm")).toBe("decide");
    expect(routeTranscript("oneshot", "dismiss")).toBe("decide");
    expect(routeTranscript("live", null)).toBe("send");
    expect(routeTranscript("oneshot", null)).toBe("send");
  });
});

describe("routeProblem: mic báo lỗi / không nghe thấy gì", () => {
  it("phiên đã bị hủy → im lặng", () => {
    expect(routeProblem(null, false, 0)).toBe("drop");
    expect(routeProblem(null, true, 5)).toBe("drop");
  });
  it("ngoài chế độ nói trực tiếp → báo lỗi", () => {
    expect(routeProblem("dictate", false, 0)).toBe("toast");
    expect(routeProblem("oneshot", true, 0)).toBe("toast");
  });
  it("nói trực tiếp: mic bị chặn → tắt ngay", () => {
    expect(routeProblem("live", true, 0)).toBe("end");
  });
  it("nói trực tiếp: im lặng 3 lần liên tiếp → tắt; ít hơn → nghe tiếp", () => {
    expect(routeProblem("live", false, 1)).toBe("retry");
    expect(routeProblem("live", false, 2)).toBe("retry");
    expect(routeProblem("live", false, 3)).toBe("idle-end");
  });
});
