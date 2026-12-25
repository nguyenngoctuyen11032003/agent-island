import { describe, expect, it } from "vitest";
import { addHooks, BACKGROUND_EVENTS, EVENTS, hookCommand, MARK, PERMISSION_EVENT } from "../../src/cli/hooks-config";
import { addCodexHooks, CODEX_EVENTS, CODEX_PERMISSION_EVENT, codexHookCommand, MARK as CODEX_MARK } from "../../src/cli/codex-hooks-config";
import { analyzeHooks, driftNotice, extractScriptPath, fnv1a, samePath, type DriftInput } from "../../src/core/startup-hooks";

const TARGET = "C:\\Users\\An\\.agent-island\\hook.js";
const OLD = "C:\\Users\\Binh\\.agent-island\\hook.js";

const claudeIn = (data: unknown, o: Partial<DriftInput> = {}): DriftInput => ({
  agent: "claude", data, expectedCommand: hookCommand(TARGET), expectedPath: TARGET, events: EVENTS, asyncEvents: BACKGROUND_EVENTS, permissionEvent: PERMISSION_EVENT, mark: MARK,
  scriptExists: () => true, expectedStatusCommand: `${hookCommand(TARGET)} --status`, ...o,
});
const codexIn = (data: unknown, o: Partial<DriftInput> = {}): DriftInput => ({
  agent: "codex", data, expectedCommand: codexHookCommand(TARGET, "win32"), expectedPath: TARGET, events: CODEX_EVENTS.filter((e) => e !== CODEX_PERMISSION_EVENT),
  permissionEvent: CODEX_PERMISSION_EVENT, mark: CODEX_MARK, scriptExists: () => true, ...o,
});

describe("extractScriptPath / samePath", () => {
  it("lấy đường dẫn từ lệnh Claude, Codex (PowerShell) và dạng không ngoặc", () => {
    expect(extractScriptPath(hookCommand(TARGET))).toBe(TARGET);
    expect(extractScriptPath(codexHookCommand(TARGET, "win32"))).toBe(TARGET);
    expect(extractScriptPath('node "/home/a/.agent-island/hook.js" --source codex')).toBe("/home/a/.agent-island/hook.js");
    expect(extractScriptPath("node C:/x/hook.js")).toBe("C:/x/hook.js");
    expect(extractScriptPath("echo xin chao")).toBeNull();
  });
  it("so đường dẫn kiểu Windows", () => {
    expect(samePath("C:\\A\\b.js", "c:/a/B.JS")).toBe(true);
    expect(samePath("C:\\A\\b.js", "C:\\A\\c.js")).toBe(false);
  });
  it("fnv1a ổn định, 8 hex", () => { expect(fnv1a("abc")).toMatch(/^[0-9a-f]{8}$/); expect(fnv1a("abc")).toBe(fnv1a("abc")); expect(fnv1a("abc")).not.toBe(fnv1a("abd")); });
});

describe("analyzeHooks · Claude Code", () => {
  it("chưa cài hook của Agent Island (kể cả có hook của người khác) → absent: không bao giờ coi là lệch", () => {
    expect(analyzeHooks(claudeIn({})).state).toBe("absent");
    expect(analyzeHooks(claudeIn(undefined)).state).toBe("absent");
    expect(analyzeHooks(claudeIn({ hooks: { Stop: [{ hooks: [{ type: "command", command: "echo hi" }] }] } })).state).toBe("absent");
  });
  it("cài đúng bản hiện tại → ok", () => {
    const d = analyzeHooks(claudeIn(addHooks({}, hookCommand(TARGET), true)));
    expect(d).toMatchObject({ state: "ok", reasons: [], withPermission: true, paths: [TARGET] });
  });
  it("đường dẫn cũ → path; hook.js ở đường dẫn cũ không còn → script-missing", () => {
    const data = addHooks({}, hookCommand(OLD), false);
    const d = analyzeHooks(claudeIn(data, { scriptExists: (p) => p === TARGET }));
    expect(d.state).toBe("drift");
    expect(d.reasons).toEqual(["path", "script-missing", "status-line"]);
    expect(d.withPermission).toBe(false);
    expect(d.paths).toEqual([OLD]);
  });
  it("cùng đường dẫn nhưng dạng lệnh đổi → command", () => {
    const d = analyzeHooks(claudeIn(addHooks({}, `node  "${TARGET}"`, false), { expectedStatusCommand: undefined }));
    expect(d.reasons).toContain("command");
    expect(d.reasons).not.toContain("path");
  });
  it("thiếu sự kiện mà bản này cần (bản cũ ít sự kiện) → events", () => {
    const data = addHooks({}, hookCommand(TARGET), false) as { hooks: Record<string, unknown> };
    delete data.hooks.SubagentStart; delete data.hooks.Interrupt;
    expect(analyzeHooks(claudeIn(data)).reasons).toEqual(["events"]);
  });
  it("hook xin quyền đã có thì thiếu PermissionRequest là events; chưa bật thì không đòi", () => {
    const withP = addHooks({}, hookCommand(TARGET), true) as { hooks: Record<string, unknown> };
    delete withP.hooks[PERMISSION_EVENT];
    expect(analyzeHooks(claudeIn(withP)).state).toBe("ok");       // đã bỏ hẳn quyền → không có thì không đòi
    const part = addHooks({}, hookCommand(TARGET), true);
    expect(analyzeHooks(claudeIn(part)).withPermission).toBe(true);
  });
  it("status line của người dùng (không phải của mình) không bị coi là lệch", () => {
    const data = addHooks({ statusLine: { type: "command", command: "my-status" } }, hookCommand(TARGET), false);
    expect(analyzeHooks(claudeIn(data)).state).toBe("ok");
  });
  it("dấu tay đổi khi tình trạng đổi, ổn định khi giữ nguyên", () => {
    const a = analyzeHooks(claudeIn(addHooks({}, hookCommand(OLD), false)));
    const b = analyzeHooks(claudeIn(addHooks({}, hookCommand(OLD), false)));
    const c = analyzeHooks(claudeIn(addHooks({}, hookCommand("D:\\data\\.agent-island\\hook.js"), false)));
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).not.toBe(c.fingerprint);
  });
  it("hook quanh công cụ của bản cũ chạy đồng bộ (thiếu async) → background, dấu tay khác bản đúng; cài lại là hết", () => {
    const data = addHooks({}, hookCommand(TARGET), true) as { hooks: Record<string, Array<{ hooks: Array<{ async?: boolean }> }>> };
    const good = analyzeHooks(claudeIn(data)).fingerprint;
    for (const ev of BACKGROUND_EVENTS) delete data.hooks[ev]![0]!.hooks[0]!.async;
    const d = analyzeHooks(claudeIn(data));
    expect(d).toMatchObject({ state: "drift", reasons: ["background"], withPermission: true });
    expect(d.fingerprint).not.toBe(good);
    for (const vi of [true, false]) expect(driftNotice(d, "x", vi).detail).not.toContain("undefined");
    expect(analyzeHooks(claudeIn(addHooks(data as never, hookCommand(TARGET), true))).state).toBe("ok");
  });
  it("cấu trúc lạ không ném", () => {
    for (const bad of [{ hooks: 5 }, { hooks: { Stop: 3 } }, { hooks: { Stop: [null, 1, { hooks: "x" }] } }, "text", 42, null]) expect(() => analyzeHooks(claudeIn(bad))).not.toThrow();
  });
});

describe("analyzeHooks · Codex", () => {
  it("đúng bản hiện tại → ok; absent khi chưa cài", () => {
    expect(analyzeHooks(codexIn({})).state).toBe("absent");
    expect(analyzeHooks(codexIn(addCodexHooks({}, codexHookCommand(TARGET, "win32"), { permissions: true }))).state).toBe("ok");
  });
  it("lệnh cũ (đường dẫn khác) → path", () => {
    const d = analyzeHooks(codexIn(addCodexHooks({}, codexHookCommand(OLD, "win32"), { permissions: false })));
    expect(d.reasons).toContain("path");
    expect(d.withPermission).toBe(false);
  });
  it("giữ nhận diện khi có mục của người dùng xen kẽ", () => {
    const base = { hooks: { Stop: [{ hooks: [{ type: "command", command: "notify-send done" }] }] }, model: "x" };
    const d = analyzeHooks(codexIn(addCodexHooks(base, codexHookCommand(TARGET, "win32"), { permissions: false })));
    expect(d.state).toBe("ok");
  });
});

describe("driftNotice", () => {
  const d = analyzeHooks(claudeIn(addHooks({}, hookCommand(OLD), true)));
  it("vi + en đầy đủ, nói rõ sao lưu + chỉ sửa mục của mình + có nút Không hỏi lại", () => {
    const v = driftNotice(d, "~/.claude/settings.json", true), e = driftNotice(d, "~/.claude/settings.json", false);
    expect(v.detail).toMatch(/bản sao lưu/); expect(v.detail).toMatch(/chỉ sửa đúng các mục của mình/);
    expect(e.detail).toMatch(/backup/); expect(e.detail).toMatch(/only edits its own entries/);
    for (const n of [v, e]) expect(Object.values(n).every((x) => x.length > 0)).toBe(true);
    expect(v.neverLabel).toBe("Không hỏi lại");
  });
  it("Codex có nhắc xác nhận lại hook (/hooks)", () => {
    const c = analyzeHooks(codexIn(addCodexHooks({}, codexHookCommand(OLD, "win32"), { permissions: false })));
    expect(driftNotice(c, "~/.codex/hooks.json", true).detail).toContain("/hooks");
    expect(driftNotice(d, "x", true).detail).not.toContain("/hooks");
  });
});

describe("thiếu hook xin quyền khi đã bật Allow/Deny", () => {
  it("chỉ cảnh báo, không thành lệch (không bao giờ tự ghi vào hook của người dùng)", () => {
    for (const d of [
      analyzeHooks(claudeIn(addHooks({}, hookCommand(TARGET), false), { wantPermission: true })),
      analyzeHooks(codexIn(addCodexHooks({}, TARGET, false), { wantPermission: true, expectedCommand: extractCommand() })),
    ]) expect(d.missingPermission).toBe(true);
    expect(analyzeHooks(claudeIn(addHooks({}, hookCommand(TARGET), false), { wantPermission: true })).state).toBe("ok");
    expect(analyzeHooks(claudeIn(addHooks({}, hookCommand(TARGET), true), { wantPermission: true })).missingPermission).toBeUndefined();
    expect(analyzeHooks(claudeIn(addHooks({}, hookCommand(TARGET), false))).missingPermission).toBeUndefined();
    expect(analyzeHooks(claudeIn({}, { wantPermission: true })).missingPermission).toBeUndefined();
  });
});
const extractCommand = () => codexHookCommand(TARGET, "win32");
