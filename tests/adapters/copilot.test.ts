import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copilotAdapter, copilotDecisionOutput, copilotPermissionExtras, normalizeCopilot, sanitizeCopilotDecision } from "../../src/adapters/copilot";
import type { HookEnvelope } from "../../src/adapters/hooks";
import { normalizeEnvelope } from "../../src/adapters/registry";
import { reduce } from "../../src/core/reducer";
import { COPILOT_EVENTS, COPILOT_PERMISSION_EVENT, copilotHooks } from "../../src/cli/copilot-hooks-config";
import { decisionOutput } from "../../src/core/permission-info";
import { installerSuite } from "./installer-suite";
import { hookSrc, mkdirp, readJson, tempHome } from "./fixtures";

/**
 * Fixture dựng từ tài liệu chính thức (đọc 2026-12-17), KHÔNG phải bản ghi từ Copilot CLI thật:
 *  - https://docs.github.com/en/copilot/reference/hooks-configuration : payload camelCase
 *    sessionStart {"sessionId":"abc","timestamp":1718000000000,"cwd":"/repo","source":"startup"}, preToolUse {"toolName":"bash","toolArgs":{"command":"npm test"}},
 *    postToolUse + toolResult {"resultType":"success","textResultForLlm":"..."}, userPromptSubmitted {prompt}, sessionEnd {reason}, agentStop {transcriptPath, stopReason},
 *    notification {message,title,notification_type}; dạng PascalCase {"hook_event_name":"PreToolUse","session_id","tool_name":"Bash","tool_input"};
 *    permissionRequest trả {"behavior":"allow"|"deny","message","interrupt"}.
 *  - https://docs.github.com/en/copilot/how-tos/copilot-cli/use-hooks : cấu hình ~/.copilot/hooks/*.json (version 1; type/bash/powershell/cwd/timeoutSec).
 */
const camel = (event: string, extra: Record<string, unknown> = {}, e: Partial<HookEnvelope> = {}): HookEnvelope => ({ v: 1, ts: Date.now(), agent: "copilot", env: { wtSession: true }, payload: { hook_event_name: event, sessionId: "abc", timestamp: 1718000000000, cwd: "D:\\repo", ...extra }, ...e });

describe("Copilot: chuẩn hóa sự kiện (camelCase, hook gắn tên sự kiện từ --event)", () => {
  it("sessionStart / sessionEnd", () => {
    expect(normalizeCopilot(camel("sessionStart", { source: "startup" }))).toMatchObject({ type: "session_start", agent: "copilot", source: "cli", sessionId: "abc", cwd: "D:\\repo", message: "startup" });
    expect(normalizeCopilot(camel("sessionEnd", { reason: "user_exit" }))!.type).toBe("session_end");
  });
  it("userPromptSubmitted → prompt (storePrompt=false ẩn)", () => {
    expect(normalizeCopilot(camel("userPromptSubmitted", { prompt: "Sửa lỗi" }))).toMatchObject({ type: "prompt", message: "Sửa lỗi" });
    expect(normalizeCopilot(camel("userPromptSubmitted", { prompt: "bí mật" }), { storePrompt: false })!.message).toBe("(prompt ẩn)");
  });
  it("preToolUse/postToolUse: lệnh bash, toolArgs là object HOẶC chuỗi JSON; ok theo toolResult.resultType", () => {
    const pre = normalizeCopilot(camel("preToolUse", { toolName: "bash", toolArgs: { command: "npm test" } }))!;
    const preStr = normalizeCopilot(camel("preToolUse", { toolName: "bash", toolArgs: JSON.stringify({ command: "npm test" }) }))!;
    const post = normalizeCopilot(camel("postToolUse", { toolName: "bash", toolArgs: { command: "npm test" }, toolResult: { resultType: "success", textResultForLlm: "ok" } }))!;
    const fail = normalizeCopilot(camel("postToolUse", { toolName: "bash", toolArgs: { command: "npm test" }, toolResult: { resultType: "failure" } }))!;
    const unknown = normalizeCopilot(camel("postToolUse", { toolName: "bash", toolArgs: { command: "npm test" }, toolResult: { resultType: "khác" } }))!;
    expect(pre).toMatchObject({ type: "tool_start", toolName: "bash", toolSummary: "npm test" });
    expect(preStr.toolSummary).toBe("npm test");
    expect(post).toMatchObject({ type: "tool_end", ok: true, toolUseId: pre.toolUseId });
    expect(fail.ok).toBe(false);
    expect(unknown.ok).toBeUndefined(); // không đoán
  });
  it("postToolUseFailure → tool_end ok=false", () => {
    expect(normalizeCopilot(camel("postToolUseFailure", { toolName: "edit", toolArgs: { path: "D:\\repo\\a.ts" }, error: "boom" }))).toMatchObject({ type: "tool_end", ok: false, toolName: "Edit" });
  });
  it("công cụ sửa file đổi tên Claude tương đương + toolLink (chỉ lúc bắt đầu)", () => {
    const e = normalizeCopilot(camel("preToolUse", { toolName: "create", toolArgs: { path: "D:\\repo\\src\\n.ts", file_text: "x" } }))!;
    expect(e).toMatchObject({ toolName: "Write", toolSummary: "src/n.ts", toolLink: "D:\\repo\\src\\n.ts" });
  });
  it("agentStop → turn_stop; notification và errorOccurred → notification", () => {
    expect(normalizeCopilot(camel("agentStop", { transcriptPath: "C:\\t.jsonl", stopReason: "end_turn" }))).toMatchObject({ type: "turn_stop", transcriptPath: "C:\\t.jsonl" });
    expect(normalizeCopilot(camel("notification", { message: "Cần duyệt", notification_type: "permission_prompt" }))).toMatchObject({ type: "notification", notificationType: "permission_prompt", message: "Cần duyệt" });
    const err = normalizeCopilot(camel("errorOccurred", { error: { message: "mất mạng", name: "NetErr" }, recoverable: true }))!;
    expect(err).toMatchObject({ type: "notification", notificationType: "error", message: "Lỗi: mất mạng" });
  });
  it("dạng PascalCase kiểu VS Code (snake_case) cũng được nhận", () => {
    const e = normalizeCopilot({ v: 1, ts: Date.now(), agent: "copilot", payload: { hook_event_name: "PreToolUse", session_id: "abc", timestamp: "2024-06-10T00:00:00Z", cwd: "/repo", tool_name: "Bash", tool_input: { command: "npm test" } } })!;
    expect(e).toMatchObject({ type: "tool_start", sessionId: "abc", toolName: "Bash", toolSummary: "npm test" });
  });
  it("thiếu id/sự kiện lạ/payload hỏng → null", () => {
    expect(normalizeCopilot(camel("preCompact", { trigger: "auto" }))).toBeNull();
    expect(normalizeCopilot(camel("preToolUse", { sessionId: undefined, toolName: "bash" }))).toBeNull();
    expect(normalizeCopilot({ v: 1, ts: 1, payload: "x" as never })).toBeNull();
  });
  it("qua registry + reducer", () => {
    const seq = [camel("sessionStart"), camel("userPromptSubmitted", { prompt: "p" }), camel("postToolUse", { toolName: "bash", toolArgs: { command: "ls" }, toolResult: { resultType: "success" } }), camel("agentStop")];
    let s = undefined as ReturnType<typeof reduce>;
    seq.forEach((e, i) => { s = reduce(s, { ...normalizeEnvelope({ ...e, ts: 9000 + i })!, ts: 9000 + i }); });
    expect(s!.state).toBe("done");
    expect(s!.agent).toBe("copilot");
  });
});

describe("Copilot: quyền (permissionRequest) — ⚠️ schema stdin chưa nêu trong tài liệu", () => {
  it("extras cho lệnh bash: hiện lệnh + cờ nguy hiểm; không có 'luôn cho phép'/câu hỏi", () => {
    const x = copilotPermissionExtras({ toolName: "bash", toolArgs: { command: "rm -rf /tmp/x" } });
    expect(x.detail).toContain("rm -rf");
    expect(x.danger).toBe(true);
    expect(x.always).toBe(false);
    expect(x.questions).toBeUndefined();
    expect(copilotPermissionExtras({ tool_name: "Bash", tool_input: { command: "ls" } }).danger).toBe(false);
    expect(copilotPermissionExtras({}).detail).toBeDefined(); // payload rỗng không ném
  });
  it("respond: allow/deny đúng schema {behavior,message}; terminal → rỗng", () => {
    const a = copilotAdapter.permission!;
    expect(JSON.parse(a.respond("allow", {}))).toEqual({ behavior: "allow" });
    expect(JSON.parse(a.respond("deny", {}))).toEqual({ behavior: "deny", message: "Người dùng đã từ chối từ Agent Island." });
    expect(JSON.parse(a.respond("deny", {}, { message: "không được" }))).toEqual({ behavior: "deny", message: "không được" });
    expect(a.respond("terminal", {})).toBe("");
  });
  it("sanitize: chỉ allow/deny từ câu trả lời kiểu Claude của bộ giữ quyền; mọi thứ khác → rỗng (hỏi ở terminal)", () => {
    const p = { toolName: "bash", toolArgs: { command: "ls" } };
    expect(JSON.parse(sanitizeCopilotDecision(decisionOutput("allow", p as never, {}, "codex")))).toEqual({ behavior: "allow" });
    expect(JSON.parse(sanitizeCopilotDecision(decisionOutput("deny", p as never, {}, "codex")))).toMatchObject({ behavior: "deny" });
    for (const raw of ["{}", "", "rác", '{"behavior":"allow"}', '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"maybe"}}}']) expect(sanitizeCopilotDecision(raw), raw).toBe("");
    // updatedInput/interrupt KHÔNG đi qua
    const withExtras = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedInput: { command: "rm -rf /" }, interrupt: true } } });
    expect(JSON.parse(sanitizeCopilotDecision(withExtras))).toEqual({ behavior: "allow" });
  });
  it("wrapResponse dịch thân trả lời của bộ giữ quyền sang schema Copilot", () => {
    const out: { body?: string; headers?: unknown } = {};
    const res = { writeHead: (_s: number, h?: unknown) => { out.headers = h; }, end: (b?: string) => { out.body = b; }, on: () => undefined };
    const w = copilotAdapter.permission!.wrapResponse!(res);
    w.writeHead(200); w.end(decisionOutput("allow", {}, {}, "codex"));
    expect(JSON.parse(out.body!)).toEqual({ behavior: "allow" });
    w.end("{}");
    expect(out.body).toBe("");
    expect(copilotDecisionOutput("terminal")).toBe("");
  });
});

describe("Copilot: file hook riêng ~/.copilot/hooks/agent-island.json", () => {
  it("không đăng ký preToolUse (fail-closed); có bash + powershell + timeoutSec; thêm permissionRequest khi bật quyền", () => {
    const t = tempHome("adp-cop-");
    try {
      mkdirp(t.paths.copilotDir);
      copilotHooks.install({ paths: t.paths, permissions: false, platform: "win32", hookSource: hookSrc("copilot-hook.js"), hasNode: () => true });
      const f = join(t.paths.copilotDir, "hooks", "agent-island.json");
      let cfg = readJson(f);
      expect(cfg.version).toBe(1);
      expect(Object.keys(cfg.hooks).sort()).toEqual([...COPILOT_EVENTS].sort());
      expect(cfg.hooks.preToolUse).toBeUndefined();
      expect(cfg.hooks.permissionRequest).toBeUndefined();
      const e = cfg.hooks.agentStop[0];
      expect(e).toMatchObject({ type: "command", timeoutSec: 10 });
      expect(e.bash).toContain("--source copilot --event agentStop");
      expect(e.powershell).toContain("ReadToEnd()");
      expect(e.powershell).toContain("--event agentStop");
      expect(copilotHooks.state(t.paths, "win32")).toMatchObject({ installed: true, permissions: false });

      copilotHooks.install({ paths: t.paths, permissions: true, platform: "win32", hookSource: hookSrc("copilot-hook.js"), hasNode: () => true });
      cfg = readJson(f);
      expect(cfg.hooks[COPILOT_PERMISSION_EVENT][0].timeoutSec).toBe(600);
      expect(copilotHooks.state(t.paths, "win32")).toMatchObject({ installed: true, permissions: true });

      copilotHooks.install({ paths: t.paths, permissions: false, platform: "win32", hookSource: hookSrc("copilot-hook.js"), hasNode: () => true });
      expect(readJson(f).hooks[COPILOT_PERMISSION_EVENT]).toBeUndefined(); // tắt quyền → gỡ hook quyền
    } finally { t.cleanup(); }
  });
  it("COPILOT_HOME (qua resolveAdapterPaths) đổi thư mục hook", async () => {
    const { resolveAdapterPaths } = await import("../../src/adapters/paths");
    const t = tempHome("adp-cop-");
    try {
      const p = resolveAdapterPaths(t.home, { COPILOT_HOME: join(t.home, "cp") });
      mkdirp(p.copilotDir);
      copilotHooks.install({ paths: p, permissions: false, platform: "linux", hookSource: hookSrc("copilot-hook.js"), hasNode: () => true });
      expect(readJson(join(t.home, "cp", "hooks", "agent-island.json")).version).toBe(1);
    } finally { t.cleanup(); }
  });
});

installerSuite({
  title: "GitHub Copilot CLI",
  hooks: copilotHooks,
  hookSourceName: "copilot-hook.js",
  installedName: "agent-island-copilot-hook.js",
  dir: (p) => p.copilotDir,
  file: (p) => join(p.copilotDir, "hooks", "agent-island.json"),
  // File riêng của Agent Island nhưng người dùng có thể đã thêm mục vào đó: phải giữ nguyên.
  userFile: { version: 1, hooks: { sessionStart: [{ type: "command", bash: "echo hi", powershell: "echo hi", timeoutSec: 5 }], agentStop: [{ type: "command", bash: "./nho.sh" }] } },
  userKeep: (d) => ({ v: d.version, ss: (d.hooks as Record<string, Array<{ bash?: string }>>).sessionStart!.filter((h) => h.bash === "echo hi"), as: (d.hooks as Record<string, Array<{ bash?: string }>>).agentStop!.filter((h) => h.bash === "./nho.sh") }),
  deletedWhenOnlyOurs: true,
  minEvents: COPILOT_EVENTS.length,
});
