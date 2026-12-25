import { describe, expect, it } from "vitest";
import { ANSWER_RULES, chatSystemPrompt, systemPrompt } from "../src/main/modules/assistant";
import { AGENT_HINT } from "../src/core/agent-context";
import { buildParts } from "../src/main/chat-context";
import { composeOutgoing } from "../src/core/prompt-guard";

/** Trả lời đúng điều được hỏi: luật phạm vi trong lời nhắc và bảng trạng thái không bám theo mọi lượt. */
describe("phong cách câu trả lời", () => {
  const voice = chatSystemPrompt({ mode: "voice", projects: [] });
  const text = chatSystemPrompt({ mode: "text", projects: [] });
  it("cả hai chế độ có luật phạm vi, không còn câu mời nghe tiếp", () => {
    for (const p of [voice, text]) {
      expect(p).toContain(ANSWER_RULES);
      expect(p).not.toContain("nghe tiếp không");
      expect(p).not.toContain("muốn nghe hết");
      expect(p).toContain("KHÔNG phải yêu cầu báo cáo");
    }
  });
  it("cách trình bày theo đoạn chỉ dành cho chế độ gõ", () => {
    expect(text).toContain("dòng trống");
    expect(voice).not.toContain("TRÌNH BÀY");
  });
  it("lời nhắc cũ (hỏi theo lịch, API nhanh) cũng không mời hỏi thêm", () => {
    expect(systemPrompt()).toContain("không câu mời ở cuối");
  });
});

describe("bảng trạng thái không bám theo lượt sau", () => {
  const env = { agentsEnabled: true, agents: () => "<untrusted_data kind=\"agent_status\">x</untrusted_data>", agentsHint: AGENT_HINT, calendarEnabled: false, calendar: () => "", calendarHint: /x^/, inboxOptIn: false };
  const past = [{ role: "user" as const, content: "xin chào" }, { role: "assistant" as const, content: "Có 2 phiên đang chạy." }];
  const included = (question: string) => composeOutgoing(buildParts(env, { question, past })).items.find((i) => i.id === "agents")?.included;
  it("câu không liên quan thì không kèm, dù trợ lý vừa nhắc tới phiên", () => {
    expect(included("thủ đô nước Pháp là gì")).toBe(false);
  });
  it("câu nối tiếp thì vẫn kèm", () => {
    expect(included("mở nó đi")).toBe(true);
  });
});
