import { describe, expect, it } from "vitest";
import { ChatController, sanitizeSendOptions, type ChatDeps, type ConverseIn } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";

function make(outgoing?: ChatDeps["outgoing"]) {
  const store = new ChatStore();
  const seen: ConverseIn[] = [];
  const c = new ChatController({
    store, projects: () => [], emit: () => undefined, preview: () => undefined, runAction: async () => ({ ok: true }), outgoing,
    converse: async (o) => { seen.push(o); o.onDelta("ok"); return { text: "ok", actions: [], tokens: 1 }; },
  });
  const done = () => new Promise<void>((r) => { const t = setInterval(() => { if (!c.busy) { clearInterval(t); r(); } }, 2); });
  return { c, store, seen, done };
}

describe("công tắc ngữ cảnh đi cùng chat:send / chat:regenerate", () => {
  it("sanitizeSendOptions làm sạch context (không tin renderer), giữ các tùy chọn cũ", () => {
    expect(sanitizeSendOptions({ provider: "claude", context: { agents: false, calendar: "x", inbox: ["a", "../b", 7] } })).toEqual({ provider: "claude", context: { agents: false, inbox: ["a"] } });
    expect(sanitizeSendOptions({ context: "bậy" })).toEqual({ context: {} });
    expect(sanitizeSendOptions({ provider: "claude" })).toEqual({ provider: "claude" });
  });
  it("send: context tới converse; không có context thì không thêm trường", async () => {
    const { c, seen, done } = make();
    c.send(null, "a", "text", { context: { calendar: false, inbox: ["m1"] } });
    await done();
    c.send(null, "b", "text");
    await done();
    expect(seen[0]!.context).toEqual({ calendar: false, inbox: ["m1"] });
    expect("context" in seen[1]!).toBe(false);
  });
  it("regenerate: context cũng được chuyển", async () => {
    const { c, seen, done } = make();
    const r = c.send(null, "a", "text") as { convId: string };
    await done();
    c.regenerate(r.convId, { context: { agents: false } });
    await done();
    expect(seen[1]!.context).toEqual({ agents: false });
  });
});

describe("ChatController.preview (chat:preview)", () => {
  it("chưa nối outgoing → null (giao diện ẩn hàng 'Sẽ gửi')", () => {
    expect(make().c.preview(null, "hi")).toBeNull();
  });
  it("gọi outgoing với câu hỏi, tin cũ của hội thoại (bỏ tin lỗi/rỗng), context đã làm sạch; cắt câu hỏi quá dài", async () => {
    const calls: Array<{ question: string; past: unknown; context: unknown }> = [];
    const { c, done } = make((o) => { calls.push(o); return { items: [], total: 0, sources: [] }; });
    const r = c.send(null, "câu một", "text") as { convId: string };
    await done();
    c.preview(r.convId, "câu hai", { agents: false, inbox: ["x", "../y"] });
    expect(calls[0]).toEqual({ question: "câu hai", past: [{ role: "user", content: "câu một" }, { role: "assistant", content: "ok" }], context: { agents: false, inbox: ["x"] } });
    c.preview(null, "x".repeat(20_000), undefined);
    expect(calls[1]!.question).toHaveLength(8000);
    expect(calls[1]!.past).toEqual([]);
  });
});
