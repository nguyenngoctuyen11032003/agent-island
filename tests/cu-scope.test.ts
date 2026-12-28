import { describe, expect, it } from "vitest";
import type { IslandAction } from "../src/core/actions";
import { computerSystemPrompt } from "../src/core/agent-mode-args";
import { RULES } from "../src/mcp/cu-server/index";
import { ChatController } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";
import { chatSystemPrompt } from "../src/main/modules/assistant";

/** Trợ lý thao tác trên màn hình, chỉ làm đúng điều được bảo; Điều khiển máy đang tắt thì hỏi bật chứ không làm thay bằng script. */
describe("chỉ làm đúng điều được bảo", () => {
  it("người thực hiện: không tự lưu/đóng/xóa; không còn công thức Notepad luôn ctrl+s", () => {
    for (const lang of ["vi", "en"] as const) {
      const p = computerSystemPrompt(lang);
      expect(p).toMatch(lang === "vi" ? /ĐÚNG PHẠM VI/ : /SCOPE:/);
      expect(p).not.toMatch(/`type` (nội dung|the text) → `ctrl\+s`/);
    }
    expect(RULES).toMatch(/SCOPE:/);
  });
  it("trợ lý chat: việc cần thấy trên màn hình giao computer, không thêm bước lưu", () => {
    const p = chatSystemPrompt({ mode: "voice", projects: [], computer: true, work: true });
    expect(p).toMatch(/KHÔNG dùng `work`/);
    expect(p).toMatch(/ĐÚNG PHẠM VI/);
    expect(p).not.toMatch(/Điều khiển máy đang TẮT/);
    expect(chatSystemPrompt({ mode: "voice", projects: [], computer: true, computerOff: true })).toMatch(/Điều khiển máy đang TẮT/);
  });
});

describe("thao tác như người thật", () => {
  it("đi bằng chuột tới từng mục; mở ứng dụng bằng cách bấm, open_app chỉ là đường lùi", () => {
    expect(computerSystemPrompt("vi")).toMatch(/NHƯ NGƯỜI THẬT/);
    expect(computerSystemPrompt("en")).toMatch(/LIKE A PERSON/);
  });
});

describe("Điều khiển máy đang tắt", () => {
  it("thẻ computer không tự chạy; bấm thẻ = bật công tắc rồi mới chạy", async () => {
    const calls: string[] = [];
    let enabled = false;
    const store = new ChatStore();
    const c = new ChatController({
      store, projects: () => [], emit: () => undefined, preview: () => undefined, emitStream: () => undefined, streamThrottleMs: 1, autoAct: () => true,
      computerEnabled: () => enabled,
      enableComputer: () => { calls.push("enable"); enabled = true; },
      runAction: async (a: IslandAction) => { calls.push(`run:${a.type}`); return { ok: true }; },
      converse: async () => ({ text: "Mình vẽ ngay.", actions: [{ type: "computer", task: "mở Paint vẽ ngôi nhà" }], tokens: 1, provider: "claude", model: "m" }),
    });
    const r = c.send(null, "mở Paint vẽ ngôi nhà", "text") as { convId: string; assistantMsg: { id: string } };
    await new Promise((res) => setTimeout(res, 40));
    expect(calls).toEqual([]);
    expect(store.get(r.convId)!.messages[1]!.actions![0]).toMatchObject({ state: "pending", needsEnable: true });
    await c.decide(r.convId, r.assistantMsg.id, 0, "confirm");
    expect(calls).toEqual(["enable", "run:computer"]);
  });
});
