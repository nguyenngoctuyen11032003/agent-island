import { describe, expect, it } from "vitest";
import { normalizeCodex, codexPermissionExtras, codexDecisionOutput } from "../../src/adapters/codex";
import { normalizeHook, type HookEnvelope } from "../../src/adapters/hooks";
import { adapterFor, listAdapters, normalizeEnvelope, registerAdapter } from "../../src/adapters/registry";
import { wrapResponseWith, type AgentAdapter } from "../../src/adapters/agent-adapter";
import { AGENT_IDS } from "../../src/core/agent-types";
import { decisionOutput, permissionExtras } from "../../src/core/permission-info";
import { codexResponse } from "../../src/main/integrate";

const base = { session_id: "s1", cwd: "D:\\w\\demo", transcript_path: "D:\\t.jsonl" };
const claudeEnv = (payload: Record<string, unknown>, extra: Partial<HookEnvelope> = {}): HookEnvelope => ({ v: 1, ts: 1000, claudePid: 7, env: { entrypoint: "cli" }, payload: { ...base, ...payload }, ...extra });

describe("registry", () => {
  it("mọi AgentId đều có adapter, đúng thứ tự AGENT_IDS", () => {
    expect(listAdapters().map((a) => a.id)).toEqual([...AGENT_IDS]);
    for (const id of AGENT_IDS) expect(adapterFor(id)?.id).toBe(id);
  });

  it("id lạ → undefined/null, không ném", () => {
    expect(adapterFor("zzz")).toBeUndefined();
    expect(adapterFor(undefined)).toBeUndefined();
    expect(adapterFor({})).toBeUndefined();
    const e = claudeEnv({ hook_event_name: "Stop" });
    expect(normalizeEnvelope({ ...e, agent: "zzz" as never })).toBeNull();
    expect(normalizeEnvelope({ ...e, agent: null as never })).toBeNull();
    expect(normalizeEnvelope(null as never)).toBeNull();
    expect(normalizeEnvelope({ v: 1, ts: 1, agent: "gemini", payload: null as never })).toBeNull();
  });

  it("adapter ném lỗi bất ngờ → null (một sự kiện hỏng không làm sập đường nhận)", () => {
    const boom: AgentAdapter = { ...adapterFor("aider")!, normalize: () => { throw new Error("x"); } };
    const old = adapterFor("aider")!;
    registerAdapter(boom);
    try { expect(normalizeEnvelope({ v: 1, ts: 1, agent: "aider", payload: {} })).toBeNull(); } finally { registerAdapter(old); }
  });

  it("registerAdapter từ chối id không thuộc AGENT_IDS", () => {
    expect(() => registerAdapter({ ...adapterFor("aider")!, id: "nope" as never })).toThrow();
  });

  it("process/none: normalize trả null và caps nói rõ mức + hạn chế", () => {
    for (const id of ["opencode", "aider"] as const) {
      const a = adapterFor(id)!;
      expect(a.normalize({ v: 1, ts: 1, agent: id, payload: { ...base, hook_event_name: "Stop" } })).toBeNull();
      expect(a.caps).toMatchObject({ level: "process", permissions: false, install: false, limitation: "adapters.limit_process" });
      expect(a.hooks).toBeUndefined();
    }
  });

  it("caps.install ⇔ có hooks; caps.permissions ⇔ có permission; mọi adapter có docsUrl https", () => {
    for (const a of listAdapters()) {
      expect(!!a.hooks, a.id).toBe(a.caps.install);
      expect(!!a.permission, a.id).toBe(a.caps.permissions);
      expect(a.docsUrl, a.id).toMatch(/^https:\/\//);
      expect(a.name.length).toBeGreaterThan(2);
    }
  });
});

describe("Claude: adapter mỏng, KHÔNG đổi hành vi", () => {
  const payloads: Record<string, unknown>[] = [
    { hook_event_name: "SessionStart", source: "startup" },
    { hook_event_name: "UserPromptSubmit", prompt: "Sửa lỗi đăng nhập" },
    { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "npm test" }, tool_use_id: "t1" },
    { hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: "C:\\a\\b.ts" }, tool_response: {}, duration_ms: 3, tool_use_id: "t2" },
    { hook_event_name: "PostToolUseFailure", tool_name: "Bash" },
    { hook_event_name: "Notification", notification_type: "permission_prompt", message: "cần quyền" },
    { hook_event_name: "Stop", last_assistant_message: "Xong." },
    { hook_event_name: "SubagentStart", agent_id: "a", agent_type: "Explore" },
    { hook_event_name: "SessionEnd" },
    { hook_event_name: "Lạ" },
  ];
  it("normalizeEnvelope (mặc định claude) = normalizeHook + agent:'claude'", () => {
    for (const p of payloads) {
      const env = claudeEnv(p);
      const direct = normalizeHook(env, { storePrompt: true });
      const via = normalizeEnvelope(env, { storePrompt: true });
      if (direct === null) { expect(via).toBeNull(); continue; }
      expect(via).toEqual({ ...direct, agent: "claude" });
    }
  });
  it("storePrompt=false được tôn trọng", () => {
    const e = normalizeEnvelope(claudeEnv({ hook_event_name: "UserPromptSubmit", prompt: "bí mật" }), { storePrompt: false })!;
    expect(e.message).not.toContain("bí mật");
  });
  it("quyền: extras/respond đúng hàm cũ", () => {
    const a = adapterFor("claude")!.permission!;
    const p = { tool_name: "Bash", tool_input: { command: "rm -rf /" }, permission_suggestions: [{ type: "addRules" }] };
    expect(a.extras(p)).toEqual(permissionExtras(p));
    expect(a.respond("allow", p, { always: true })).toBe(decisionOutput("allow", p, { always: true }, "claude"));
    expect(a.respond("deny", p)).toBe(decisionOutput("deny", p, {}, "claude"));
    expect(a.respond("terminal", p)).toBe("{}");
    expect(a.wrapResponse).toBeUndefined();
  });
});

describe("Codex: adapter mỏng, KHÔNG đổi hành vi", () => {
  const cenv = (payload: Record<string, unknown>): HookEnvelope => ({ v: 1, ts: 2000, agent: "codex", env: { wtSession: true }, payload: { ...base, ...payload } });
  it("normalizeEnvelope(codex) = normalizeCodex + agent:'codex', originator qua resolveOriginator", () => {
    for (const p of [
      { hook_event_name: "SessionStart", source: "startup" },
      { hook_event_name: "PreToolUse", tool_name: "shell", tool_input: { command: ["bash", "-lc", "npm test"] }, tool_use_id: "x" },
      { hook_event_name: "PostToolUse", tool_name: "apply_patch", tool_input: {}, tool_response: { exit_code: 1 } },
      { hook_event_name: "Stop" },
    ]) {
      const env = cenv(p);
      const direct = normalizeCodex(env, { storePrompt: true }, "codex_vscode")!;
      const via = normalizeEnvelope(env, { storePrompt: true, resolveOriginator: (tp) => (tp === base.transcript_path ? "codex_vscode" : undefined) })!;
      expect(via).toEqual({ ...direct, agent: "codex" });
      expect(via.source).toBe("codex");
      expect(via.host?.entrypoint).toBe("codex-vscode");
    }
  });
  it("quyền: extras/respond đúng hàm cũ; wrapResponse hành xử như codexResponse", () => {
    const a = adapterFor("codex")!.permission!;
    const p = { tool_name: "shell", tool_input: { command: "ls" } };
    expect(a.extras(p)).toEqual(codexPermissionExtras(p));
    expect(a.respond("allow", p)).toBe(codexDecisionOutput("allow"));
    expect(a.respond("deny", p, { message: "không" })).toBe(codexDecisionOutput("deny", "không"));
    expect(a.respond("terminal", p)).toBe("");

    const run = (wrap: <T extends ReturnType<typeof fake>>(r: T) => T, body: string) => { const r = fake(); const w = wrap(r); w.writeHead(200, { "content-type": "application/json" }); w.end(body); return r.out; };
    function fake() { const out: { status?: number; headers?: unknown; body?: string } = {}; return { out, writeHead(s: number, h?: unknown) { out.status = s; out.headers = h; }, end(b?: string) { out.body = b; }, on() {} }; }
    const claudeAllow = decisionOutput("allow", p, {}, "codex");
    const claudeDeny = decisionOutput("deny", p, {}, "codex");
    for (const body of [claudeAllow, claudeDeny, "{}", "rác", ""]) {
      expect(run((r) => a.wrapResponse!(r), body)).toEqual(run((r) => codexResponse(r), body));
    }
  });
  it("mức dùng Codex đọc từ rollout (usage.read nhận paths, không đọc ~ thật)", () => {
    const u = adapterFor("codex")!.usage!;
    expect(u.source).toBe("rollout");
    expect(u.read!({ codexDir: "/không/tồn/tại" } as never)).toBeNull();
    expect(adapterFor("claude")!.usage).toEqual({ source: "statusline" });
  });
});

describe("wrapResponseWith", () => {
  it("giữ trạng thái kết nối đọc mới mỗi lần và dịch thân; rỗng → text/plain", () => {
    const state = { destroyed: false };
    const calls: unknown[] = [];
    const res = { get destroyed() { return state.destroyed; }, writeHead: (...a: unknown[]) => calls.push(a), end: (...a: unknown[]) => calls.push(a), on: () => undefined };
    const w = wrapResponseWith(res, (b) => (b === "x" ? "y" : ""));
    expect(w.destroyed).toBe(false);
    state.destroyed = true;
    expect(w.destroyed).toBe(true);
    w.writeHead(200); w.end("x");
    expect(calls).toEqual([[200, { "content-type": "application/json" }], ["y"]]);
    calls.length = 0;
    w.writeHead(200); w.end("{}");
    expect(calls).toEqual([[200, { "content-type": "text/plain" }], [""]]);
  });
});
