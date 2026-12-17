import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { geminiAdapter, normalizeGemini } from "../../src/adapters/gemini";
import { normalizeEnvelope } from "../../src/adapters/registry";
import type { HookEnvelope } from "../../src/adapters/hooks";
import { reduce } from "../../src/core/reducer";
import { GEMINI_EVENTS, geminiHookCommand, geminiHooks } from "../../src/cli/gemini-hooks-config";
import { join } from "node:path";
import { installerSuite } from "./installer-suite";
import { mkdirp, readJson, tempHome, write, hookSrc } from "./fixtures";

/**
 * Fixture dựng từ LƯỢC ĐỒ trong tài liệu chính thức (đọc 2026-12-17), KHÔNG phải bản ghi từ Gemini CLI thật:
 *  - https://geminicli.com/docs/hooks/reference/ : base { session_id, transcript_path, cwd, hook_event_name, timestamp (ISO 8601) };
 *    BeforeAgent { prompt }, AfterAgent { prompt, prompt_response, stop_hook_active }, BeforeTool { tool_name, tool_input },
 *    AfterTool { tool_name, tool_input, tool_response: { llmContent, returnDisplay, error? } }, Notification { notification_type: "ToolPermission", message, details },
 *    SessionStart { source }, SessionEnd { reason }.
 *  - https://geminicli.com/docs/hooks/ : cấu hình settings.json (matcher, hooks[{name,type:"command",command,timeout ms}]).
 */
const base = { session_id: "g-1", transcript_path: "C:\\Users\\u\\.gemini\\tmp\\t.json", cwd: "D:\\w\\demo", timestamp: "2026-12-17T10:00:00.000Z" };
const env = (payload: Record<string, unknown>, extra: Partial<HookEnvelope> = {}): HookEnvelope => ({ v: 1, ts: Date.now(), agent: "gemini", env: { wtSession: true }, payload: { ...base, ...payload }, ...extra });

describe("Gemini: chuẩn hóa sự kiện", () => {
  it("SessionStart / SessionEnd", () => {
    expect(normalizeGemini(env({ hook_event_name: "SessionStart", source: "startup" }))).toMatchObject({ type: "session_start", agent: "gemini", source: "cli", sessionId: "g-1", cwd: "D:\\w\\demo", message: "startup", transcriptPath: base.transcript_path });
    expect(normalizeGemini(env({ hook_event_name: "SessionEnd", reason: "exit" }))!.type).toBe("session_end");
  });
  it("BeforeAgent → prompt (tôn trọng storePrompt=false)", () => {
    expect(normalizeGemini(env({ hook_event_name: "BeforeAgent", prompt: "Sửa lỗi đăng nhập" }))).toMatchObject({ type: "prompt", message: "Sửa lỗi đăng nhập" });
    const hidden = normalizeGemini(env({ hook_event_name: "BeforeAgent", prompt: "mật khẩu: hunter2" }), { storePrompt: false })!;
    expect(hidden.message).toBe("(prompt ẩn)");
  });
  it("AfterAgent → turn_stop kèm câu trả lời rút gọn", () => {
    const e = normalizeGemini(env({ hook_event_name: "AfterAgent", prompt: "p", prompt_response: "Đã sửa xong lỗi.", stop_hook_active: false }))!;
    expect(e).toMatchObject({ type: "turn_stop", message: "Đã sửa xong lỗi." });
  });
  it("BeforeTool/AfterTool: tóm tắt lệnh, ghép bằng mã công cụ tổng hợp, ok theo tool_response.error", () => {
    const input = { command: "npm test" };
    const s = normalizeGemini(env({ hook_event_name: "BeforeTool", tool_name: "run_shell_command", tool_input: input }))!;
    const ok = normalizeGemini(env({ hook_event_name: "AfterTool", tool_name: "run_shell_command", tool_input: input, tool_response: { llmContent: "ok", returnDisplay: "ok" } }))!;
    const bad = normalizeGemini(env({ hook_event_name: "AfterTool", tool_name: "run_shell_command", tool_input: input, tool_response: { error: "exit 1" } }))!;
    expect(s).toMatchObject({ type: "tool_start", toolName: "run_shell_command", toolSummary: "npm test" });
    expect(s.toolUseId).toMatch(/^t_/);
    expect(ok.toolUseId).toBe(s.toolUseId);
    expect(ok).toMatchObject({ type: "tool_end", ok: true });
    expect(bad.ok).toBe(false);
  });
  it("công cụ sửa file: tên Claude tương đương (để đếm file đổi) + toolLink khi đường dẫn tuyệt đối", () => {
    const e = normalizeGemini(env({ hook_event_name: "BeforeTool", tool_name: "write_file", tool_input: { file_path: "D:\\w\\demo\\src\\a.ts", content: "x" } }))!;
    expect(e).toMatchObject({ toolName: "Write", toolSummary: "src/a.ts", toolLink: "D:\\w\\demo\\src\\a.ts" });
    const r = normalizeGemini(env({ hook_event_name: "BeforeTool", tool_name: "read_file", tool_input: { absolute_path: "D:\\w\\x.md" } }))!;
    expect(r.toolName).toBe("read_file");
    expect(r.toolLink).toBeUndefined();
  });
  it("Notification ToolPermission → permission_prompt (island hiện 'đang chờ')", () => {
    const e = normalizeGemini(env({ hook_event_name: "Notification", notification_type: "ToolPermission", message: "Cần duyệt run_shell_command", details: { tool: "x" } }))!;
    expect(e).toMatchObject({ type: "notification", notificationType: "permission_prompt", message: "Cần duyệt run_shell_command" });
  });
  it("che bí mật trong lệnh và thông báo", () => {
    const e = normalizeGemini(env({ hook_event_name: "BeforeTool", tool_name: "run_shell_command", tool_input: { command: "curl -H 'Authorization: Bearer sk-abcdefghijklmnopqrstuvwxyz0123456789' x" } }))!;
    expect(e.toolSummary).not.toContain("sk-abcdefghijklmnopqrstuvwxyz0123456789");
  });
  it("sự kiện lạ / thiếu session_id / payload hỏng → null", () => {
    expect(normalizeGemini(env({ hook_event_name: "BeforeModel" }))).toBeNull();
    expect(normalizeGemini(env({ hook_event_name: "BeforeTool", session_id: "" }))).toBeNull();
    expect(normalizeGemini({ v: 1, ts: 1, payload: null as never })).toBeNull();
    expect(normalizeGemini({ v: 1, ts: 1, payload: { hook_event_name: 5, session_id: {} } })).toBeNull();
  });
  it("đi qua registry và reducer: phiên chạy → chờ quyền → xong", () => {
    const evs = [
      env({ hook_event_name: "SessionStart", source: "startup" }),
      env({ hook_event_name: "BeforeAgent", prompt: "làm gì đó" }),
      env({ hook_event_name: "BeforeTool", tool_name: "run_shell_command", tool_input: { command: "ls" } }),
      env({ hook_event_name: "Notification", notification_type: "ToolPermission", message: "duyệt" }),
      env({ hook_event_name: "AfterAgent", prompt_response: "xong" }),
    ].map((e, i) => ({ ...normalizeEnvelope({ ...e, ts: 1000 + i })!, ts: 1000 + i }));
    let s = reduce(undefined, evs[0]!)!;
    expect(s.agent).toBe("gemini");
    s = reduce(s, evs[1]!)!; expect(s.state).toBe("running");
    s = reduce(s, evs[2]!)!; expect(s.currentAction).toContain("ls");
    s = reduce(s, evs[3]!)!; expect(s.state).toBe("waiting");
    s = reduce(s, evs[4]!)!; expect(s.state).toBe("done");
  });
  it("caps trung thực: hooks, không duyệt quyền, có cài đặt, có hạn chế", () => {
    expect(geminiAdapter.caps).toEqual({ level: "hooks", permissions: false, usage: false, install: true, limitation: "adapters.limit_gemini" });
    expect(geminiAdapter.permission).toBeUndefined();
  });
});

describe("Gemini: lệnh và cấu hình", () => {
  it("lệnh dạng node \"<đường dẫn>\" --source gemini; mỗi sự kiện có matcher + hook name/type/command/timeout(ms)", () => {
    expect(geminiHookCommand("C:\\Users\\a b\\.agent-island\\agent-island-gemini-hook.js")).toBe('node "C:\\Users\\a b\\.agent-island\\agent-island-gemini-hook.js" --source gemini');
    const t = tempHome("adp-gem-");
    try {
      mkdirp(t.paths.geminiDir);
      geminiHooks.install({ paths: t.paths, permissions: true, platform: "win32", hookSource: hookSrc("gemini-hook.js"), hasNode: () => true });
      const cfg = readJson(join(t.paths.geminiDir, "settings.json"));
      expect(Object.keys(cfg.hooks).sort()).toEqual([...GEMINI_EVENTS].sort());
      expect(cfg.hooks.BeforeTool).toEqual([{ matcher: "*", hooks: [{ name: "agent-island", type: "command", command: expect.stringContaining("--source gemini"), timeout: 5000 }] }]);
      expect(cfg.hooks.SessionEnd[0].hooks[0].timeout).toBe(3000);
      // permissions=true không thêm hook quyền cho Gemini
      expect(JSON.stringify(cfg)).not.toMatch(/PermissionRequest|permission/i);
    } finally { t.cleanup(); }
  });
  it("gỡ không đụng settings.json khác của người dùng (mcpServers, theme…)", () => {
    const t = tempHome("adp-gem-");
    try {
      write(join(t.paths.geminiDir, "settings.json"), JSON.stringify({ theme: "Dracula", mcpServers: { a: { command: "x" } } }));
      geminiHooks.install({ paths: t.paths, permissions: false, platform: "win32", hookSource: hookSrc("gemini-hook.js"), hasNode: () => true });
      geminiHooks.uninstall(t.paths);
      expect(readJson(join(t.paths.geminiDir, "settings.json"))).toEqual({ theme: "Dracula", mcpServers: { a: { command: "x" } } });
      expect(readFileSync(join(t.paths.geminiDir, "settings.json"), "utf8").endsWith("\n")).toBe(true);
    } finally { t.cleanup(); }
  });
});

installerSuite({
  title: "Gemini CLI",
  hooks: geminiHooks,
  hookSourceName: "gemini-hook.js",
  installedName: "agent-island-gemini-hook.js",
  dir: (p) => p.geminiDir,
  file: (p) => join(p.geminiDir, "settings.json"),
  userFile: {
    theme: "Dracula",
    hooks: { BeforeTool: [{ matcher: "write_file", hooks: [{ name: "kiem-tra", type: "command", command: "node check.js", timeout: 1000 }] }], AfterAgent: [{ matcher: "*", hooks: [{ type: "command", command: "echo xong" }] }] },
  },
  userKeep: (d) => ({ theme: d.theme, bt: (d.hooks as Record<string, Array<Record<string, unknown>>>).BeforeTool!.filter((g) => g.matcher === "write_file"), aa: (d.hooks as Record<string, Array<Record<string, unknown>>>).AfterAgent!.filter((g) => JSON.stringify(g).includes("echo xong")) }),
  deletedWhenOnlyOurs: false,
  minEvents: GEMINI_EVENTS.length,
});
