import { describe, expect, it } from "vitest";
import type { IslandAction } from "../src/core/actions";
import { ChatController, type ChatEvent } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";

function setup(over: Partial<Parameters<typeof make>[0]> = {}) { return make(over); }
function make(o: { openPath?: string | undefined; stopDelayMs?: number; reply?: string; actions?: IslandAction[]; fail?: string; hang?: boolean; run?: (a: IslandAction) => Promise<{ ok: boolean; message?: string }> } = {}) {
  const store = new ChatStore();
  const events: ChatEvent[] = [];
  const calls: Array<{ past: unknown; mode: string; projects: string[] }> = [];
  const ran: IslandAction[] = [];
  const c = new ChatController({
    store, projects: () => ["Agent_Island"], emit: (e) => events.push(e), preview: (a) => (a.type === "open" ? `Resolved:${a.query}` : undefined),
    openPath: (q) => ("openPath" in o ? o.openPath : `C:\\Apps\\${q}.lnk-less`),
    runAction: o.run ?? (async (a) => { ran.push(a); return { ok: true, message: "ok" }; }),
    converse: (x) => new Promise((resolve, reject) => {
      calls.push({ past: x.past, mode: x.mode, projects: x.projects });
      if (o.hang) { x.signal.addEventListener("abort", () => { x.onDelta("một phần "); setTimeout(() => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), o.stopDelayMs ?? 0); }); return; }
      if (o.fail) return reject(new Error(o.fail));
      for (const ch of (o.reply ?? "Xin chào!").match(/.{1,4}/g)!) x.onDelta(ch);
      resolve({ text: o.reply ?? "Xin chào!", actions: o.actions ?? [], tokens: 10 });
    }),
  });
  const done = () => new Promise<void>((r) => { const t = setInterval(() => { if (!c.busy) { clearInterval(t); r(); } }, 2); });
  return { c, store, events, calls, ran, done };
}

describe("ChatController", () => {
  it("tạo cuộc trò chuyện, stream từng đoạn, lưu câu trả lời, đặt tiêu đề", async () => {
    const { c, store, events, done } = setup({ reply: "Chào bạn, mình giúp được gì?" });
    const r = c.send(null, "Hôm nay thế nào", "text");
    expect(r.ok).toBe(true);
    await done();
    const conv = store.get((r as { convId: string }).convId)!;
    expect(conv.title).toBe("Hôm nay thế nào");
    expect(conv.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(conv.messages[1]!.content).toBe("Chào bạn, mình giúp được gì?");
    expect(events.map((e) => e.type)).toEqual(["start", ...Array(events.length - 2).fill("delta"), "done"]);
    expect(events.filter((e) => e.type === "delta").map((e) => e.text).join("")).toBe("Chào bạn, mình giúp được gì?");
  });
  it("gửi kèm lịch sử, chế độ và danh sách dự án; từ chối câu rỗng và gửi chồng", async () => {
    const { c, calls, done } = setup();
    const a = c.send(null, "một", "text") as { convId: string };
    expect(c.send(a.convId, "hai", "text")).toMatchObject({ ok: false });
    expect(c.send(null, "   ", "text")).toMatchObject({ ok: false });
    await done();
    c.send(a.convId, "hai", "voice");
    await done();
    expect(calls[1]!.past).toEqual([{ role: "user", content: "một" }, { role: "assistant", content: "Xin chào!" }]);
    expect(calls[1]!.mode).toBe("voice");
    expect(calls[1]!.projects).toEqual(["Agent_Island"]);
  });
  it("lỗi từ mô hình thành tin lỗi, không vào lịch sử gửi lần sau", async () => {
    const { c, store, events, done } = setup({ fail: "API 429" });
    const a = c.send(null, "x", "text") as { convId: string };
    await done();
    expect(events.at(-1)).toMatchObject({ type: "error", message: "API 429" });
    expect(store.get(a.convId)!.messages[1]).toMatchObject({ error: true, content: "API 429" });
  });
  it("dừng giữa chừng giữ phần đã nhận", async () => {
    const { c, store, events, done } = setup({ hang: true });
    const a = c.send(null, "x", "text") as { convId: string };
    c.stop();
    await done();
    expect(events.at(-1)).toMatchObject({ type: "done", stopped: true, text: "một phần" });
    expect(store.get(a.convId)!.messages[1]!.content).toBe("một phần");
  });
  it("hành động: xem trước, xác nhận chạy đúng một lần, bỏ qua, và không tin dữ liệu từ renderer", async () => {
    const { c, store, ran, events, done } = setup({ actions: [{ type: "open", query: "chrome" }, { type: "note", text: "mua sữa" }] });
    const a = c.send(null, "mở chrome rồi ghi chú", "text") as { convId: string; assistantMsg: { id: string } };
    await done();
    const m = store.get(a.convId)!.messages[1]!;
    expect(m.actions!.map((x) => [x.state, x.preview])).toEqual([["pending", "Resolved:chrome"], ["pending", undefined]]);
    const [r1, r2] = await Promise.all([c.decide(a.convId, m.id, 0, "confirm"), c.decide(a.convId, m.id, 0, "confirm")]);
    expect([r1.ok, r2.ok].sort()).toEqual([false, true]);
    expect(ran).toEqual([{ type: "open", query: "chrome", path: "C:\\Apps\\chrome.lnk-less" }]);
    expect(await c.decide(a.convId, m.id, 1, "dismiss")).toEqual({ ok: true });
    expect(store.get(a.convId)!.messages[1]!.actions!.map((x) => x.state)).toEqual(["done", "dismissed"]);
    expect(await c.decide(a.convId, m.id, 9, "confirm")).toMatchObject({ ok: false });
    expect(await c.decide("nope", m.id, 0, "confirm")).toMatchObject({ ok: false });
    expect(events.filter((e) => e.type === "action")).toHaveLength(2);
  });
  it("hành động quá hạn bị chặn lúc xác nhận; lỗi khi chạy thành failed", async () => {
    const { c, store, done } = setup({ actions: [{ type: "remind", at: Date.now() - 3_600_000, text: "cũ" }, { type: "search", query: "x" }], run: async () => { throw new Error("boom"); } });
    const a = c.send(null, "x", "text") as { convId: string };
    await done();
    const m = store.get(a.convId)!.messages[1]!;
    expect((await c.decide(a.convId, m.id, 0, "confirm")).ok).toBe(false);
    expect((await c.decide(a.convId, m.id, 1, "confirm"))).toEqual({ ok: false, message: "boom" });
    expect(store.get(a.convId)!.messages[1]!.actions!.map((x) => x.state)).toEqual(["failed", "failed"]);
  });
  it("thẻ failed do lỗi lúc chạy cho phép Thử lại; thành công thì thành done (A5-10)", async () => {
    let n = 0;
    const { c, store, done } = setup({ actions: [{ type: "search", query: "x" }], run: async () => { if (++n === 1) throw new Error("mạng lỗi"); return { ok: true, message: "ok" }; } });
    const a = c.send(null, "x", "text") as { convId: string };
    await done();
    const m = store.get(a.convId)!.messages[1]!;
    expect((await c.decide(a.convId, m.id, 0, "confirm")).ok).toBe(false);
    expect(store.get(a.convId)!.messages[1]!.actions![0]!.state).toBe("failed");
    expect((await c.decide(a.convId, m.id, 0, "confirm")).ok).toBe(true);
    expect(store.get(a.convId)!.messages[1]!.actions![0]!.state).toBe("done");
    // đã done thì không chạy lại
    expect((await c.decide(a.convId, m.id, 0, "confirm")).ok).toBe(false);
    expect(n).toBe(2);
  });
  it("open: chưa có đường dẫn xem trước thì không cho xác nhận và không chạy", async () => {
    const { c, store, ran, done } = setup({ actions: [{ type: "open", query: "chrome" }], openPath: undefined });
    const a = c.send(null, "x", "text") as { convId: string };
    await done();
    const m = store.get(a.convId)!.messages[1]!;
    expect(m.actions![0]!.path).toBeUndefined();
    const r = await c.decide(a.convId, m.id, 0, "confirm");
    expect(r.ok).toBe(false);
    expect(ran).toEqual([]);
    expect(store.get(a.convId)!.messages[1]!.actions![0]!.state).toBe("failed");
  });
  it("open: đường dẫn đã xem trước được lưu vào thẻ và là đường dẫn duy nhất được chạy", async () => {
    const { c, store, ran, done } = setup({ actions: [{ type: "open", query: "ghi chú" }], openPath: "D:\\Docs\\ghi-chu.txt" });
    const a = c.send(null, "x", "text") as { convId: string };
    await done();
    const m = store.get(a.convId)!.messages[1]!;
    expect(m.actions![0]!.path).toBe("D:\\Docs\\ghi-chu.txt");
    await c.decide(a.convId, m.id, 0, "confirm");
    expect(ran).toEqual([{ type: "open", query: "ghi chú", path: "D:\\Docs\\ghi-chu.txt" }]);
  });
  it("stop() trả Promise chờ lượt kết thúc, gọi nhiều lần và khi rảnh đều an toàn", async () => {
    const { c, store, events, done } = setup({ hang: true, stopDelayMs: 30 });
    await expect(c.stop()).resolves.toBeUndefined();
    const a = c.send(null, "x", "text") as { convId: string };
    const p1 = c.stop(); const p2 = c.stop();
    expect(c.busy).toBe(true);
    await Promise.all([p1, p2]);
    expect(c.busy).toBe(false);
    expect(events.at(-1)).toMatchObject({ type: "done", stopped: true });
    await done();
    expect(store.get(a.convId)!.messages[1]!.content).toBe("một phần");
    await expect(c.stop()).resolves.toBeUndefined();
  });
});
