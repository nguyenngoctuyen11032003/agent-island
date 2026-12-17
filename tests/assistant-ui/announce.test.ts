import { describe, expect, it } from "vitest";
import { StreamAnnouncer, type AnnounceMsg } from "../../src/renderer/assistant/announce";

const msg = (content: string, extra: Partial<AnnounceMsg> = {}): AnnounceMsg => ({ id: "a1", content, streaming: true, ...extra });

describe("thông báo câu trả lời đang stream cho trình đọc màn hình", () => {
  it("không đọc từng ký tự: chỉ đọc khi có câu hoàn chỉnh", () => {
    const a = new StreamAnnouncer();
    expect(a.update(msg("Xin")).polite).toEqual([]);
    expect(a.update(msg("Xin chào, tôi là trợ lý")).polite).toEqual([]);
    const r = a.update(msg("Xin chào, tôi là trợ lý của bạn trong Agent Island. Hôm nay")).polite;
    expect(r).toEqual(["Xin chào, tôi là trợ lý của bạn trong Agent Island."]);
  });
  it("không đọc trùng câu đã đọc, và đọc phần còn lại khi xong", () => {
    const a = new StreamAnnouncer();
    const first = "Đây là câu thứ nhất khá dài để vượt ngưỡng. ";
    a.update(msg(first + "Câu thứ hai dở"));
    const r = a.update(msg(first + "Câu thứ hai dở dang kết thúc", { streaming: false }));
    expect(r.polite.join(" ")).toContain("Câu thứ hai dở dang kết thúc");
    expect(r.polite.join(" ")).not.toContain("câu thứ nhất");
  });
  it("tin đã có sẵn khi mở lại hội thoại: không đọc lại (kể cả tin lỗi cũ)", () => {
    const a = new StreamAnnouncer();
    expect(a.update(msg("Nội dung cũ rất dài. Rất dài thật sự.", { streaming: false }))).toEqual({ polite: [], error: null });
    expect(a.update(msg("boom", { id: "b", streaming: false, error: true }))).toEqual({ polite: [], error: null });
  });
  it("lỗi giữa lúc stream: báo khẩn đúng một lần", () => {
    const a = new StreamAnnouncer();
    a.update(msg(""));
    const r = a.update(msg("rate limit", { streaming: false, error: true }));
    expect(r.error?.content).toBe("rate limit");
    expect(a.update(msg("rate limit", { streaming: false, error: true })).error).toBeNull();
  });
  it("không đọc khối mã / hành động ẩn như chữ thường", () => {
    const a = new StreamAnnouncer();
    const r = a.update(msg("Đây là ví dụ cho bạn xem thử nhé.\n```js\nconsole.log(1);\n```\nXong rồi đấy.", { streaming: false }));
    expect(r.polite.join(" ")).not.toContain("console.log");
  });
});
