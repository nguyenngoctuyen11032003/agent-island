import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../../src/core/chat-types";
import type { ChatStreamPayload } from "../../src/core/provider-types";
import { chatReducer, initialChat, lastUser, modelChangeIds, type ChatAct, type ChatState } from "../../src/renderer/assistant/chat-state";

const u: ChatMessage = { id: "u1", role: "user", content: "hỏi", ts: 1 };
const a: ChatMessage = { id: "a1", role: "assistant", content: "", ts: 2 };
const run = (acts: ChatAct[], s: ChatState = initialChat) => acts.reduce(chatReducer, s);
const sp = (p: Omit<ChatStreamPayload, "convId" | "msgId"> & Partial<ChatStreamPayload>): ChatAct => ({ type: "stream", p: { convId: "c1", msgId: "a1", ...p } as ChatStreamPayload });
const start: ChatAct = { type: "legacy", ev: { type: "start", convId: "c1", userMsg: u, assistantMsg: a } };

describe("chatReducer — kênh cũ chat:event", () => {
  it("start → chờ; delta → stream; done → rảnh + hành động", () => {
    let s = run([start]);
    expect(s).toMatchObject({ convId: "c1", status: "waiting", activeId: "a1" });
    expect(s.msgs.map((m) => m.id)).toEqual(["u1", "a1"]);
    s = run([{ type: "legacy", ev: { type: "delta", convId: "c1", msgId: "a1", text: "Xin " } }, { type: "legacy", ev: { type: "delta", convId: "c1", msgId: "a1", text: "chào" } }], s);
    expect(s.status).toBe("streaming");
    expect(s.msgs[1]!.content).toBe("Xin chào");
    s = run([{ type: "legacy", ev: { type: "done", convId: "c1", msgId: "a1", text: "Xin chào!", actions: [{ action: { type: "note", text: "x" } as never, state: "pending" }] } }], s);
    expect(s.status).toBe("idle");
    expect(s.msgs[1]).toMatchObject({ content: "Xin chào!", streaming: false });
    expect(s.msgs[1]!.actions).toHaveLength(1);
    s = run([{ type: "legacy", ev: { type: "action", convId: "c1", msgId: "a1", index: 0, state: "done", note: "ok" } }], s);
    expect(s.msgs[1]!.actions![0]).toMatchObject({ state: "done", note: "ok" });
  });
  it("start ở hội thoại khác → chuyển sang hội thoại đó; sự kiện của hội thoại khác bị bỏ qua", () => {
    const s0 = run([{ type: "load", conv: { id: "old", messages: [u] } }]);
    const s = run([start], s0);
    expect(s.convId).toBe("c1");
    expect(s.msgs).toHaveLength(2);
    expect(run([{ type: "legacy", ev: { type: "delta", convId: "zzz", msgId: "a1", text: "x" } }], s)).toBe(s);
  });
  it("lỗi → đánh dấu lỗi + đoán mã", () => {
    const s = run([start, { type: "legacy", ev: { type: "error", convId: "c1", msgId: "a1", message: "429 Too Many Requests" } }]);
    expect(s.status).toBe("idle");
    expect(s.msgs[1]).toMatchObject({ error: true, errorCode: "rate_limited", content: "429 Too Many Requests" });
  });
  it("dừng: stopping giữ đến khi done(stopped)", () => {
    let s = run([start, { type: "legacy", ev: { type: "delta", convId: "c1", msgId: "a1", text: "dở" } }, { type: "stopping" }]);
    expect(s.status).toBe("stopping");
    s = run([{ type: "legacy", ev: { type: "delta", convId: "c1", msgId: "a1", text: " nữa" } }], s);
    expect(s.status).toBe("stopping");
    s = run([{ type: "legacy", ev: { type: "done", convId: "c1", msgId: "a1", text: "dở nữa", stopped: true } }], s);
    expect(s.status).toBe("idle");
    expect(s.msgs[1]!.stopped).toBe(true);
    expect(run([{ type: "stopping" }], initialChat)).toBe(initialChat);
  });
});

describe("chatReducer — kênh mới chat:stream", () => {
  it("start/thinking/delta/usage/done + nhãn model", () => {
    const s = run([start, sp({ t: "start", model: "m1", provider: "claude" }), sp({ t: "thinking", text: "hmm" }), sp({ t: "delta", text: "A" }), sp({ t: "delta", text: "B" }), sp({ t: "usage", input: 3, output: 5, costUsd: 0.01 }), sp({ t: "done", text: "AB" })]);
    expect(s.status).toBe("idle");
    expect(s.msgs[1]).toMatchObject({ content: "AB", thinking: "hmm", model: "m1", provider: "claude", usage: { input: 3, output: 5, costUsd: 0.01 }, streaming: false });
  });
  it("không nhân đôi chữ khi main phát cả hai kênh cho cùng tin", () => {
    const s = run([start, { type: "legacy", ev: { type: "delta", convId: "c1", msgId: "a1", text: "X" } }, sp({ t: "delta", text: "X" }), sp({ t: "delta", text: "Y" }), { type: "legacy", ev: { type: "delta", convId: "c1", msgId: "a1", text: "Y" } }]);
    expect(s.msgs[1]!.content).toBe("XY");
  });
  it("hủy (cancelled) không phải lỗi; lỗi có mã giữ mã", () => {
    const c = run([start, sp({ t: "delta", text: "dở" }), sp({ t: "error", code: "cancelled", message: "Đã dừng" })]);
    expect(c.msgs[1]).toMatchObject({ stopped: true, content: "dở" });
    expect(c.msgs[1]!.error).toBeUndefined();
    const e = run([start, sp({ t: "error", code: "not_logged_in", message: "login" })]);
    expect(e.msgs[1]).toMatchObject({ error: true, errorCode: "not_logged_in" });
  });
  it("hội thoại mới (convId null) đang chờ → nhận id từ sự kiện đầu; tin chưa biết được tạo", () => {
    const s = run([{ type: "waiting" }, { type: "stream", p: { convId: "n1", msgId: "z", t: "start", model: "m" } }, { type: "stream", p: { convId: "n1", msgId: "z", t: "delta", text: "hi" } }]);
    expect(s.convId).toBe("n1");
    expect(s.msgs).toEqual([expect.objectContaining({ id: "z", role: "assistant", content: "hi", model: "m" })]);
  });
  it("không chờ gì → sự kiện của hội thoại khác bị bỏ qua", () => {
    expect(run([{ type: "stream", p: { convId: "x", msgId: "z", t: "delta", text: "hi" } }])).toBe(initialChat);
  });
  it("batch áp dụng tuần tự; sendFailed về rảnh", () => {
    const s = run([{ type: "batch", acts: [start, sp({ t: "delta", text: "a" }), sp({ t: "delta", text: "b" })] }]);
    expect(s.msgs[1]!.content).toBe("ab");
    expect(run([{ type: "waiting" }, { type: "sendFailed" }]).status).toBe("idle");
  });
  it("load busy → chờ tin cuối", () => {
    expect(run([{ type: "load", conv: { id: "c", messages: [u, a] }, busy: true }])).toMatchObject({ status: "waiting", activeId: "a1" });
  });
});

describe("tiện ích", () => {
  it("nhãn model chỉ khi đổi giữa chừng", () => {
    const m = (id: string, model?: string): ChatMessage => ({ id, role: "assistant", content: "", ts: 0, model });
    expect([...modelChangeIds([m("1", "a"), u, m("2", "a"), m("3", "b"), m("4"), m("5", "b"), m("6", "a")])]).toEqual(["3", "6"]);
  });
  it("tin người dùng cuối", () => {
    expect(lastUser([u, a, { ...u, id: "u2" }, a])!.id).toBe("u2");
    expect(lastUser([])).toBeUndefined();
  });
});

describe("chatReducer — sự kiện thật của Agent A (lớp provider)", () => {
  const a2: ChatMessage = { id: "a2", role: "assistant", content: "", ts: 3 };
  const done1: ChatAct = { type: "legacy", ev: { type: "done", convId: "c1", msgId: "a1", text: "cũ" } };
  it("tạo lại: start không có userMsg (regenerate + userMsgId) → bỏ mọi tin sau userMsgId, thêm tin trả lời mới", () => {
    const s = run([start, done1, { type: "legacy", ev: { type: "start", convId: "c1", assistantMsg: a2, regenerate: true, userMsgId: "u1" } }]);
    expect(s.msgs.map((m) => m.id)).toEqual(["u1", "a2"]);
    expect(s).toMatchObject({ status: "waiting", activeId: "a2" });
  });
  it("sửa tin cuối: start regenerate kèm userText → thay nội dung tin người dùng", () => {
    const s = run([start, done1, { type: "legacy", ev: { type: "start", convId: "c1", assistantMsg: a2, regenerate: true, userMsgId: "u1", userText: "hỏi lại" } }]);
    expect(s.msgs.map((m) => m.id)).toEqual(["u1", "a2"]);
    expect(s.msgs[0]!.content).toBe("hỏi lại");
  });
  it("tạo lại khi userMsgId không có trên giao diện → giữ tin cũ, vẫn thêm tin mới (không sập)", () => {
    const s = run([start, done1, { type: "legacy", ev: { type: "start", convId: "c1", assistantMsg: a2, regenerate: true, userMsgId: "zzz" } }]);
    expect(s.msgs.map((m) => m.id)).toEqual(["u1", "a1", "a2"]);
  });
  it("lỗi chat:event có mã + hint + suggest → dùng mã thật, giữ gợi ý chuyển", () => {
    const s = run([start, { type: "legacy", ev: { type: "error", convId: "c1", msgId: "a1", message: "Codex đã chạm giới hạn", code: "rate_limited", hint: undefined, suggest: { provider: "claude", reason: "Claude sẵn sàng" } } }]);
    expect(s.msgs[1]).toMatchObject({ error: true, errorCode: "rate_limited", suggest: { provider: "claude" } });
  });
  it("lỗi chat:stream có hint (lệnh đăng nhập) → lưu hint", () => {
    const s = run([start, sp({ t: "error", code: "not_logged_in", message: "Claude chưa đăng nhập.", hint: "claude auth login" })]);
    expect(s.msgs[1]).toMatchObject({ errorCode: "not_logged_in", hint: "claude auth login" });
  });
  it("chat:stream done(stopped) → đánh dấu đã dừng", () => {
    const s = run([start, sp({ t: "delta", text: "dở" }), sp({ t: "done", text: "dở", stopped: true })]);
    expect(s.msgs[1]).toMatchObject({ content: "dở", stopped: true, streaming: false });
    expect(s.status).toBe("idle");
  });
  it("chat:event done mang model/provider/usage → ghi lên tin", () => {
    const s = run([start, { type: "legacy", ev: { type: "done", convId: "c1", msgId: "a1", text: "x", model: "sonnet", provider: "claude", usage: { input: 3, output: 1 } } }]);
    expect(s.msgs[1]).toMatchObject({ model: "sonnet", provider: "claude", usage: { input: 3, output: 1 } });
  });
});

describe("G3 C-E4 — đề xuất bị loại được giữ lại để báo", () => {
  it("done kèm dropped → tin có dropped; không có thì không thêm", () => {
    let s = run([start]);
    s = run([{ type: "legacy", ev: { type: "done", convId: "c1", msgId: "a1", text: "ok", dropped: [{ type: "agent", reason: "flag-like" }] } }], s);
    expect(s.msgs[1]!.dropped).toEqual([{ type: "agent", reason: "flag-like" }]);
    const s2 = run([start, { type: "legacy", ev: { type: "done", convId: "c1", msgId: "a1", text: "ok" } }]);
    expect(s2.msgs[1]!.dropped).toBeUndefined();
  });
});
