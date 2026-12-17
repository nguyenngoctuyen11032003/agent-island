import { describe, expect, it } from "vitest";
import {
  codexDecisionOutput, codexOrigin, codexPermissionExtras, codexToolCommand, normalizeCodex, sanitizeCodexDecision,
} from "../../src/adapters/codex";
import type { HookEnvelope } from "../../src/adapters/hooks";

// Trường bắt buộc theo schema nhúng của codex-cli 0.166.0.
const base = { session_id: "019a-abc", cwd: "D:\\work\\shop", transcript_path: "C:\\Users\\u\\.codex\\sessions\\2026\\12\\16\\rollout-x.jsonl", model: "gpt-5-codex", permission_mode: "default", turn_id: "t-1" };
const env = (payload: Record<string, unknown>, extra: Partial<HookEnvelope> = {}): HookEnvelope => ({ v: 1, ts: 1000, agent: "codex", ppid: 4242, env: { termProgram: undefined, wtSession: true, vscode: false }, payload: { ...base, ...payload }, ...extra });

describe("normalizeCodex", () => {
  it("SessionStart → session_start, nguồn codex, KHÔNG lấy ppid làm pid (PowerShell thoát ngay)", () => {
    const e = normalizeCodex(env({ hook_event_name: "SessionStart", source: "startup" }))!;
    expect(e).toMatchObject({ type: "session_start", source: "codex", sessionId: "019a-abc", cwd: "D:\\work\\shop", message: "startup" });
    expect(e.pid).toBeUndefined();
    expect(e.transcriptPath).toContain("rollout-x.jsonl");
  });

  it("UserPromptSubmit: tóm tắt prompt; tắt lưu prompt thì ẩn", () => {
    expect(normalizeCodex(env({ hook_event_name: "UserPromptSubmit", prompt: "Sửa lỗi giỏ hàng" }))!.message).toBe("Sửa lỗi giỏ hàng");
    expect(normalizeCodex(env({ hook_event_name: "UserPromptSubmit", prompt: "bí mật" }), { storePrompt: false })!.message).toBe("(prompt ẩn)");
  });

  it("PreToolUse shell (mảng argv kiểu Codex) → lệnh thật, đã che bí mật", () => {
    const e = normalizeCodex(env({ hook_event_name: "PreToolUse", tool_name: "shell", tool_use_id: "c1", tool_input: { command: ["powershell.exe", "-Command", "npm test -- --token=sk-abcdefghijklmnopqrstuvwxyz123456"] } }))!;
    expect(e).toMatchObject({ type: "tool_start", toolName: "shell", toolUseId: "c1" });
    expect(e.toolSummary).toContain("npm test");
    expect(e.toolSummary).not.toContain("sk-abcdefghijklmnopqrstuvwxyz123456");
  });

  it("apply_patch → danh sách file, link file đầu (tuyệt đối)", () => {
    const patch = "*** Begin Patch\n*** Update File: D:\\work\\shop\\src\\cart.ts\n@@\n-a\n+b\n*** Add File: src/new.ts\n+x\n*** End Patch";
    const e = normalizeCodex(env({ hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_use_id: "c2", tool_input: { command: patch } }))!;
    expect(e.toolSummary).toBe("src/cart.ts, src/new.ts");
    expect(e.toolLink).toBe("D:\\work\\shop\\src\\cart.ts");
  });

  it("PostToolUse: ok/false theo tool_response; Stop/SessionEnd", () => {
    expect(normalizeCodex(env({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "c1", tool_input: { command: "ls" }, tool_response: { exit_code: 1 } }))!).toMatchObject({ type: "tool_end", ok: false });
    expect(normalizeCodex(env({ hook_event_name: "PostToolUse", tool_name: "Bash", tool_use_id: "c1", tool_input: { command: "ls" }, tool_response: { exit_code: 0 } }))!).toMatchObject({ type: "tool_end", ok: true });
    expect(normalizeCodex(env({ hook_event_name: "Stop", last_assistant_message: "Xong", stop_hook_active: false }))!).toMatchObject({ type: "turn_stop", message: "Xong" });
    expect(normalizeCodex(env({ hook_event_name: "SessionEnd", reason: "other" }))!.type).toBe("session_end");
  });

  it("PermissionRequest và sự kiện lạ không thành sự kiện timeline; thiếu session_id → null", () => {
    expect(normalizeCodex(env({ hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: {} }))).toBeNull();
    expect(normalizeCodex(env({ hook_event_name: "PreCompact" }))).toBeNull();
    expect(normalizeCodex(env({ hook_event_name: "Stop", session_id: "" }))).toBeNull();
  });

  it("nguồn: originator của rollout + môi trường → host (VS Code để focus đúng cửa sổ)", () => {
    const e = normalizeCodex(env({ hook_event_name: "SessionStart", source: "startup" }), {}, "codex_vscode")!;
    expect(e.host).toMatchObject({ entrypoint: "codex-vscode", vscode: true });
  });
});

describe("codexOrigin", () => {
  it.each([
    ["codex_vscode", undefined, "vscode"],
    ["codex_cli_rs", undefined, "cli"],
    ["codex_exec", undefined, "exec"],
    ["Codex Desktop", undefined, "app"],
    ["codex_app", undefined, "app"],
    [undefined, { vscode: true }, "vscode"],
    [undefined, { wtSession: true }, "cli"],
    [undefined, {}, "unknown"],
  ] as const)("%s / %j → %s", (o, e, want) => expect(codexOrigin(o, e)).toBe(want));
});

describe("codexToolCommand", () => {
  it("chuỗi, argv bash -lc, argv powershell -Command, cmd", () => {
    expect(codexToolCommand({ command: "git status" })).toBe("git status");
    expect(codexToolCommand({ command: ["bash", "-lc", "rm -rf build"] })).toBe("rm -rf build");
    expect(codexToolCommand({ command: ["pwsh", "-NoProfile", "-Command", "Remove-Item x -Recurse"] })).toBe("Remove-Item x -Recurse");
    expect(codexToolCommand({ command: ["git", "push", "--force"] })).toBe("git push --force");
    expect(codexToolCommand({ cmd: "ls" })).toBe("ls");
    expect(codexToolCommand({})).toBeUndefined();
  });
});

describe("duyệt quyền Codex", () => {
  it("lệnh nguy hiểm vẫn bị đánh dấu (giữ nút theo core/danger.ts), không bao giờ 'luôn cho phép'", () => {
    const x = codexPermissionExtras({ ...base, hook_event_name: "PermissionRequest", tool_name: "shell", tool_input: { command: ["bash", "-lc", "rm -rf /"] }, permission_suggestions: [{}] });
    expect(x.danger).toBe(true);
    expect(x.always).toBe(false);
    expect(x.detail).toBe("rm -rf /");
  });
  it("apply_patch → diff +/- và tên file", () => {
    const x = codexPermissionExtras({ ...base, hook_event_name: "PermissionRequest", tool_name: "apply_patch", tool_input: { command: "*** Begin Patch\n*** Update File: a.ts\n@@\n-old\n+new\n context\n*** End Patch" } });
    expect(x.detail).toBe("a.ts");
    expect(x.diff).toEqual([{ kind: "-", text: "old" }, { kind: "+", text: "new" }, { kind: " ", text: "context" }]);
    expect([x.added, x.removed]).toEqual([1, 1]);
  });
  it("câu hỏi (AskUserQuestion) Codex không trả lời được → không có questions", () => {
    expect(codexPermissionExtras({ ...base, tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "?", options: [{ label: "a" }] }] } }).questions).toBeUndefined();
  });

  it("định dạng trả lời đúng schema Codex: chỉ allow/deny (+message), terminal = không in gì", () => {
    expect(JSON.parse(codexDecisionOutput("allow"))).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
    expect(JSON.parse(codexDecisionOutput("deny"))).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "Người dùng đã từ chối từ Agent Island." } } });
    expect(codexDecisionOutput("terminal")).toBe("");
  });

  it("lọc trả lời của app: bỏ updatedPermissions/updatedInput/interrupt (Codex fail closed), rác → rỗng", () => {
    const claudeStyle = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedPermissions: [{}], updatedInput: { a: 1 }, interrupt: true } } });
    expect(JSON.parse(sanitizeCodexDecision(claudeStyle))).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
    expect(sanitizeCodexDecision("{}")).toBe("");
    expect(sanitizeCodexDecision("không phải json")).toBe("");
    expect(sanitizeCodexDecision(JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "ask" } } }))).toBe("");
    expect(sanitizeCodexDecision(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", decision: { behavior: "allow" } } }))).toBe("");
  });
});

describe("codex: bí mật không lọt ra UI", () => {
  const PEM = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7\nVJTUt9Us8cKjMzEfYyjiWA4R4/M2bS1GB4t7NXp98C3SC6dVMvDuictGeurT8jNb\n-----END PRIVATE KEY-----";
  it("apply_patch thêm file khóa PEM: diff che cả khối", () => {
    const patch = ["*** Begin Patch", "*** Add File: C:\\k\\id.pem", ...PEM.split("\n").map((l) => "+" + l), "*** End Patch"].join("\n");
    const x = codexPermissionExtras({ tool_name: "apply_patch", tool_input: { command: ["apply_patch", patch] } });
    expect(JSON.stringify(x)).not.toContain("VJTUt9Us8cKjMzEf");
    expect(JSON.stringify(x)).not.toContain("MIIEvQIBADANBgkq");
  });
  it("shell có mật khẩu dạng curl -u: detail bị che", () => {
    const x = codexPermissionExtras({ tool_name: "shell", tool_input: { command: ["bash", "-lc", "curl -u admin:S3cr3tPass https://x"] } });
    expect(JSON.stringify(x)).not.toContain("S3cr3tPass");
  });
});
