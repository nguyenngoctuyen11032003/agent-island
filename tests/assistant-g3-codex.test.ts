import { describe, expect, it } from "vitest";
import { chatWorkPrompt } from "../src/core/agent-mode-args";
import { chatSystemPrompt } from "../src/main/modules/assistant";

/** G3 C-C1/C2: lời nhắc trung thực về Codex (app-server: nhớ trong phiên còn mở, vượt sandbox thì xin quyền qua app). */
describe("lời nhắc của trợ lý chat khi việc làm bằng Codex", () => {
  const codex = chatSystemPrompt({ mode: "text", projects: ["demo"], work: true, provider: "codex" });
  const claude = chatSystemPrompt({ mode: "text", projects: ["demo"], work: true, provider: "claude" });
  it("Codex: chỉ nhớ trong vài phút, vượt sandbox thì xin quyền chứ không từ chối trước", () => {
    expect(codex).toMatch(/Codex/);
    expect(codex).toMatch(/vài phút/);
    expect(codex).toMatch(/KHÔNG nhớ/);
    expect(codex).toMatch(/xin quyền/);
    expect(codex).toMatch(/ngoài thư mục làm việc/);
    expect(codex).toMatch(/mạng/);
    expect(codex).not.toMatch(/agent còn nhớ việc vừa làm/);
  });
  it("Claude: nói đúng phạm vi nhớ (nối tiếp trong vài phút, rồi đóng)", () => {
    expect(claude).toMatch(/vài phút/);
    expect(claude).not.toMatch(/KHÔNG nhớ/);
  });
  it("không khẳng định 'agent còn nhớ' vô điều kiện ở bất kỳ nhà cung cấp nào", () => {
    for (const p of [codex, claude, chatSystemPrompt({ mode: "voice", projects: [], work: true })]) expect(p).not.toMatch(/agent còn nhớ việc vừa làm\./);
  });
});

describe("lời nhắc phía agent làm việc (chatWorkPrompt)", () => {
  it("Codex: báo giới hạn sandbox để không loay hoay; Claude: không có đoạn đó", () => {
    expect(chatWorkPrompt("vi", false, "codex")).toMatch(/sandbox/);
    expect(chatWorkPrompt("vi", false, "codex")).toMatch(/ngoài thư mục làm việc/);
    expect(chatWorkPrompt("en", false, "codex")).toMatch(/outside the working directory/);
    expect(chatWorkPrompt("vi", false, "claude")).not.toMatch(/sandbox/);
    expect(chatWorkPrompt("vi", false)).not.toMatch(/sandbox/);
  });
});
