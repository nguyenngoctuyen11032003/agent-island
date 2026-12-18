import { describe, expect, it } from "vitest";
import { ECHO_TAIL_MS, liveListenDelay, SETTLE_MS } from "../../src/core/live-timing";
import { FIRST_CHUNK_MIN, SentenceChunker } from "../../src/core/speech";

const feed = (c: SentenceChunker, parts: string[]) => { const o: string[] = []; for (const p of parts) o.push(...c.push(p)); o.push(...c.flush()); return o; };

describe("SentenceChunker: câu đầu đọc sớm", () => {
  it("mặc định (không truyền firstMin) giữ nguyên hành vi cũ", () => {
    const c = new SentenceChunker();
    expect(c.push("Được rồi, mình sẽ làm ngay cho bạn nhé. ")).toEqual(["Được rồi, mình sẽ làm ngay cho bạn nhé."]);
    expect(new SentenceChunker().push("Được rồi, mình ")).toEqual([]);
  });

  it("với firstMin: cụm mở đầu cắt ở dấu phẩy đầu tiên đủ ngưỡng, phần sau gộp như thường", () => {
    const c = new SentenceChunker(24, 120, FIRST_CHUNK_MIN);
    expect(c.push("Được rồi,")).toEqual([]); // chưa biết sau dấu phẩy là khoảng trắng hay số
    expect(c.push(" mình sẽ đặt nhắc lúc ba giờ chiều")).toEqual(["Được rồi,"]);
    expect(c.push(" nhé. Bạn cần gì nữa không?")).toEqual(["mình sẽ đặt nhắc lúc ba giờ chiều nhé."]);
    expect(c.flush()).toEqual(["Bạn cần gì nữa không?"]);
  });

  it("cụm quá ngắn (dưới ngưỡng) không bị tách; chỉ tách MỘT lần cho câu đầu", () => {
    const c = new SentenceChunker(24, 120, FIRST_CHUNK_MIN);
    expect(c.push("Vâng, mình hiểu rồi, bạn cứ nói tiếp đi")).toEqual(["Vâng, mình hiểu rồi,"]);
    expect(c.push(", còn gì nữa, bạn cứ nói")).toEqual([]);
  });

  it("không cắt số thập phân kiểu 3,5 và không cắt trong khối mã đang mở", () => {
    const c = new SentenceChunker(24, 120, FIRST_CHUNK_MIN);
    expect(c.push("Giá khoảng 3,5 triệu đồng một tháng")).toEqual([]);
    const d = new SentenceChunker(24, 120, FIRST_CHUNK_MIN);
    // Chỉ phần TRƯỚC khối mã được đọc; trong khối mã (dấu phẩy, xuống dòng) không bị cắt ra đọc như chữ thường.
    expect(d.push("Đoạn mã đây: ```js\nconst a = 1, b = 2;\n")).toEqual(["Đoạn mã đây:"]);
    expect(d.push("const c = 3, d = 4;\n")).toEqual([]);
  });

  it("câu đầu có dấu kết câu sớm vẫn đọc ngay khi đủ ngưỡng đầu", () => {
    const c = new SentenceChunker(24, 120, FIRST_CHUNK_MIN);
    expect(c.push("Có chứ nhé. ")).toEqual(["Có chứ nhé."]);
  });

  it("bất biến: nối các phần = văn bản thuần đầy đủ, dù stream chia nhỏ kiểu nào", () => {
    const text = "Được rồi, mình tóm tắt nhé. Thứ nhất, hôm nay có hai cuộc họp; thứ hai, bạn cần nộp báo cáo trước năm giờ chiều. Còn lại thì rảnh.";
    const whole = feed(new SentenceChunker(24, 120, FIRST_CHUNK_MIN), [text]).join(" ");
    const chars = feed(new SentenceChunker(24, 120, FIRST_CHUNK_MIN), text.split("")).join(" ");
    const norm = (s: string) => s.replace(/\s+/g, " ").trim();
    expect(norm(chars)).toBe(norm(text));
    expect(norm(whole)).toBe(norm(text));
    // Từng phần chưa bao giờ ngắn hơn ngưỡng đầu (trừ phần cuối khi flush).
    const parts = feed(new SentenceChunker(24, 120, FIRST_CHUNK_MIN), text.split(""));
    for (const p of parts.slice(0, -1)) expect(p.length).toBeGreaterThanOrEqual(FIRST_CHUNK_MIN);
  });
});

describe("liveListenDelay", () => {
  it("chờ đuôi tiếng vọng chỉ khi vừa nghe loa xong; còn lại gần như ngay (không còn 250 ms cố định)", () => {
    expect(liveListenDelay(10)).toBe(ECHO_TAIL_MS);
    expect(liveListenDelay(399)).toBe(ECHO_TAIL_MS);
    expect(liveListenDelay(400)).toBe(SETTLE_MS);
    expect(liveListenDelay(60_000)).toBe(SETTLE_MS);
    expect(ECHO_TAIL_MS).toBeLessThan(250);
    expect(ECHO_TAIL_MS).toBeGreaterThanOrEqual(100);
  });
});
