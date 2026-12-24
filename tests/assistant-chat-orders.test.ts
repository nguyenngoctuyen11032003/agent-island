import { describe, expect, it } from "vitest";
import { chatSystemPrompt, VOICE_STYLE } from "../src/main/modules/assistant";

/** Lời nhắc chat: đã ra lệnh thì giao việc luôn; chế độ nói biết đầu vào là chữ nhận dạng giọng nói. */
describe("lời nhắc chat", () => {
  const voice = chatSystemPrompt({ mode: "voice", projects: [], work: true, computer: true });
  const text = chatSystemPrompt({ mode: "text", projects: [], work: true, computer: true });
  it("không xin phép lại: app tự hiện thẻ cho việc nguy hiểm; chỉ hỏi khi thiếu thông tin thiết yếu", () => {
    for (const p of [voice, text]) { expect(p).toMatch(/không hỏi lại/); expect(p).toMatch(/tự hiện thẻ xác nhận/); expect(p).toMatch(/thiếu thông tin thiết yếu/); expect(p).toMatch(/đừng bảo người dùng bấm bắt đầu phiên/); }
  });
  it("chế độ nói: chữ là máy nhận dạng, hay nghe nhầm thuật ngữ/tên ứng dụng; đoán theo ngữ cảnh, hỏi đúng một câu khi nguy hiểm", () => {
    expect(voice).toContain(VOICE_STYLE);
    expect(voice).toMatch(/nhận dạng giọng nói/); expect(voice).toContain("mật vào main"); expect(voice).toContain("worktree"); expect(voice).toContain("commit");
    expect(voice).toMatch(/hành động khác nhau hoặc nguy hiểm/);
    expect(text).not.toContain("mật vào main");
  });
});
