import { describe, expect, it, vi } from "vitest";
import { claudeTestPayloads, runClaudeTest, type ClaudeTestDeps } from "../../src/main/features/onb";
import { ONB_CHANNELS } from "../../src/core/m7-types";
import { createOnbApi, type OnbTransport } from "../../src/renderer/onboarding/onbApi";

function deps(over: Partial<ClaudeTestDeps> = {}): { d: ClaudeTestDeps; ran: Array<Record<string, unknown>>; later: Array<() => void> } {
  const ran: Array<Record<string, unknown>> = [];
  const later: Array<() => void> = [];
  const d: ClaudeTestDeps = {
    hookJs: "C:/x/hook.js", dataDir: "C:/x", lang: "vi", endAfterMs: 5,
    hasHookFile: () => true, hookConfigured: () => true, hasNode: () => true,
    run: async (_h, p) => { ran.push(p); return 0; },
    readSpool: () => "", later: (fn) => { later.push(fn); }, newId: () => "ab12cd34", ...over,
  };
  return { d, ran, later };
}

describe("Thử ngay cho hook Claude Code (onb:tryClaudeHook)", () => {
  it("kênh được khai báo trong ONB_CHANNELS", () => expect(ONB_CHANNELS).toContain("tryClaudeHook"));

  it("payload đúng tên trường thật của Claude Code, cùng một session_id riêng, đủ vòng đời", () => {
    const p = claudeTestPayloads("agent-island-test-1", "C:/x/claude-test", "en");
    expect(p.map((x) => x.hook_event_name)).toEqual(["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Stop"]);
    expect(new Set(p.map((x) => x.session_id))).toEqual(new Set(["agent-island-test-1"]));
    expect(p.every((x) => x.cwd === "C:/x/claude-test")).toBe(true);
    expect(String(p[1]!.prompt)).toContain("connection test");
    expect(String(claudeTestPayloads("a", "c", "vi")[1]!.prompt)).toContain("thử kết nối");
  });

  it("chạy hook THẬT với cả năm sự kiện rồi hẹn đóng phiên giả (SessionEnd)", async () => {
    const { d, ran, later } = deps();
    const r = await runClaudeTest(d);
    expect(r).toEqual({ ok: true, sessionId: "agent-island-test-ab12cd34" });
    expect(ran).toHaveLength(5);
    expect(later).toHaveLength(1);
    later[0]!();
    await Promise.resolve();
    expect(ran.at(-1)).toMatchObject({ hook_event_name: "SessionEnd", session_id: "agent-island-test-ab12cd34" });
  });

  it("chưa cài hook (thiếu tệp hoặc thiếu cấu hình): lỗi rõ ràng, KHÔNG chạy gì", async () => {
    for (const over of [{ hasHookFile: () => false }, { hookConfigured: () => false }]) {
      const { d, ran } = deps(over);
      const r = await runClaudeTest(d);
      expect(r).toMatchObject({ ok: false, error: "not-installed" });
      expect((r as { message: string }).message).toContain("Cài hook");
      expect(ran).toHaveLength(0);
    }
  });

  it("thiếu Node.js; hook thoát lỗi; sự kiện bị ghi vào spool (island không nhận) — mỗi trường hợp một thông điệp riêng, hai ngôn ngữ", async () => {
    expect(await runClaudeTest(deps({ hasNode: () => false }).d)).toMatchObject({ ok: false, error: "node-missing" });
    expect(await runClaudeTest(deps({ run: async () => 1 }).d)).toMatchObject({ ok: false, error: "hook-failed" });
    const spooled = await runClaudeTest(deps({ readSpool: () => '{"payload":{"session_id":"agent-island-test-ab12cd34"}}' }).d);
    expect(spooled).toMatchObject({ ok: false, error: "not-delivered" });
    const en = await runClaudeTest(deps({ lang: "en", hasNode: () => false }).d);
    expect((en as { message: string }).message).toMatch(/Node\.js/);
  });

  it("phiên giả không được đóng khi gửi hỏng (không hẹn SessionEnd vô ích)", async () => {
    const { d, later } = deps({ readSpool: () => "agent-island-test-ab12cd34" });
    await runClaudeTest(d);
    expect(later).toHaveLength(0);
  });
});

describe("OnbApi.tryClaudeHook", () => {
  const fake = (reply: unknown): OnbTransport => ({ has: () => true, call: vi.fn(async () => reply), raw: vi.fn(async () => undefined) });
  it("{ok:true} → xong; {ok:false, message} → ném đúng thông điệp", async () => {
    await expect(createOnbApi(fake({ ok: true })).tryClaudeHook()).resolves.toBeUndefined();
    await expect(createOnbApi(fake({ ok: false, error: "not-installed", message: "Chưa cài hook" })).tryClaudeHook()).rejects.toThrow("Chưa cài hook");
  });
});

describe("module thử: mỗi lần thử chỉ một mục trên island", () => {
  it("bấm thử loại khác thì mục thử trước đó bị gỡ (không xếp hàng che nhau)", async () => {
    const { createTrialModule } = await import("../../src/main/features/onb");
    const emitted: string[] = [], removed: string[] = [];
    const t = createTrialModule();
    await t.mod.start({ emit: (a: { key: string }) => emitted.push(a.key), remove: (k: string) => removed.push(k) } as never);
    t.emit("meeting", "vi", 1000);
    t.emit("music", "vi", 2000);
    expect(emitted).toEqual(["try:meeting", "try:music"]);
    expect(removed).toEqual(["try:meeting"]);
    t.emit("music", "vi", 3000); // cùng loại: thay thế, không gỡ ai
    expect(removed).toEqual(["try:meeting"]);
    t.mod.stop();
  });
});
