import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractActions, validateAction } from "../../src/core/actions";
import { voiceConfirmable } from "../../src/core/voice-intent";
import { agentUnsafeReasons } from "../../src/main/providers/safety";
import { chatSystemPrompt } from "../../src/main/modules/assistant";
import { CWD, FakeCodexServer, noCu, rig } from "./helpers";

/** Trợ lý chat → thao tác máy (hành động `computer`). */
const cu = (over = {}) => noCu({
  available: () => true, active: () => true,
  mcp: () => ({ claudeArgs: ["--mcp-config", '{"mcpServers":{"agent-island-cu":{}}}', "--strict-mcp-config", "--allowedTools", "mcp__agent-island-cu"], codexArgs: ["-c", 'mcp_servers.agent-island-cu.command="node"'], env: { AGENT_ISLAND_CU_TOKEN: "t" } }),
  ...over,
});
const go = { task: "mở Notepad rồi viết xin chào", cwd: CWD, cu: true, computer: true } as const;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("hành động computer", () => {
  it("chỉ nhận việc có chữ, không cho giả cờ dòng lệnh; không xác nhận bằng tiếng đệm", () => {
    expect(validateAction({ type: "computer", task: "mở Paint" })).toEqual({ type: "computer", task: "mở Paint" });
    expect(validateAction({ type: "computer", task: "  " })).toBeNull();
    expect(validateAction({ type: "computer", task: "--yolo" })).toBeNull();
    expect(extractActions('Ok nhé\n```island-action\n{"type":"computer","task":"mở Paint"}\n```').actions).toHaveLength(1);
    expect(voiceConfirmable("computer")).toBe(false);
  });
  it("lời nhắc chat chỉ mời đề xuất computer khi Điều khiển máy đã bật", () => {
    expect(chatSystemPrompt({ mode: "text", projects: [], computer: true })).toContain("computer {task}");
    expect(chatSystemPrompt({ mode: "text", projects: [] })).not.toContain("computer {task}");
  });
});

describe("phiên thao tác máy", () => {
  it("chạy được dù Chế độ làm việc TẮT; Codex chỉ đọc, tắt MCP/plugin riêng, mức suy nghĩ medium khi không chọn, đúng model đã chọn", async () => {
    const r = rig({ settings: { enabled: false }, cu: cu() });
    expect((await r.svc.start({ ...go, provider: "codex", model: "gpt-6-sol" })).ok).toBe(true);
    const a = r.spawned[0]!.args;
    expect(a.slice(0, 3)).toEqual(["app-server", "--disable", "computer_use"]);
    expect(a).toContain('mcp_servers.agent-island-cu.command="node"');
    const s = new FakeCodexServer(r.procs[0]!, { config: { mcp_servers: { "agent-island-cu": {}, cua_repl: {}, rieng: {} }, plugins: { "docs@x": { enabled: true } } } }).pump();
    const p = s.calls("thread/start")[0]!.params!;
    expect(p).toMatchObject({ sandbox: "read-only", model: "gpt-6-sol", config: { "mcp_servers.cua_repl.enabled": false, "mcp_servers.rieng.enabled": false, plugins: { "docs@x": { enabled: false } } } });
    expect(JSON.stringify(p)).not.toContain("agent-island-cu.enabled");
    expect(p.developerInstructions).toContain("trợ lý thao tác máy");
    // Chủ dự án chọn mặc định medium để không tốn token; Cài đặt › Chế độ làm việc đổi được.
    expect(s.calls("turn/start")[0]!.params).toHaveProperty("effort", "medium");
    expect(r.svc.view()).toMatchObject({ computer: true, limits: { maxSteps: 200, maxScreenshots: 150 } });
  });
  it("Claude: đối số hợp lệ", async () => {
    const r = rig({ settings: { enabled: false }, cu: cu() });
    expect((await r.svc.start({ ...go, provider: "claude" })).ok).toBe(true);
    expect(agentUnsafeReasons("claude", r.spawned[0]!.args)).toEqual([]);
  });
  it("Claude không chọn gì ⇒ sonnet, medium (kể cả giao từ chat)", async () => {
    const r = rig({ settings: { enabled: false }, cu: cu() });
    expect((await r.svc.start({ ...go, provider: "claude" })).ok).toBe(true);
    const a = r.spawned[0]!.args;
    expect(a[a.indexOf("--model") + 1]).toBe("sonnet");
    expect(a[a.indexOf("--effort") + 1]).toBe("medium");
  });
  it("Điều khiển máy tắt ⇒ không chạy", async () => {
    const r = rig({ cu: noCu() });
    expect(await r.svc.start(go)).toMatchObject({ ok: false, code: "disabled" });
    expect(r.spawned).toHaveLength(0);
  });
  it("không phải đơn trực tiếp của người dùng và chưa có phiên ⇒ không tự mở, không gọi model", async () => {
    const r = rig({ cu: cu({ active: () => false }) });
    expect(await r.svc.start(go)).toMatchObject({ ok: false, code: "cu-declined" });
    expect(r.spawned).toHaveLength(0);
  });
});
