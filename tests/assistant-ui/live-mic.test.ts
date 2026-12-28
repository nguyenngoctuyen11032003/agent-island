import { describe, expect, it } from "vitest";
import { orbAction, routeProblem, routeTranscript, silenceHint } from "../../src/renderer/assistant/live-mic";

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
  it("nói trực tiếp: im lặng KHÔNG tự tắt theo số lượt (hạn im lặng tính theo thời gian, có báo trước: core/activity-holds liveIdle)", () => {
    for (const n of [1, 2, 3, 10, 100]) expect(routeProblem("live", false, n)).toBe("retry");
  });
});

describe("routeProblem: lỗi nhận dạng / mic đứng không được nuốt", () => {
  it("nói trực tiếp: lỗi nhận dạng báo ngay; lần thứ 3 liên tiếp thì kết thúc", () => {
    expect(routeProblem("live", false, 1, "stt")).toBe("warn");
    expect(routeProblem("live", false, 2, "stt")).toBe("warn");
    expect(routeProblem("live", false, 3, "stt")).toBe("end");
  });
  it("mic đứng: mở lại một lần, lần thứ 2 liên tiếp thì kết thúc", () => {
    expect(routeProblem("live", false, 1, "stalled")).toBe("warn");
    expect(routeProblem("live", false, 2, "stalled")).toBe("end");
  });
  it("ngoài Live → thông báo; phiên đã hủy → im lặng", () => {
    expect(routeProblem("oneshot", false, 9, "stt")).toBe("toast");
    expect(routeProblem(null, false, 9, "stt")).toBe("drop");
  });
  it("2 lượt liền không nghe ra gì thì nhắc kiểm tra micro", () => {
    expect(silenceHint(1)).toBe(false);
    expect(silenceHint(2)).toBe(true);
  });
});

describe("orbAction: chạm quả cầu", () => {
  it("đang nghe mà chưa nghe thấy gì → giữ nguyên, không dừng lượt nghe", () => {
    expect(orbAction("listening", false, false)).toBe("keep");
  });
  it("đang nghe và đã có tiếng nói → dừng để gửi ngay", () => {
    expect(orbAction("listening", true, false)).toBe("stop-listening");
  });
  it("đang đọc trả lời → im (và dừng trả lời nếu còn đang chạy)", () => {
    expect(orbAction("speaking", false, false)).toBe("hush");
    expect(orbAction("speaking", false, true)).toBe("stop-reply");
  });
  it("đang nghĩ → dừng; chờ → nghe; đang chép lời → không làm gì", () => {
    expect(orbAction("thinking", false, true)).toBe("stop-reply");
    expect(orbAction("waiting", false, false)).toBe("listen");
    expect(orbAction("transcribing", true, false)).toBe("none");
  });
});
