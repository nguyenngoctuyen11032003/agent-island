import { describe, expect, it } from "vitest";
import { EchoMemory } from "../../src/core/stt-echo";

const mem = (...said: string[]) => { const m = new EchoMemory(); said.forEach((s) => m.said(s, 1000)); return m; };

describe("EchoMemory: chữ nghe được chính là tiếng trợ lý vừa đọc", () => {
  it("nghe lại nguyên câu, hoặc gần nguyên câu, vừa đọc → là tiếng vọng", () => {
    const m = mem("Mình vừa vẽ xong bức tranh, bạn có muốn sửa gì thêm không?");
    expect(m.isEcho("Mình vừa vẽ xong bức tranh, bạn có muốn sửa gì thêm không?", 5000)).toBe(true);
    expect(m.isEcho("vẽ xong bức tranh bạn có muốn sửa gì", 5000)).toBe(true);
    expect(m.isEcho("Mình vừa vẽ song bức tranh, bạn có muốn sửa gì thêm không", 5000)).toBe(true);
  });
  it("vọng nối qua hai đoạn đọc liên tiếp", () => {
    expect(mem("Được rồi,", "mình đã mở ứng dụng cho bạn rồi nhé.").isEcho("Được rồi, mình đã mở ứng dụng cho bạn rồi nhé.", 5000)).toBe(true);
  });
  it("người dùng trả lời bằng vài chữ có trong câu trợ lý → KHÔNG phải vọng", () => {
    const m = mem("Bạn muốn mở Chrome hay mở Notepad?");
    expect(m.isEcho("mở Chrome", 5000)).toBe(false);
    expect(m.isEcho("mở Notepad", 5000)).toBe(false);
    expect(m.isEcho("mở Chrome rồi tìm quán cà phê gần đây", 5000)).toBe(false);
  });
  it("đuôi vọng dính trước câu của người dùng: bỏ đuôi, giữ câu thật", () => {
    const m = mem("Mình vừa vẽ xong bức tranh, bạn có muốn sửa gì thêm không?");
    expect(m.strip("bạn có muốn sửa gì thêm không? Vẽ thêm con gà.", 5000)).toBe("Vẽ thêm con gà.");
    expect(m.strip("Vẽ thêm con gà.", 5000)).toBe("Vẽ thêm con gà.");
    expect(m.strip("Mình vừa vẽ xong bức tranh.", 5000)).toBe("");
  });
  it("câu đọc đã lâu thì không xét nữa", () => {
    expect(mem("Hôm nay bạn có hai cuộc họp vào buổi chiều.").isEcho("Hôm nay bạn có hai cuộc họp vào buổi chiều.", 1000 + 61_000)).toBe(false);
  });
  it("số đọc thành chữ, nghe lại thành chữ số vẫn nhận ra", () => {
    expect(mem("Hôm nay bạn có hai cuộc họp vào buổi chiều.").isEcho("Hôm nay bạn có 2 cuộc họp vào buổi chiều.", 5000)).toBe(true);
  });
});
