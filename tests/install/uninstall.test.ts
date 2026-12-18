import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addHooks, hookCommand, isInstalled, uninstall } from "../../src/cli/hooks-config";
import { addCodexHooks, codexHookCommand, uninstallCodexHooks } from "../../src/cli/codex-hooks-config";

/**
 * Logic mà trình gỡ NSIS gọi (qua `--agent-island-cleanup-hooks` → src/main/cleanup-cli.ts: uninstall + uninstallCodexHooks),
 * chạy trên CLAUDE_CONFIG_DIR / CODEX_HOME GIẢ trong thư mục tạm. Chạy bằng app thật: scripts trong NOTES/g12-install.md.
 */
let root: string; let claude: string; let codex: string; const HOOK = "C:\\Users\\An\\.agent-island\\hook.js";
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "ai-uninst-")); claude = join(root, "claude", "settings.json"); codex = join(root, "codex", "hooks.json"); mkdirSync(join(root, "claude")); mkdirSync(join(root, "codex")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });
const w = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2));
const baks = (dir: string) => readdirSync(dir).filter((n) => n.endsWith(".agent-island.bak"));

const MINE_CLAUDE = { model: "opus", env: { A: "1" }, hooks: { Stop: [{ hooks: [{ type: "command", command: "echo cua-toi" }] }], PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "audit.sh" }] }] }, statusLine: { type: "command", command: "my-status" } };

describe("gỡ hook Claude Code", () => {
  it("chỉ gỡ mục của Agent Island, giữ nguyên phần còn lại (kể cả status line của người dùng), có bản sao lưu", () => {
    w(claude, addHooks(MINE_CLAUDE, hookCommand(HOOK), true));
    const before = readFileSync(claude, "utf8");
    const r = uninstall(claude);
    expect(r.changed).toBe(true);
    const after = JSON.parse(readFileSync(claude, "utf8"));
    expect(after).toEqual(MINE_CLAUDE);                       // trả về đúng như trước khi cài
    expect(isInstalled(after)).toBe(false);
    expect(baks(join(root, "claude"))).toHaveLength(1);
    expect(readFileSync(join(root, "claude", baks(join(root, "claude"))[0]!), "utf8")).toBe(before);
  });
  it("status line của Agent Island (khi người dùng chưa có status line riêng) cũng được gỡ", () => {
    w(claude, addHooks({ model: "x" }, hookCommand(HOOK), false));
    expect(JSON.parse(readFileSync(claude, "utf8")).statusLine).toBeDefined();
    uninstall(claude);
    expect(JSON.parse(readFileSync(claude, "utf8"))).toEqual({ model: "x" });
  });
  it("chạy lần hai: không đổi gì, không sao lưu thêm", () => {
    w(claude, addHooks(MINE_CLAUDE, hookCommand(HOOK), false));
    uninstall(claude);
    const after = readFileSync(claude, "utf8");
    expect(uninstall(claude)).toEqual({ backup: null, changed: false });
    expect(readFileSync(claude, "utf8")).toBe(after);
    expect(baks(join(root, "claude"))).toHaveLength(1);
  });
  it("chưa có tệp / chưa cài hook: không tạo tệp, không ném", () => {
    expect(uninstall(claude)).toEqual({ backup: null, changed: false });
    expect(existsSync(claude)).toBe(false);
    w(claude, MINE_CLAUDE);
    expect(uninstall(claude).changed).toBe(false);
    expect(baks(join(root, "claude"))).toEqual([]);
  });
  it("tệp có BOM vẫn gỡ được; JSON hỏng thì ném và KHÔNG đụng vào tệp", () => {
    writeFileSync(claude, "\uFEFF" + JSON.stringify(addHooks(MINE_CLAUDE, hookCommand(HOOK), false)));
    expect(uninstall(claude).changed).toBe(true);
    writeFileSync(claude, "{ không phải json");
    expect(() => uninstall(claude)).toThrow();
    expect(readFileSync(claude, "utf8")).toBe("{ không phải json");
  });
});

describe("gỡ hook Codex", () => {
  const USER = { model: "gpt", hooks: { Stop: [{ hooks: [{ type: "command", command: "notify-send xong" }] }] } };
  it("giữ hook của người dùng, gỡ của mình, có sao lưu", () => {
    w(codex, addCodexHooks(USER, codexHookCommand(HOOK, "win32"), { permissions: true }));
    const r = uninstallCodexHooks(codex);
    expect(r.changed).toBe(true);
    expect(JSON.parse(readFileSync(codex, "utf8"))).toEqual(USER);
    expect(baks(join(root, "codex"))).toHaveLength(1);
  });
  it("chỉ còn hook của mình → xóa hẳn tệp, không để lại `{}` hay bản sao lưu vô ích", () => {
    w(codex, addCodexHooks({}, codexHookCommand(HOOK, "win32"), { permissions: false }));
    expect(uninstallCodexHooks(codex)).toEqual({ changed: true, backup: null });
    expect(existsSync(codex)).toBe(false);
  });
  it("không có tệp: không làm gì; cấu trúc lạ: ném và giữ nguyên tệp", () => {
    expect(uninstallCodexHooks(codex)).toEqual({ changed: false, backup: null });
    writeFileSync(codex, JSON.stringify({ hooks: { Stop: "không phải mảng" } }));
    expect(() => uninstallCodexHooks(codex)).toThrow();
    expect(JSON.parse(readFileSync(codex, "utf8"))).toEqual({ hooks: { Stop: "không phải mảng" } });
  });
});
