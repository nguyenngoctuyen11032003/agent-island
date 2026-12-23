import { describe, expect, it } from "vitest";
import type { IslandAction } from "../src/core/actions";
import type { ChatStreamPayload } from "../src/core/provider-types";
import { ChatController } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";

/** Trợ lý chat: việc được giao (work/computer) tự chạy khi bật autoAct; báo cáo của agent quay về thành tin trả lời. */
function make(o: { actions?: IslandAction[]; autoAct?: boolean; run?: (a: IslandAction, from?: { convId?: string }) => Promise<{ ok: boolean; message?: string }>; slow?: boolean } = {}) {
  const store = new ChatStore();
  const stream: ChatStreamPayload[] = [];
  const ran: Array<{ a: IslandAction; from?: { convId?: string; provider?: string } }> = [];
  let release: (() => void) | null = null;
  const c = new ChatController({
    store, projects: () => [], emit: () => undefined, preview: () => undefined, emitStream: (p) => { stream.push(p); }, streamThrottleMs: 1,
    autoAct: () => o.autoAct ?? true,
    runAction: o.run ?? (async (a, from) => { ran.push({ a, from }); return { ok: true, message: "Đang làm" }; }),
    converse: (x) => new Promise((resolve) => {
      const fin = () => resolve({ text: "Mình làm ngay nhé.", actions: o.actions ?? [], tokens: 1, provider: "claude", model: "m" });
      if (o.slow) release = fin; else fin();
      void x;
    }),
  });
  const done = () => new Promise<void>((r) => { const t = setInterval(() => { if (!c.busy) { clearInterval(t); r(); } }, 2); });
  const settle = () => new Promise((r) => setTimeout(r, 10));
  return { c, store, stream, ran, done, settle, release: () => release?.() };
}

const work: IslandAction = { type: "work", task: "tóm tắt PDF trên Desktop" };

describe("việc được giao từ chat", () => {
  it("autoAct bật: work/computer chạy ngay kèm cuộc trò chuyện + nhà cung cấp; thẻ ghi đã làm", async () => {
    const t = make({ actions: [work, { type: "computer", task: "mở Paint" }] });
    const r = t.c.send(null, "tóm tắt PDF trên Desktop rồi mở Paint giúp mình", "voice") as { convId: string };
    await t.done(); await t.settle();
    expect(t.ran.map((x) => x.a.type)).toEqual(["work", "computer"]);
    expect(t.ran[0]!.from).toMatchObject({ convId: r.convId, provider: "claude" });
    expect(t.ran[0]!.from?.model).toBeUndefined(); // model không do người dùng chọn tay → không ép cho việc làm thật (G3 C-F1)
    expect(t.store.get(r.convId)!.messages[1]!.actions!.map((a) => a.state)).toEqual(["done", "done"]);
  });

  it("nhắc giờ, ghi chú, mở app, mở terminal agent… vẫn chờ người dùng bấm", async () => {
    const t = make({ actions: [{ type: "note", text: "n" }, { type: "open", query: "chrome" }, { type: "agent", agent: "claude", task: "x" }] });
    t.c.send(null, "x", "text");
    await t.done(); await t.settle();
    expect(t.ran).toEqual([]);
  });

  it("autoAct tắt: work chờ thẻ như trước", async () => {
    const t = make({ actions: [work], autoAct: false });
    const r = t.c.send(null, "x", "text") as { convId: string };
    await t.done(); await t.settle();
    expect(t.ran).toEqual([]);
    expect(t.store.get(r.convId)!.messages[1]!.actions![0]!.state).toBe("pending");
  });

  it("không bắt đầu được (vd. chưa cài Claude/Codex) ⇒ nói lại trong cuộc trò chuyện để giọng nói cũng nghe thấy", async () => {
    const t = make({ actions: [work], run: async () => ({ ok: false, message: "Claude/Codex đang chọn chưa cài hoặc chưa đăng nhập." }) });
    const r = t.c.send(null, "tóm tắt PDF trên Desktop", "voice") as { convId: string };
    await t.done(); await t.settle();
    const last = t.store.get(r.convId)!.messages.at(-1)!;
    expect(last.role).toBe("assistant");
    expect(last.content).toBe("Chưa làm xong: Claude/Codex đang chọn chưa cài hoặc chưa đăng nhập.");
  });

  it("postResult: báo cáo thành tin trả lời mới (lưu + phát start/done để giao diện hiện và đọc to)", async () => {
    const t = make();
    const r = t.c.send(null, "x", "text") as { convId: string };
    await t.done();
    t.stream.length = 0;
    t.c.postResult({ convId: r.convId, ok: true, text: "Đã lưu tóm tắt ở Desktop\\tom-tat.md.", provider: "codex", model: "gpt" });
    const last = t.store.get(r.convId)!.messages.at(-1)!;
    expect(last).toMatchObject({ role: "assistant", content: "Đã lưu tóm tắt ở Desktop\\tom-tat.md.", provider: "codex", model: "gpt" });
    expect(t.stream.map((p) => p.t)).toEqual(["start", "done"]);
    expect(t.stream[1]).toMatchObject({ convId: r.convId, msgId: last.id, text: last.content });
  });

  it("postResult khi cùng cuộc trò chuyện đang trả lời ⇒ chờ lượt đó xong rồi mới thêm (không chen giữa)", async () => {
    const t = make({ slow: true });
    const r = t.c.send(null, "x", "text") as { convId: string };
    await t.settle();
    t.c.postResult({ convId: r.convId, ok: true, text: "báo cáo" });
    expect(t.store.get(r.convId)!.messages).toHaveLength(2);
    t.release();
    await t.done(); await t.settle();
    const msgs = t.store.get(r.convId)!.messages;
    expect(msgs.map((m) => m.content)).toEqual(["x", "Mình làm ngay nhé.", "báo cáo"]);
  });

  it("postResult cho cuộc trò chuyện đã xóa ⇒ bỏ qua", () => {
    const t = make();
    expect(() => t.c.postResult({ convId: "không-có", ok: true, text: "x" })).not.toThrow();
    expect(t.stream).toEqual([]);
  });
});
