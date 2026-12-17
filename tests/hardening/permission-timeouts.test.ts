import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { install } from "../../src/cli/hooks-config";
import { installCodexHooks } from "../../src/cli/codex-hooks-config";

/**
 * Xác minh giả định "timeout của PermissionRequest còn thiếu": đọc đúng file mà trình cài GHI RA (settings.json của Claude,
 * hooks.json của Codex) và so với thời gian hook thật sự chờ trong hook/*.js. Trình cài phải đặt timeout LỚN HƠN thời gian chờ
 * của hook, để hook tự trả về terminal trước khi Claude Code/Codex giết nó (giết giữa chừng = hook chết khi đang chờ).
 */
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-timeouts-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

const HOOK_JS = resolve(__dirname, "../../hook/hook.js");
const CODEX_HOOK_JS = resolve(__dirname, "../../hook/codex-hook.js");
const constant = (file: string, name: string) => {
  const m = new RegExp(`const ${name} = (\\d[\\d_]*)`).exec(readFileSync(file, "utf8"));
  if (!m) throw new Error(`không thấy hằng ${name} trong ${file}`);
  return Number(m[1]!.replace(/_/g, ""));
};

interface Entry { command?: string; timeout?: number }
const entriesOf = (data: { hooks?: Record<string, Array<{ hooks?: Entry[] }>> }, ev: string): Entry[] => (data.hooks?.[ev] ?? []).flatMap((g) => g.hooks ?? []);

describe("timeout của PermissionRequest do trình cài ghi ra", () => {
  it("Claude: settings.json có PermissionRequest timeout > thời gian chờ của hook.js (và đủ dài để người dùng kịp bấm)", () => {
    const file = join(dir, "settings.json");
    install(file, HOOK_JS, true, () => true);
    const data = JSON.parse(readFileSync(file, "utf8"));
    const perm = entriesOf(data, "PermissionRequest");
    expect(perm).toHaveLength(1);
    const wait = constant(HOOK_JS, "DECISION_TIMEOUT_MAX");
    expect(perm[0]!.timeout).toBeTypeOf("number");
    expect(perm[0]!.timeout! * 1000).toBeGreaterThan(wait);
    expect(wait).toBeGreaterThanOrEqual(300_000);
    expect(perm[0]!.command).toContain("hook.js");
  });

  it("Codex: hooks.json có PermissionRequest timeout > thời gian chờ của codex-hook.js", () => {
    const file = join(dir, "hooks.json");
    installCodexHooks(file, CODEX_HOOK_JS, { permissions: true, platform: "win32" });
    const data = JSON.parse(readFileSync(file, "utf8"));
    const perm = entriesOf(data, "PermissionRequest");
    expect(perm).toHaveLength(1);
    const wait = constant(CODEX_HOOK_JS, "DECISION_TIMEOUT");
    expect(perm[0]!.timeout! * 1000).toBeGreaterThan(wait);
    expect(wait).toBeGreaterThanOrEqual(300_000);
    expect(perm[0]!.command).toContain("--source codex");
  });

  it("sự kiện thường: timeout đủ cho kết nối 500 ms + ghi spool (cả Claude lẫn Codex)", () => {
    const f1 = join(dir, "settings.json");
    install(f1, HOOK_JS, true, () => true);
    const f2 = join(dir, "hooks.json");
    installCodexHooks(f2, CODEX_HOOK_JS, { permissions: true, platform: "win32" });
    for (const [file, ev] of [[f1, "PreToolUse"], [f1, "Stop"], [f2, "PreToolUse"], [f2, "Stop"]] as const) {
      const t = entriesOf(JSON.parse(readFileSync(file, "utf8")), ev)[0]!.timeout!;
      expect(t, `${file} ${ev}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("không bật 'duyệt từ island' → không có mục PermissionRequest (Claude lẫn Codex)", () => {
    const f1 = join(dir, "settings.json");
    install(f1, HOOK_JS, false, () => true);
    expect(entriesOf(JSON.parse(readFileSync(f1, "utf8")), "PermissionRequest")).toHaveLength(0);
    const f2 = join(dir, "hooks.json");
    installCodexHooks(f2, CODEX_HOOK_JS, { permissions: false, platform: "win32" });
    expect(entriesOf(JSON.parse(readFileSync(f2, "utf8")), "PermissionRequest")).toHaveLength(0);
  });

  it("bật rồi tắt 'duyệt từ island': mục PermissionRequest cũ được gỡ (không còn hook treo vô chủ)", () => {
    const f1 = join(dir, "settings.json");
    writeFileSync(f1, JSON.stringify({ model: "opus" }));
    // Trình cài nhận diện mục của mình qua chuỗi "agent-island" trong lệnh: dùng đường dẫn thật của bản cài (~/.agent-island/hook.js).
    const installed = join(dir, ".agent-island", "hook.js");
    install(f1, installed, true, () => true);
    expect(entriesOf(JSON.parse(readFileSync(f1, "utf8")), "PermissionRequest")).toHaveLength(1);
    install(f1, installed, false, () => true);
    const data = JSON.parse(readFileSync(f1, "utf8"));
    expect(entriesOf(data, "PermissionRequest")).toHaveLength(0);
    expect(data.model).toBe("opus");
  });
});
