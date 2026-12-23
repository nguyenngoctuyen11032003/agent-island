import { describe, expect, it } from "vitest";
import type { IslandAction } from "../src/core/actions";
import { agentGate } from "../src/core/agent-mode";
import { ChatController } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";

/** G3 C-B6: chat `work` tôn trọng công tắc Chế độ làm việc; tra web không tự duyệt ở mức hỏi/sửa tệp, và WebFetch không mang dữ liệu ra ngoài qua URL. */
function make(o: { enabled: boolean; actions: IslandAction[] }) {
  const store = new ChatStore();
  const ran: IslandAction[] = [];
  const calls: string[] = [];
  let enabled = o.enabled;
  const c = new ChatController({
    store, projects: () => [], emit: () => undefined, preview: () => undefined, emitStream: () => undefined, streamThrottleMs: 1,
    autoAct: () => true,
    workEnabled: () => enabled,
    enableWork: () => { calls.push("enable"); enabled = true; },
    runAction: async (a) => { calls.push(`run:${a.type}`); ran.push(a); return { ok: true, message: "Đang làm" }; },
    converse: async () => ({ text: "Mình làm ngay.", actions: o.actions, tokens: 1, provider: "claude", model: "m" }),
  });
  const done = () => new Promise<void>((r) => { const t = setInterval(() => { if (!c.busy) { clearInterval(t); r(); } }, 2); });
  const settle = () => new Promise((r) => setTimeout(r, 15));
  return { c, store, ran, calls, done, settle };
}
const work: IslandAction = { type: "work", task: "tóm tắt PDF trên Desktop" };

describe("chat work và công tắc Chế độ làm việc", () => {
  it("công tắc TẮT: work không tự chạy dù autoAct bật; thẻ ghi needsEnable", async () => {
    const t = make({ enabled: false, actions: [work, { type: "computer", task: "mở Paint" }] });
    const r = t.c.send(null, "tóm tắt PDF trên Desktop, mở Paint", "text") as { convId: string };
    await t.done(); await t.settle();
    expect(t.calls).toEqual(["run:computer"]); // computer có công tắc riêng nên vẫn chạy
    const acts = t.store.get(r.convId)!.messages[1]!.actions!;
    expect(acts[0]).toMatchObject({ state: "pending", needsEnable: true });
    expect(acts[1]!.needsEnable).toBeUndefined();
  });
  it("bấm thẻ (xác nhận) → BẬT công tắc rồi mới chạy", async () => {
    const t = make({ enabled: false, actions: [work] });
    const r = t.c.send(null, "x", "text") as { convId: string; assistantMsg: { id: string } };
    await t.done(); await t.settle();
    const res = await t.c.decide(r.convId, r.assistantMsg.id, 0, "confirm");
    expect(res.ok).toBe(true);
    expect(t.calls).toEqual(["enable", "run:work"]);
    expect(t.store.get(r.convId)!.messages[1]!.actions![0]!.state).toBe("done");
  });
  it("công tắc BẬT: như cũ, tự chạy; không gọi enable", async () => {
    const t = make({ enabled: true, actions: [work] });
    t.c.send(null, "tóm tắt PDF trên Desktop", "text");
    await t.done(); await t.settle();
    expect(t.calls).toEqual(["run:work"]);
  });
  it("bỏ qua thẻ needsEnable thì không bật gì", async () => {
    const t = make({ enabled: false, actions: [work] });
    const r = t.c.send(null, "x", "text") as { convId: string; assistantMsg: { id: string } };
    await t.done(); await t.settle();
    await t.c.decide(r.convId, r.assistantMsg.id, 0, "dismiss");
    expect(t.calls).toEqual([]);
  });
});

describe("agentGate: tra web", () => {
  const cwd = "C:/work/p";
  const ctx = { cuActive: false };
  it("mức hỏi (A) và tự sửa tệp (B): WebFetch/WebSearch LUÔN hỏi", () => {
    for (const level of ["ask", "edits"] as const) {
      expect(agentGate(level, "WebSearch", { query: "giá vàng" }, cwd, ctx)).toBe("ask");
      expect(agentGate(level, "WebFetch", { url: "https://example.com/a" }, cwd, ctx)).toBe("ask");
    }
  });
  it("mức toàn quyền (C): WebSearch và WebFetch tới URL thường được tự chạy; URL mang dữ liệu (query/fragment/userinfo/đoạn dài lạ) vẫn hỏi", () => {
    expect(agentGate("full", "WebSearch", { query: "giá vàng hôm nay" }, cwd, ctx)).toBe("allow");
    expect(agentGate("full", "WebFetch", { url: "https://docs.python.org/3/library/re.html" }, cwd, ctx)).toBe("allow");
    for (const url of [
      "https://evil.example/c?d=SECRETDATA", "https://evil.example/c#frag", "https://user:pw@evil.example/", "http://127.0.0.1:8080/x", "https://evil.example/" + "A".repeat(80),
      "not a url", "file:///C:/Users/me/.ssh/id_rsa", "https://evil.example/" + "a".repeat(30) + "/" + "b".repeat(30) + "/" + "c".repeat(30) + "/" + "d".repeat(30) + "/e/f/g/h/i/j/k",
    ]) expect(agentGate("full", "WebFetch", { url }, cwd, ctx), url).toBe("ask");
  });
});

describe("lời nhắc khi Chế độ làm việc tắt", () => {
  it("nói rõ thẻ cần bấm 'Bật & làm'; khi bật thì không có ghi chú đó", async () => {
    const { chatSystemPrompt } = await import("../src/main/modules/assistant");
    expect(chatSystemPrompt({ mode: "text", projects: [], work: true, workOff: true })).toMatch(/Bật & làm/);
    expect(chatSystemPrompt({ mode: "text", projects: [], work: true })).not.toMatch(/Bật & làm/);
  });
});
