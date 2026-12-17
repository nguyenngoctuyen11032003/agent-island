import { describe, expect, it } from "vitest";
import { detectSource, normalizeHook, summarizeTool } from "../src/adapters/hooks";
import { redact, shorten } from "../src/core/redact";
import { reduce } from "../src/core/reducer";

describe("detectSource", () => {
  it("nhận entrypoint thực tế", () => {
    expect(detectSource({ entrypoint: "claude-vscode" })).toBe("vscode");
    expect(detectSource({ entrypoint: "cli" })).toBe("cli");
    expect(detectSource({ entrypoint: "sdk-cli" })).toBe("cli");
    expect(detectSource({ entrypoint: "claude-desktop" })).toBe("desktop");
    expect(detectSource({})).toBe("unknown");
    expect(detectSource({ entrypoint: "sdk-ts" })).toBe("unknown");
  });
});

describe("normalizeHook (payload thật đã bắt được)", () => {
  const base = { session_id: "466f", cwd: "C:\\p\\demo", transcript_path: "C:\\t.jsonl" };
  it("PreToolUse Bash", () => {
    const e = normalizeHook({ v: 1, ts: 5, claudePid: 7, env: { entrypoint: "claude-vscode" }, payload: { ...base, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "echo hi" }, tool_use_id: "toolu_1" } })!;
    expect(e).toMatchObject({ type: "tool_start", toolName: "Bash", toolSummary: "echo hi", pid: 7, source: "vscode", toolUseId: "toolu_1" });
  });
  it("PostToolUse có duration_ms", () => {
    const e = normalizeHook({ v: 1, ts: 5, payload: { ...base, hook_event_name: "PostToolUse", tool_name: "Read", tool_input: { file_path: "C:\\a\\b\\c.ts" }, tool_response: { type: "text" }, duration_ms: 16, tool_use_id: "t" } })!;
    expect(e).toMatchObject({ type: "tool_end", durationMs: 16, ok: true, toolSummary: "b/c.ts" });
  });
  it("PostToolUseFailure -> ok=false", () => {
    expect(normalizeHook({ v: 1, ts: 1, payload: { ...base, hook_event_name: "PostToolUseFailure", tool_name: "Bash" } })!.ok).toBe(false);
  });
  it("bỏ qua sự kiện lạ / thiếu session_id", () => {
    expect(normalizeHook({ v: 1, ts: 1, payload: { hook_event_name: "Whatever", session_id: "x" } })).toBeNull();
    expect(normalizeHook({ v: 1, ts: 1, payload: { hook_event_name: "Stop" } })).toBeNull();
  });
  it("tắt lưu prompt", () => {
    const e = normalizeHook({ v: 1, ts: 1, payload: { ...base, hook_event_name: "UserPromptSubmit", prompt: "bí mật" } }, { storePrompt: false })!;
    expect(e.message).not.toContain("bí mật");
  });
  it("Interrupt và SubagentStart được nhận", () => {
    expect(normalizeHook({ v: 1, ts: 1, payload: { ...base, hook_event_name: "Interrupt" } })!.type).toBe("interrupt");
    expect(normalizeHook({ v: 1, ts: 1, payload: { ...base, hook_event_name: "SubagentStart", agent_id: "a", agent_type: "Explore" } })).toMatchObject({ type: "subagent_start", agentId: "a" });
  });
});

describe("redact", () => {
  it("che khóa API, token, biến môi trường nhạy cảm", () => {
    expect(redact("curl -H 'Authorization: Bearer abcdef123456789'")).not.toContain("abcdef123456789");
    expect(redact("API_KEY=supersecret node x.js")).toBe("API_KEY=*** node x.js");
    expect(redact("use sk-ant-abcdefghijk123")).toBe("use sk-***");
    expect(redact("run --password hunter2 now")).not.toContain("hunter2");
    expect(redact("git clone https://user:pass123@github.com/x")).not.toContain("pass123");
  });
  it("shorten cắt còn 80 ký tự", () => {
    expect(shorten("a".repeat(200)).length).toBe(80);
  });
  it("summarizeTool", () => {
    expect(summarizeTool("Grep", { pattern: "foo" })).toBe("foo");
  });
});

import { promptSummary } from "../src/adapters/hooks";
describe("promptSummary", () => {
  it("gọn thông báo nền và thẻ hệ thống", () => {
    expect(promptSummary("<task-notification> <task-id>x</task-id> done")).toBe("Tác vụ nền báo kết quả");
    expect(promptSummary("<system-reminder>abc</system-reminder>Sửa lỗi đăng nhập")).toBe("Sửa lỗi đăng nhập");
    expect(promptSummary("Thêm API")).toBe("Thêm API");
  });
});

describe("liên kết của bước + đếm file sửa không trùng", () => {
  const env = (payload: Record<string, unknown>) => ({ v: 1 as const, ts: 1000, payload: { session_id: "s", hook_event_name: "PreToolUse", ...payload } });
  it("Edit/Read trả đường dẫn, WebFetch che bí mật, WebSearch thành URL tìm kiếm", () => {
    expect(normalizeHook(env({ tool_name: "Edit", tool_input: { file_path: "C:\\p\\a.ts" } }))!.toolLink).toBe("C:\\p\\a.ts");
    expect(normalizeHook(env({ tool_name: "WebFetch", tool_input: { url: "https://x.io/a?api_key=SECRETVALUE123" } }))!.toolLink).not.toContain("SECRETVALUE123");
    expect(normalizeHook(env({ tool_name: "WebSearch", tool_input: { query: "a b" } }))!.toolLink).toBe("https://duckduckgo.com/?q=a%20b");
    expect(normalizeHook(env({ tool_name: "Bash", tool_input: { command: "ls" } }))!.toolLink).toBeUndefined();
    expect(normalizeHook(env({ hook_event_name: "PostToolUse", tool_name: "Edit", tool_input: { file_path: "f" } }))!.toolLink).toBeUndefined();
  });
  it("sửa cùng một file nhiều lần chỉ tính một", () => {
    let s: ReturnType<typeof reduce> | undefined;
    for (const [i, f] of ["a.ts", "a.ts", "b.ts", "a.ts"].entries()) {
      s = reduce(s, normalizeHook(env({ tool_name: "Edit", tool_use_id: `t${i}`, tool_input: { file_path: f } }))!);
    }
    expect(s!.stats.filesEdited).toBe(2);
    expect(s!.stats.toolCalls).toBe(4);
  });
});

describe("Codex", () => {
  it("gắn nguồn codex và không dùng ppid (PowerShell thoát ngay) làm pid", () => {
    const e = normalizeHook({ v: 1, agent: "codex", ts: 1, ppid: 4242, payload: { session_id: "c1", hook_event_name: "UserPromptSubmit", prompt: "hi", cwd: "C:/p" } })!;
    expect(e.source).toBe("codex");
    expect(e.pid).toBeUndefined();
    expect(normalizeHook({ v: 1, ts: 1, ppid: 4242, payload: { session_id: "c1", hook_event_name: "UserPromptSubmit", prompt: "hi" } })!.pid).toBe(4242);
  });
});

describe("normalizeHook: lỗi / thông điệp không để lộ bí mật", () => {
  const ev = (payload: Record<string, unknown>) => normalizeHook({ v: 1, ts: 1, payload: { session_id: "s", ...payload } });
  it("StopFailure: lý do lỗi chứa khóa bị che", () => {
    const e = ev({ hook_event_name: "StopFailure", reason: "Invalid API key sk-abcdefghijklmnopqrstuvwx1234", error: "x" })!;
    expect(JSON.stringify(e)).not.toContain("abcdefghijklmnopqrstuvwx1234");
  });
  it("StopFailure: lý do rất dài bị cắt", () => {
    const e = ev({ hook_event_name: "StopFailure", reason: "x".repeat(5000) })!;
    expect(e.message!.length).toBeLessThan(400);
  });
  it("Notification / PreToolUse (Bash, WebFetch): không lọt khóa", () => {
    const n = ev({ hook_event_name: "Notification", message: "dùng token=AbCdEf0123456789 để đăng nhập" })!;
    expect(JSON.stringify(n)).not.toContain("AbCdEf0123456789");
    const b = ev({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "curl -u admin:S3cr3tPass https://x" } })!;
    expect(JSON.stringify(b)).not.toContain("S3cr3tPass");
    const w = ev({ hook_event_name: "PreToolUse", tool_name: "WebFetch", tool_input: { url: "https://x/?sig=AbCdEf0123456789xyz" } })!;
    expect(JSON.stringify(w)).not.toContain("AbCdEf0123456789xyz");
  });
});
