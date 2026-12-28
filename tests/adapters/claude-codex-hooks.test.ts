import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { claudeHooks, codexHooks } from "../../src/cli/adapter-hooks";
import { backupsOf, hookSrc, mkdirp, readJson, tempHome, write } from "./fixtures";

let t: ReturnType<typeof tempHome>;
beforeEach(() => { t = tempHome("adp-cc-"); });
afterEach(() => t.cleanup());
const o = (src: string, permissions = false) => ({ paths: t.paths, permissions, platform: "win32" as const, hookSource: hookSrc(src), hasNode: () => true });

describe("Claude (bọc hooks-config.ts)", () => {
  const file = () => join(t.paths.claudeDir, "settings.json");
  it("cài vào CLAUDE_CONFIG_DIR tạm, chép hook.js vào dataDir tạm; statusLine chỉ đặt khi chưa có; gỡ về đúng nguyên trạng", () => {
    const original = { model: "opus", statusLine: { type: "command", command: "mine.cmd" }, hooks: { Stop: [{ matcher: "*", hooks: [{ type: "command", command: "echo mine" }] }] } };
    write(file(), JSON.stringify(original, null, 2));
    const r = claudeHooks.install(o("hook.js", true));
    expect(r.changed).toBe(true);
    expect(backupsOf(t.paths.claudeDir)).toHaveLength(1);
    expect(readFileSync(join(t.paths.dataDir, "hook.js"), "utf8")).toBe(readFileSync(hookSrc("hook.js"), "utf8"));
    const after = readJson(file());
    expect(after.statusLine).toEqual(original.statusLine);
    expect(after.hooks.PermissionRequest).toBeDefined();
    expect(claudeHooks.state(t.paths)).toMatchObject({ installed: true, permissions: true });
    expect(claudeHooks.install(o("hook.js", true)).changed).toBe(false);
    expect(claudeHooks.uninstall(t.paths).changed).toBe(true);
    expect(readJson(file())).toEqual(original);
    expect(claudeHooks.state(t.paths)).toEqual({ installed: false, permissions: false });
  });
  it("không có settings.json: cài tạo mới (không sao lưu), gỡ xong còn {}; BOM và JSON hỏng được xử lý", () => {
    expect(claudeHooks.install(o("hook.js"))).toMatchObject({ changed: true, backup: null });
    expect(claudeHooks.state(t.paths).permissions).toBe(false);
    claudeHooks.uninstall(t.paths);
    write(file(), "\uFEFF{\"model\":\"x\"}");
    expect(claudeHooks.install(o("hook.js")).changed).toBe(true);
    expect(readJson(file()).model).toBe("x");
    write(file(), "{ hỏng");
    expect(() => claudeHooks.install(o("hook.js"))).toThrow(/không phải JSON hợp lệ/);
    expect(readFileSync(file(), "utf8")).toBe("{ hỏng");
    expect(claudeHooks.state(t.paths).error).toBeDefined();
  });
  it("đổi dataDir → outdated", () => {
    claudeHooks.install(o("hook.js"));
    expect(claudeHooks.state({ ...t.paths, dataDir: join(t.home, "khac") })).toMatchObject({ installed: true, outdated: true });
    expect(claudeHooks.state(t.paths).outdated).toBeUndefined();
  });
});

describe("Codex (bọc codex-cli.ts)", () => {
  const file = () => join(t.paths.codexDir, "hooks.json");
  it("thiếu thư mục Codex → lỗi, không tạo; cài/gỡ/trạng thái đúng; quyền theo tùy chọn", () => {
    expect(() => codexHooks.install(o("codex-hook.js"))).toThrow(/Không thấy thư mục Codex/);
    expect(existsSync(t.paths.codexDir)).toBe(false);
    expect(codexHooks.state(t.paths, "win32")).toEqual({ installed: false, permissions: false });
    mkdirp(t.paths.codexDir);
    expect(codexHooks.install(o("codex-hook.js", false))).toMatchObject({ changed: true });
    expect(codexHooks.state(t.paths, "win32")).toMatchObject({ installed: true, permissions: false });
    expect(codexHooks.install(o("codex-hook.js", true)).changed).toBe(true);
    expect(codexHooks.state(t.paths, "win32")).toMatchObject({ installed: true, permissions: true });
    expect(readJson(file()).hooks.PermissionRequest[0].hooks[0].timeout).toBe(600);
    expect(codexHooks.uninstall(t.paths).changed).toBe(true);
    expect(existsSync(file())).toBe(false);
  });
  it("hooks.json hỏng → state.error, install ném lỗi, file nguyên vẹn; thiếu Node → warning", () => {
    mkdirp(t.paths.codexDir);
    write(file(), "{ hỏng");
    expect(codexHooks.state(t.paths, "win32").error).toMatch(/JSON/);
    expect(() => codexHooks.install(o("codex-hook.js"))).toThrow();
    expect(readFileSync(file(), "utf8")).toBe("{ hỏng");
    write(file(), "{}");
    // Windows không có Node.js thì chuyển sang hook.ps1 (không cảnh báo); nơi khác vẫn cảnh báo.
    expect(codexHooks.install({ ...o("codex-hook.js"), hasNode: () => false }).warning).toBeUndefined();
    expect(codexHooks.install({ ...o("codex-hook.js"), platform: "linux", hasNode: () => false }).warning).toMatch(/Node\.js/);
  });
});
