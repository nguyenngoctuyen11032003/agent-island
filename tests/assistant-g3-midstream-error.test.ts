import { describe, expect, it } from "vitest";
import { ChatController } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";
import { chatReducer, initialChat, type ChatAct } from "../src/renderer/assistant/chat-state";

describe("G3 C-G2: lỗi giữa chừng không ghi đè chữ đã stream", () => {
  it("renderer: error sau khi đã có chữ → giữ chữ, thông điệp lỗi vào errorText", () => {
    const u = { id: "u1", role: "user" as const, content: "hỏi", ts: 1 };
    const a = { id: "a1", role: "assistant" as const, content: "", ts: 2 };
    const acts: ChatAct[] = [
      { type: "legacy", ev: { type: "start", convId: "c1", userMsg: u, assistantMsg: a } },
      { type: "legacy", ev: { type: "delta", convId: "c1", msgId: "a1", text: "Một nửa câu" } },
      { type: "legacy", ev: { type: "error", convId: "c1", msgId: "a1", message: "mạng đứt" } },
    ];
    const s = acts.reduce(chatReducer, initialChat);
    expect(s.msgs[1]).toMatchObject({ content: "Một nửa câu", error: true, errorText: "mạng đứt" });
  });
  it("renderer: lỗi trước khi có chữ → như cũ (content = thông điệp, không errorText)", () => {
    const u = { id: "u1", role: "user" as const, content: "hỏi", ts: 1 };
    const a = { id: "a1", role: "assistant" as const, content: "", ts: 2 };
    const s = ([
      { type: "legacy", ev: { type: "start", convId: "c1", userMsg: u, assistantMsg: a } },
      { type: "legacy", ev: { type: "error", convId: "c1", msgId: "a1", message: "mạng đứt" } },
    ] as ChatAct[]).reduce(chatReducer, initialChat);
    expect(s.msgs[1]).toMatchObject({ content: "mạng đứt", error: true });
    expect(s.msgs[1]!.errorText).toBeUndefined();
  });
  it("main: lỗi giữa chừng lưu chữ đã nhận + errorText; lỗi trước khi có chữ giữ content = thông điệp", async () => {
    for (const partial of [true, false]) {
      const store = new ChatStore();
      const c = new ChatController({
        store, projects: () => [], emit: () => {}, preview: () => undefined, runAction: async () => ({ ok: true }),
        converse: async (x) => { if (partial) x.onDelta("Đang nói dở"); throw new Error("đứt kết nối"); },
      });
      const r = c.send(null, "hi", "text") as { convId: string };
      await c.stop();
      await new Promise<void>((res) => { const t = setInterval(() => { if (!c.busy) { clearInterval(t); res(); } }, 2); });
      const m = store.get(r.convId)!.messages.at(-1)!;
      if (partial) expect(m).toMatchObject({ content: "Đang nói dở", error: true, errorText: "đứt kết nối" });
      else { expect(m).toMatchObject({ content: "đứt kết nối", error: true }); expect(m.errorText).toBeUndefined(); }
    }
  });
});
