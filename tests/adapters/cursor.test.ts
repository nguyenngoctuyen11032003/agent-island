import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cursorAdapter, normalizeCursor } from "../../src/adapters/cursor";
import type { HookEnvelope } from "../../src/adapters/hooks";
import { normalizeEnvelope } from "../../src/adapters/registry";
import { reduce } from "../../src/core/reducer";
import { CURSOR_EVENTS, cursorHooks } from "../../src/cli/cursor-hooks-config";
import { installerSuite } from "./installer-suite";
import { hookSrc, mkdirp, readJson, tempHome, write } from "./fixtures";

/**
 * Fixture dựng từ LƯỢC ĐỒ trong tài liệu (đọc 2026-12-17), KHÔNG phải bản ghi từ Cursor thật:
 *  - trang mà https://cursor.com/docs/hooks chuyển hướng vĩnh viễn tới (docs.grok.com/build/agents-window/hooks): trường chung
 *    conversation_id, generation_id, hook_event_name, workspace_roots, cursor_version, transcript_path; afterShellExecution { command, output, duration };
 *    afterFileEdit { file_path, edits[{old_string,new_string}] }; beforeSubmitPrompt { prompt, attachments }; stop { status, loop_count }; sessionStart/End { session_id… };
 *    hooks.json { version: 1, hooks: { <sự kiện>: [ { command, timeout (giây) } ] } }.
 *  - https://blog.gitbutler.com/cursor-hooks-deep-dive (Cursor 1.7 beta): cùng khung cho beforeSubmitPrompt, afterFileEdit, stop.
 */
const base = { conversation_id: "c-1", generation_id: "gen-1", workspace_roots: ["D:\\w\\demo"], cursor_version: "x", transcript_path: "C:\\t\\c.jsonl" };
const env = (payload: Record<string, unknown>, extra: Partial<HookEnvelope> = {}): HookEnvelope => ({ v: 1, ts: Date.now(), agent: "cursor", env: { vscode: true }, payload: { ...base, ...payload }, ...extra });

describe("Cursor: chuẩn hóa sự kiện", () => {
  it("sessionStart/sessionEnd dùng conversation_id (hoặc session_id nếu thiếu)", () => {
    expect(normalizeCursor(env({ hook_event_name: "sessionStart", session_id: "s-9" }))).toMatchObject({ type: "session_start", sessionId: "c-1", agent: "cursor", source: "unknown", cwd: "D:\\w\\demo" });
    const noConv = { hook_event_name: "sessionEnd", session_id: "s-9" };
    expect(normalizeCursor({ v: 1, ts: Date.now(), payload: noConv })).toMatchObject({ type: "session_end", sessionId: "s-9" });
  });
  it("beforeSubmitPrompt → prompt; storePrompt=false ẩn nội dung", () => {
    expect(normalizeCursor(env({ hook_event_name: "beforeSubmitPrompt", prompt: "Viết test", attachments: [] }))).toMatchObject({ type: "prompt", message: "Viết test" });
    expect(normalizeCursor(env({ hook_event_name: "beforeSubmitPrompt", prompt: "bí mật" }), { storePrompt: false })!.message).toBe("(prompt ẩn)");
  });
  it("afterShellExecution → tool_end 'Shell' kèm lệnh đã che; afterFileEdit → tool_end 'Edit' có toolLink khi đường dẫn tuyệt đối", () => {
    const sh = normalizeCursor(env({ hook_event_name: "afterShellExecution", command: "npm test --token=ghp_abcdefghijklmnopqrstuvwxyz0123456789", output: "ok", duration: 12 }))!;
    expect(sh).toMatchObject({ type: "tool_end", toolName: "Shell" });
    expect(sh.toolSummary).toContain("npm test");
    expect(sh.toolSummary).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789");
    const ed = normalizeCursor(env({ hook_event_name: "afterFileEdit", file_path: "D:\\w\\demo\\src\\a.ts", edits: [{ old_string: "a", new_string: "b" }] }))!;
    expect(ed).toMatchObject({ type: "tool_end", toolName: "Edit", toolSummary: "src/a.ts", toolLink: "D:\\w\\demo\\src\\a.ts" });
  });
  it("stop: completed → turn_stop; aborted → interrupt (bạn dừng, không phải xong); error → turn_stop có lỗi", () => {
    expect(normalizeCursor(env({ hook_event_name: "stop", status: "completed", loop_count: 0 }))!.type).toBe("turn_stop");
    expect(normalizeCursor(env({ hook_event_name: "stop", status: "aborted" }))!.type).toBe("interrupt");
    expect(normalizeCursor(env({ hook_event_name: "stop", status: "error" }))).toMatchObject({ type: "turn_stop", message: expect.stringContaining("Lỗi") });
  });
  it("preToolUse/postToolUse(+Failure) dạng mới: tool_use_id thật được giữ, tool_input có thể là chuỗi JSON", () => {
    const pre = normalizeCursor(env({ hook_event_name: "preToolUse", tool_name: "Shell", tool_input: JSON.stringify({ command: "ls" }), tool_use_id: "tu1", cwd: "D:\\w\\other" }))!;
    expect(pre).toMatchObject({ type: "tool_start", toolName: "Shell", toolSummary: "ls", toolUseId: "tu1", cwd: "D:\\w\\other" });
    expect(normalizeCursor(env({ hook_event_name: "postToolUseFailure", tool_name: "Shell", tool_input: {}, tool_use_id: "tu1", error_message: "x", failure_type: "error" }))).toMatchObject({ type: "tool_end", ok: false, toolUseId: "tu1" });
  });
  it("subagent: lấy id/loại", () => {
    expect(normalizeCursor(env({ hook_event_name: "subagentStart", subagent_id: "sa1", subagent_type: "explore", task: "t" }))).toMatchObject({ type: "subagent_start", agentId: "sa1", agentType: "explore" });
  });
  it("sự kiện lạ, thiếu id, payload hỏng → null", () => {
    expect(normalizeCursor(env({ hook_event_name: "afterAgentThought", text: "x" }))).toBeNull();
    expect(normalizeCursor(env({ hook_event_name: "stop", conversation_id: undefined }))).toBeNull();
    expect(normalizeCursor({ v: 1, ts: 1, payload: [] as never })).toBeNull();
  });
  it("qua registry + reducer: lượt chạy rồi xong; không có hook quyền", () => {
    const seq = [env({ hook_event_name: "sessionStart" }), env({ hook_event_name: "beforeSubmitPrompt", prompt: "p" }), env({ hook_event_name: "afterShellExecution", command: "ls" }), env({ hook_event_name: "stop", status: "completed" })];
    let s = undefined as ReturnType<typeof reduce>;
    seq.forEach((e, i) => { s = reduce(s, { ...normalizeEnvelope({ ...e, ts: 5000 + i })!, ts: 5000 + i }); });
    expect(s!.state).toBe("done");
    expect(s!.agent).toBe("cursor");
    expect(cursorAdapter.caps).toMatchObject({ level: "hooks", permissions: false, install: true });
    expect(cursorAdapter.permission).toBeUndefined();
  });
});

describe("Cursor: cấu hình hooks.json", () => {
  it("version 1, chỉ hook QUAN SÁT (không beforeShellExecution/preToolUse: hook quyền), timeout giây", () => {
    const t = tempHome("adp-cur-");
    try {
      mkdirp(t.paths.cursorDir);
      cursorHooks.install({ paths: t.paths, permissions: true, platform: "win32", hookSource: hookSrc("cursor-hook.js"), hasNode: () => true });
      const cfg = readJson(join(t.paths.cursorDir, "hooks.json"));
      expect(cfg.version).toBe(1);
      expect(Object.keys(cfg.hooks).sort()).toEqual([...CURSOR_EVENTS].sort());
      expect(cfg.hooks.stop).toEqual([{ command: expect.stringContaining("--source cursor"), timeout: 5 }]);
      for (const bad of ["beforeShellExecution", "preToolUse", "beforeMCPExecution", "beforeReadFile"]) expect(cfg.hooks[bad]).toBeUndefined();
    } finally { t.cleanup(); }
  });
  it("giữ nguyên hooks.json của người dùng khi đã có version khác", () => {
    const t = tempHome("adp-cur-");
    try {
      write(join(t.paths.cursorDir, "hooks.json"), JSON.stringify({ version: 1, hooks: { beforeShellExecution: [{ command: "python guard.py" }] } }));
      cursorHooks.install({ paths: t.paths, permissions: false, platform: "win32", hookSource: hookSrc("cursor-hook.js"), hasNode: () => true });
      cursorHooks.uninstall(t.paths);
      expect(readJson(join(t.paths.cursorDir, "hooks.json"))).toEqual({ version: 1, hooks: { beforeShellExecution: [{ command: "python guard.py" }] } });
    } finally { t.cleanup(); }
  });
});

installerSuite({
  title: "Cursor",
  hooks: cursorHooks,
  hookSourceName: "cursor-hook.js",
  installedName: "agent-island-cursor-hook.js",
  dir: (p) => p.cursorDir,
  file: (p) => join(p.cursorDir, "hooks.json"),
  userFile: { version: 1, hooks: { beforeShellExecution: [{ command: "python guard.py", timeout: 3 }], stop: [{ command: "node nho.js" }] } },
  userKeep: (d) => ({ v: d.version, sh: (d.hooks as Record<string, unknown[]>).beforeShellExecution, stop: (d.hooks as Record<string, Array<{ command: string }>>).stop!.filter((h) => h.command === "node nho.js") }),
  deletedWhenOnlyOurs: true,
  minEvents: CURSOR_EVENTS.length,
});
