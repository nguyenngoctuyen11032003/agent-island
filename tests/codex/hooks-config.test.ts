import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  addCodexHooks, CODEX_EVENTS, codexHookCommand, CodexHooksError, codexHooksStatus, installCodexHooks,
  isOurCodexEntry, removeCodexHooks, uninstallCodexHooks,
} from "../../src/cli/codex-hooks-config";

const HOOK = "C:\\Users\\me\\.agent-island\\codex-hook.js";
const userGroup = { matcher: "Bash", hooks: [{ type: "command", command: "python my-guard.py", timeout: 5 }] };

let dir: string;
let file: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "codex-home-")); file = join(dir, "hooks.json"); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const read = () => JSON.parse(readFileSync(file, "utf8"));
const backups = () => readdirSync(dir).filter((f) => f.includes(".agent-island.bak"));

describe("codexHookCommand", () => {
  it("Windows: dòng PowerShell đọc stdin UTF-8 rồi pipe cho node, có đánh dấu agent-island qua đường dẫn", () => {
    const c = codexHookCommand(HOOK, "win32");
    expect(c).toContain("[Console]::In.ReadToEnd()");
    expect(c).toContain(`& node "${HOOK}" --source codex`);
    expect(c.toLowerCase()).toContain("agent-island");
  });
  it("macOS/Linux: gọi node trực tiếp", () => {
    expect(codexHookCommand("/Users/me/.agent-island/codex-hook.js", "darwin")).toBe(`node "/Users/me/.agent-island/codex-hook.js" --source codex`);
  });
  it("bỏ dấu ngoặc kép trong đường dẫn (không phá dòng lệnh)", () => {
    expect(codexHookCommand('C:\\a"b\\agent-island\\x.js', "win32")).not.toMatch(/a"b/);
  });
});

describe("addCodexHooks / removeCodexHooks (thuần)", () => {
  it("file rỗng: thêm đủ 6 sự kiện, PermissionRequest chỉ khi bật", () => {
    const out = addCodexHooks({}, "CMD agent-island", { permissions: false });
    expect(Object.keys(out.hooks!).sort()).toEqual(CODEX_EVENTS.filter((e) => e !== "PermissionRequest").sort());
    const withP = addCodexHooks({}, "CMD agent-island", { permissions: true });
    expect(withP.hooks!.PermissionRequest![0]!.hooks![0]).toMatchObject({ type: "command", command: "CMD agent-island", timeout: 600 });
    expect(withP.hooks!.SessionEnd![0]!.hooks![0]!.timeout).toBe(3);
  });

  it("giữ nguyên hook và khóa khác của người dùng", () => {
    const data = { version: 2, hooks: { PreToolUse: [userGroup] } };
    const out = addCodexHooks(data, "CMD agent-island", { permissions: true });
    expect(out.version).toBe(2);
    expect(out.hooks!.PreToolUse![0]).toEqual(userGroup);
    expect(out.hooks!.PreToolUse).toHaveLength(2);
    expect(data.hooks.PreToolUse).toHaveLength(1); // không đổi đầu vào
  });

  it("idempotent: cài 2 lần không nhân đôi", () => {
    const once = addCodexHooks({ hooks: { Stop: [userGroup] } }, "CMD agent-island", { permissions: true });
    const twice = addCodexHooks(once, "CMD agent-island", { permissions: true });
    expect(twice).toEqual(once);
  });

  it("gỡ chỉ mục của mình; nhóm trộn giữ phần của người dùng", () => {
    const mixed = { hooks: { Stop: [{ hooks: [{ type: "command", command: "node C:/x/.agent-island/hook.js --source codex" }, { type: "command", command: "echo hi" }] }] } };
    const out = removeCodexHooks(mixed);
    expect(out.hooks!.Stop![0]!.hooks).toEqual([{ type: "command", command: "echo hi" }]);
    const all = removeCodexHooks(addCodexHooks({}, "CMD agent-island", { permissions: true }));
    expect(all.hooks).toBeUndefined();
  });

  it("nhận diện mục cũ của bản trước (hook.js --source codex) để thay thế", () => {
    expect(isOurCodexEntry({ type: "command", command: '... & node "C:\\Users\\u\\.agent-island\\hook.js" --source codex' })).toBe(true);
    expect(isOurCodexEntry({ type: "command", command: "node guard.js" })).toBe(false);
    expect(isOurCodexEntry({ type: "command" })).toBe(false);
  });

  it("cấu trúc lạ (hooks không phải object, sự kiện không phải mảng) → lỗi, không đoán", () => {
    expect(() => addCodexHooks({ hooks: [] as unknown as Record<string, never> }, "CMD agent-island", { permissions: false })).toThrow(CodexHooksError);
    expect(() => addCodexHooks({ hooks: { Stop: {} } } as never, "CMD agent-island", { permissions: false })).toThrow(CodexHooksError);
  });
});

describe("installCodexHooks / uninstallCodexHooks (file thật trong CODEX_HOME tạm)", () => {
  it("chưa có file: tạo mới, không có bản sao lưu", () => {
    const r = installCodexHooks(file, HOOK, { permissions: true, platform: "win32" });
    expect(r.backup).toBeNull();
    expect(r.changed).toBe(true);
    expect(read().hooks.PermissionRequest).toHaveLength(1);
    expect(codexHooksStatus(file, dir)).toMatchObject({ state: "on", permissions: true });
  });

  it("có hook người dùng: sao lưu đúng nội dung cũ, gộp", () => {
    const raw = JSON.stringify({ hooks: { PreToolUse: [userGroup] } }, null, 2);
    writeFileSync(file, raw);
    const r = installCodexHooks(file, HOOK, { permissions: false, platform: "win32" });
    expect(r.backup).not.toBeNull();
    expect(readFileSync(r.backup!, "utf8")).toBe(raw);
    expect(read().hooks.PreToolUse[0]).toEqual(userGroup);
    expect(codexHooksStatus(file, dir)).toMatchObject({ state: "on", permissions: false });
  });

  it("JSON hỏng: dừng, báo lỗi, không ghi, không sao lưu", () => {
    writeFileSync(file, "{ hooks: oops");
    expect(() => installCodexHooks(file, HOOK, { permissions: true, platform: "win32" })).toThrow(CodexHooksError);
    expect(readFileSync(file, "utf8")).toBe("{ hooks: oops");
    expect(backups()).toEqual([]);
    expect(codexHooksStatus(file, dir).state).toBe("unreadable");
    expect(() => uninstallCodexHooks(file)).toThrow(CodexHooksError);
  });

  it("cài 2 lần: lần 2 không đổi file, không tạo sao lưu mới", () => {
    installCodexHooks(file, HOOK, { permissions: true, platform: "win32" });
    const first = readFileSync(file, "utf8");
    const r = installCodexHooks(file, HOOK, { permissions: true, platform: "win32" });
    expect(r.changed).toBe(false);
    expect(readFileSync(file, "utf8")).toBe(first);
    expect(backups()).toEqual([]);
  });

  it("gỡ khi file chỉ có hook của Agent Island: xóa hẳn file, không để {} và không sao lưu thừa", () => {
    installCodexHooks(file, HOOK, { permissions: true, platform: "win32" });
    const r = uninstallCodexHooks(file);
    expect(r.changed).toBe(true);
    expect(r.backup).toBeNull();
    expect(existsSync(file)).toBe(false);
    expect(backups()).toEqual([]);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("gỡ khi file còn khóa khác của người dùng: giữ file và vẫn sao lưu", () => {
    writeFileSync(file, JSON.stringify({ model_note: "x", hooks: {} }));
    installCodexHooks(file, HOOK, { permissions: false, platform: "win32" });
    const r = uninstallCodexHooks(file);
    expect(r.changed).toBe(true);
    expect(r.backup).not.toBeNull();
    expect(read().model_note).toBe("x");
  });

  it("gỡ: trả lại đúng hook người dùng; gỡ lần 2 không làm gì", () => {
    writeFileSync(file, JSON.stringify({ hooks: { PreToolUse: [userGroup] } }));
    installCodexHooks(file, HOOK, { permissions: true, platform: "win32" });
    const r = uninstallCodexHooks(file);
    expect(r.changed).toBe(true);
    expect(read()).toEqual({ hooks: { PreToolUse: [userGroup] } });
    expect(uninstallCodexHooks(file)).toEqual({ changed: false, backup: null });
    expect(codexHooksStatus(file, dir).state).toBe("off");
  });

  it("trạng thái: thư mục Codex không có → missing; thiếu vài sự kiện → partial", () => {
    expect(codexHooksStatus(join(dir, "nope", "hooks.json"), join(dir, "nope")).state).toBe("missing");
    installCodexHooks(file, HOOK, { permissions: false, platform: "win32" });
    const d = read();
    delete d.hooks.Stop;
    writeFileSync(file, JSON.stringify(d));
    expect(codexHooksStatus(file, dir).state).toBe("partial");
  });
});
