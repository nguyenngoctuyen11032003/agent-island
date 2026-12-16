import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ChatStreamPayload, StreamEvent } from "../../src/core/provider-types";
import { ChatController, type ChatDeps, type ChatEvent } from "../../src/main/chat-controller";
import { ChatStore } from "../../src/main/chat-store";
import { ProviderError } from "../../src/main/providers/errors";

type Conv = ChatDeps["converse"];
function make(converse: Conv) {
  const store = new ChatStore();
  const events: ChatEvent[] = [];
  const stream: ChatStreamPayload[] = [];
  const c = new ChatController({ store, projects: () => [], emit: (e) => events.push(e), preview: () => undefined, runAction: async () => ({ ok: true }), converse, emitStream: (p) => stream.push(p), streamThrottleMs: 30 });
  const done = () => new Promise<void>((r) => { const t = setInterval(() => { if (!c.busy) { clearInterval(t); r(); } }, 2); });
  return { c, store, events, stream, done };
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** converse giả: phát delta theo nhịp, ghi lại tham số. */
function fakeConverse(opts: { parts?: string[]; gapMs?: number; fail?: Error; usage?: { input: number; output: number; costUsd?: number } } = {}) {
  const calls: Array<Parameters<Conv>[0]> = [];
  const fn: Conv = async (o) => {
    calls.push(o);
    if (opts.fail) throw opts.fail;
    o.onEvent?.({ t: "thinking", text: "nghĩ…" });
    for (const p of opts.parts ?? ["Xin ", "chào"]) { o.onDelta(p); if (opts.gapMs) await sleep(opts.gapMs); }
    if (opts.usage) o.onEvent?.({ t: "usage", ...opts.usage } as StreamEvent);
    const text = (opts.parts ?? ["Xin ", "chào"]).join("");
    return { text, actions: [], tokens: 7, usage: opts.usage, thinking: "nghĩ…", provider: o.provider ?? "claude", model: o.model ?? "sonnet" };
  };
  return { fn, calls };
}

describe("ChatController + provider", () => {
  it("gửi {model, provider, effort}; nhớ model theo hội thoại; tin trả lời ghi model/provider/usage/thinking", async () => {
    const f = fakeConverse({ usage: { input: 5, output: 2, costUsd: 0.01 } });
    const { c, store, done } = make(f.fn);
    const r = c.send(null, "hi", "text", { provider: "codex", model: "gpt-x", effort: "high" }) as { convId: string };
    await done();
    expect(f.calls[0]).toMatchObject({ provider: "codex", model: "gpt-x", effort: "high" });
    const conv = store.get(r.convId)!;
    expect(conv).toMatchObject({ provider: "codex", model: "gpt-x" });
    expect(conv.messages[1]).toMatchObject({ model: "gpt-x", provider: "codex", usage: { input: 5, output: 2, costUsd: 0.01 }, thinking: "nghĩ…" });
    // Lần sau không truyền gì → dùng model đã nhớ của hội thoại.
    c.send(r.convId, "tiếp", "text");
    await done();
    expect(f.calls[1]).toMatchObject({ provider: "codex", model: "gpt-x" });
  });

  it("hội thoại mới không chọn gì → để cài đặt quyết định (provider/model undefined)", async () => {
    const f = fakeConverse();
    const { c, done } = make(f.fn);
    c.send(null, "hi", "text");
    await done();
    expect(f.calls[0]!.provider).toBeUndefined();
    expect(f.calls[0]!.model).toBeUndefined();
  });

  it("chat:stream: start, delta được gộp theo nhịp (ít sự kiện hơn số delta), thinking, usage, done; ghép lại đúng văn bản", async () => {
    const parts = Array.from({ length: 30 }, (_, i) => `${i} `);
    const { c, stream, done } = make(fakeConverse({ parts, gapMs: 2, usage: { input: 1, output: 30 } }).fn);
    c.send(null, "hi", "text");
    await done();
    const types = stream.map((s) => s.t);
    expect(types[0]).toBe("start");
    expect(types.at(-1)).toBe("done");
    const deltas = stream.filter((s) => s.t === "delta");
    expect(deltas.length).toBeLessThan(30);
    expect(deltas.map((d) => (d as { text: string }).text).join("")).toBe(parts.join(""));
    expect(types).toContain("thinking");
    expect(types).toContain("usage");
    expect(types.indexOf("usage")).toBeGreaterThan(types.lastIndexOf("delta"));
    expect(new Set(stream.map((s) => s.msgId)).size).toBe(1);
  });

  it("lỗi có cấu trúc: mã + lệnh hướng dẫn + gợi ý chuyển provider tới UI, không tự đổi provider", async () => {
    const err = new ProviderError("not_logged_in", "Codex chưa đăng nhập.", "codex login", { provider: "claude", reason: "Claude sẵn sàng" });
    const f = fakeConverse({ fail: err });
    const { c, store, events, stream, done } = make(f.fn);
    const r = c.send(null, "hi", "text", { provider: "codex" }) as { convId: string };
    await done();
    expect(events.at(-1)).toMatchObject({ type: "error", code: "not_logged_in", hint: "codex login", suggest: { provider: "claude" } });
    expect(stream.at(-1)).toMatchObject({ t: "error", code: "not_logged_in", hint: "codex login", suggest: { provider: "claude" } });
    expect(store.get(r.convId)!.messages[1]).toMatchObject({ error: true, content: "Codex chưa đăng nhập." });
    expect(store.get(r.convId)!.provider).toBe("codex");
    expect(f.calls).toHaveLength(1);
  });

  it("regenerate: chạy lại câu hỏi cuối, thay câu trả lời cũ (kể cả tin lỗi), có thể đổi model", async () => {
    const f = fakeConverse();
    const { c, store, done } = make(f.fn);
    const r = c.send(null, "một", "text") as { convId: string };
    await done();
    c.send(r.convId, "hai", "text");
    await done();
    const res = c.regenerate(r.convId, { model: "opus", provider: "claude" });
    expect(res).toMatchObject({ ok: true });
    await done();
    const msgs = store.get(r.convId)!.messages;
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(f.calls.at(-1)).toMatchObject({ question: "hai", model: "opus", past: [{ role: "user", content: "một" }, { role: "assistant", content: "Xin chào" }] });
    expect(msgs[3]!.model).toBe("opus");
  });

  it("regenerate: từ chối khi đang bận / hội thoại trống / id lạ", async () => {
    const { c, done } = make(fakeConverse({ gapMs: 20 }).fn);
    expect(c.regenerate("nope")).toMatchObject({ ok: false });
    const r = c.send(null, "x", "text") as { convId: string };
    expect(c.regenerate(r.convId)).toMatchObject({ ok: false });
    await done();
  });

  it("regenerate + text: thay nội dung tin người dùng cuối (không thêm tin mới), chạy với nội dung mới", async () => {
    const f = fakeConverse();
    const { c, store, events, done } = make(f.fn);
    const r = c.send(null, "một", "text") as { convId: string };
    await done();
    c.send(r.convId, "hai", "text");
    await done();
    expect(c.regenerate(r.convId, { text: "  hai đã sửa  " })).toMatchObject({ ok: true });
    await done();
    const msgs = store.get(r.convId)!.messages;
    expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"]);
    expect(msgs[2]!.content).toBe("hai đã sửa");
    expect(f.calls.at(-1)).toMatchObject({ question: "hai đã sửa", past: [{ role: "user", content: "một" }, { role: "assistant", content: "Xin chào" }] });
    expect(events.find((e) => e.type === "start" && e.regenerate)).toMatchObject({ userMsgId: msgs[2]!.id, userText: "hai đã sửa" });
    // Tiêu đề lấy từ câu hỏi đầu tiên → không đổi khi sửa câu hỏi thứ hai.
    expect(store.get(r.convId)!.title).toBe("một");
  });

  it("regenerate + text: sửa câu hỏi đầu tiên thì cập nhật tiêu đề (nếu chưa đổi tên tay)", async () => {
    const { c, store, done } = make(fakeConverse().fn);
    const r = c.send(null, "một", "text") as { convId: string };
    await done();
    c.regenerate(r.convId, { text: "câu mới" });
    await done();
    expect(store.get(r.convId)!.title).toBe("câu mới");
    store.rename(r.convId, "Tên riêng");
    c.regenerate(r.convId, { text: "câu khác" });
    await done();
    expect(store.get(r.convId)!.title).toBe("Tên riêng");
  });

  it("regenerate + text: từ chối nội dung sai kiểu / trống / quá 8000 ký tự, không đổi gì", async () => {
    const f = fakeConverse();
    const { c, store, done } = make(f.fn);
    const r = c.send(null, "gốc", "text") as { convId: string };
    await done();
    expect(c.regenerate(r.convId, { text: 42 })).toMatchObject({ ok: false });
    expect(c.regenerate(r.convId, { text: "   " })).toMatchObject({ ok: false });
    expect(c.regenerate(r.convId, { text: "x".repeat(8001) })).toMatchObject({ ok: false });
    expect(c.busy).toBe(false);
    expect(store.get(r.convId)!.messages.map((m) => m.content)).toEqual(["gốc", "Xin chào"]);
    expect(f.calls).toHaveLength(1);
    expect(c.regenerate(r.convId, { text: "y".repeat(8000) })).toMatchObject({ ok: true });
    await done();
  });

  it("setModel: kiểm tra provider/model; nhớ cho hội thoại", () => {
    const { c, store } = make(fakeConverse().fn);
    const conv = store.create();
    expect(c.setModel(conv.id, "gpt-x", "codex")).toEqual({ ok: true });
    expect(store.get(conv.id)).toMatchObject({ model: "gpt-x", provider: "codex" });
    expect(c.setModel(conv.id, "a b", "codex")).toMatchObject({ ok: false });
    expect(c.setModel(conv.id, "x", "gpt" as never)).toMatchObject({ ok: false });
    expect(c.setModel("nope", "x", "claude")).toMatchObject({ ok: false });
    expect(c.setModel(conv.id, "", "claude")).toEqual({ ok: true }); // "" = để CLI tự chọn
  });

  it("dừng: stream kết thúc bằng error cancelled? Không — giữ phần đã nhận và báo done stopped", async () => {
    const f: Conv = (o) => new Promise((_res, rej) => { o.onDelta("một phần"); o.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))); });
    const { c, stream, done } = make(f);
    c.send(null, "x", "text");
    await sleep(5);
    c.stop();
    await done();
    expect(stream.at(-1)).toMatchObject({ t: "done", text: "một phần", stopped: true });
  });
});

describe("ChatStore migrate", () => {
  let dir = "";
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });
  it("hội thoại cũ: tin trợ lý không có model → 'unknown'; không mất dữ liệu; tin người dùng giữ nguyên", () => {
    dir = mkdtempSync(join(tmpdir(), "mig-"));
    const file = join(dir, "c.json");
    const old = [{ id: "c1", title: "Cũ", createdAt: 1, updatedAt: 2, messages: [
      { id: "m1", role: "user", content: "hỏi", ts: 1 },
      { id: "m2", role: "assistant", content: "đáp", ts: 2, actions: [{ action: { type: "note", text: "x" }, state: "done" }] },
      { id: "m3", role: "assistant", content: "mới", ts: 3, model: "opus" },
    ] }];
    writeFileSync(file, JSON.stringify(old));
    const s = new ChatStore(file);
    const c = s.get("c1")!;
    expect(c.messages.map((m) => [m.id, m.content, m.model])).toEqual([["m1", "hỏi", undefined], ["m2", "đáp", "unknown"], ["m3", "mới", "opus"]]);
    expect(c.messages[1]!.actions).toEqual(old[0]!.messages[1]!.actions);
    s.flush();
    expect(JSON.parse(readFileSync(file, "utf8"))[0].messages[1].model).toBe("unknown");
  });
});
