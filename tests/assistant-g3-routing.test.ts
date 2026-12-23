import { describe, expect, it } from "vitest";
import type { IslandAction } from "../src/core/actions";
import { claudeAgentArgs } from "../src/core/agent-mode-args";
import { ChatController } from "../src/main/chat-controller";
import { ChatStore } from "../src/main/chat-store";
import { claudeArgs } from "../src/main/providers/claude-cli";
import { claudeEffortFor, resolveWorkModel } from "../src/main/providers/models";
import { classify, pickAuto } from "../src/renderer/assistant/auto-model";
import type { ModelInfo, ProviderStatus } from "../src/core/provider-types";

/** G3 C-F1: model tự động chỉ dành cho chat văn bản; việc `work`/`computer` không bị đẩy xuống Haiku vì câu ngắn. */
function make(actions: IslandAction[]) {
  const store = new ChatStore();
  const ran: Array<{ a: IslandAction; from?: { convId?: string; provider?: string; model?: string } }> = [];
  const c = new ChatController({
    store, projects: () => [], emit: () => undefined, preview: () => undefined, emitStream: () => undefined, streamThrottleMs: 1,
    autoAct: () => true,
    runAction: async (a, from) => { ran.push({ a, from }); return { ok: true, message: "Đang làm" }; },
    converse: async (x) => ({ text: "Làm ngay.", actions, tokens: 1, provider: "claude", model: x.model ?? "haiku" }),
  });
  const done = () => new Promise<void>((r) => { const t = setInterval(() => { if (!c.busy) { clearInterval(t); r(); } }, 2); });
  const settle = () => new Promise((r) => setTimeout(r, 15));
  return { c, store, ran, done, settle };
}
const work: IslandAction = { type: "work", task: "tạo báo cáo" };

describe("model của việc work/computer không do auto-model quyết", () => {
  it("auto chọn Haiku (câu ngắn) → việc work chạy KHÔNG kèm model (để CLI/cài đặt quyết), nhưng giữ provider", async () => {
    const t = make([work, { type: "computer", task: "mở Paint" }]);
    const r = t.c.send(null, "tạo báo cáo rồi mở Paint", "text", { model: "haiku", provider: "claude", auto: true }) as { convId: string };
    await t.done(); await t.settle();
    expect(t.ran).toHaveLength(2);
    for (const x of t.ran) { expect(x.from?.provider).toBe("claude"); expect(x.from?.model).toBeUndefined(); expect(x.from?.convId).toBe(r.convId); }
    // lựa chọn của auto không được nhớ làm model của hội thoại
    expect(t.store.get(r.convId)!.model).toBeUndefined();
    // nhưng tin vẫn ghi model đã trả lời để hiển thị
    expect(t.store.get(r.convId)!.messages[1]!.model).toBe("haiku");
  });
  it("người dùng CHỌN TAY model → việc work dùng đúng model đó", async () => {
    const t = make([work]);
    t.c.send(null, "tạo báo cáo", "text", { model: "opus", provider: "claude" });
    await t.done(); await t.settle();
    expect(t.ran[0]!.from?.model).toBe("opus");
  });
  it("không gửi tùy chọn nào → không ép model cho việc work", async () => {
    const t = make([work]);
    t.c.send(null, "tạo báo cáo", "text");
    await t.done(); await t.settle();
    expect(t.ran[0]!.from?.model).toBeUndefined();
  });
  it("sanitize: auto chỉ nhận boolean", () => {
    const t = make([]);
    const r = t.c.send(null, "x", "text", { auto: "yes" });
    expect(r).toMatchObject({ ok: true });
  });
});

describe("effort hợp lệ theo model", () => {
  it("Haiku không nhận --effort ở chat, live, và Chế độ làm việc", () => {
    expect(claudeEffortFor("haiku", "high")).toBeUndefined();
    expect(claudeEffortFor("claude-haiku-5-5", "max")).toBeUndefined();
    expect(claudeEffortFor("sonnet", "high")).toBe("high");
    expect(claudeEffortFor("", "high")).toBe("high");
    expect(claudeEffortFor("opus", "bogus")).toBeUndefined();
    expect(claudeArgs({ model: "haiku", effort: "high", system: "s", web: false })).not.toContain("--effort");
    expect(claudeArgs({ model: "sonnet", effort: "high", system: "s", web: false })).toContain("--effort");
    const a = claudeAgentArgs({ level: "ask", model: "haiku", effort: "high", system: "s", userConfig: true, userMcp: false });
    expect(a).not.toContain("--effort");
    expect(claudeAgentArgs({ level: "ask", model: "opus", effort: "high", system: "s", userConfig: true, userMcp: false })).toContain("--effort");
  });
  it("resolveWorkModel: '' = CLI mặc định; 'deep' = tầng sâu của provider; id tự đặt giữ nguyên", () => {
    expect(resolveWorkModel("claude", "")).toBe("");
    expect(resolveWorkModel("claude", "deep")).toBe("opus");
    expect(resolveWorkModel("codex", "deep")).toBe("");
    expect(resolveWorkModel("claude", "sonnet")).toBe("sonnet");
    expect(resolveWorkModel("claude", "bad id!")).toBe("");
  });
});

const M: ModelInfo[] = [
  { id: "c-fast", provider: "claude", label: "F", tier: "fast" }, { id: "c-bal", provider: "claude", label: "B", tier: "balanced" }, { id: "c-deep", provider: "claude", label: "D", tier: "deep" },
];
const ready: ProviderStatus[] = [{ id: "claude", installed: true, loggedIn: true }];
describe("auto-model nhận ra việc giao (không chỉ theo độ dài)", () => {
  it("câu NGẮN nhưng là việc giao → không xuống tầng nhanh", () => {
    for (const q of ["tạo file báo cáo trên Desktop", "sửa lỗi build giúp mình", "cài giúp mình Node", "tóm tắt file PDF này", "tìm tệp hợp đồng", "organize my Downloads folder", "fix the failing test"]) {
      expect(classify(q), q).not.toBe("short");
      expect(pickAuto({ text: q, models: M, providers: ready }).tier, q).not.toBe("fast");
    }
    expect(classify("tạo file báo cáo trên Desktop")).toBe("task");
  });
  it("câu hỏi ngắn thường vẫn nhanh; code/phân tích vẫn sâu", () => {
    expect(classify("mấy giờ rồi?")).toBe("short");
    expect(classify("thủ đô nước Pháp là gì")).toBe("short");
    expect(classify("Phân tích ưu nhược điểm của Rust")).toBe("analysis");
    expect(classify("```ts\nconst a = 1\n```")).toBe("code");
  });
});
