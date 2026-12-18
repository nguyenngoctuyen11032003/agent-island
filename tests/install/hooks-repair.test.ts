import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addHooks, hookCommand, isInstalled, PERMISSION_EVENT } from "../../src/cli/hooks-config";
import { addCodexHooks, codexHookCommand } from "../../src/cli/codex-hooks-config";
import { checkHooks, repairHook, targetRecognizable, type HookPaths } from "../../src/main/hooks-repair/check";
import { createDeclineStore, runHookCheck, type FlowDeps } from "../../src/main/hooks-repair/flow";
import type { HookCheck } from "../../src/main/hooks-repair/check";
import type { HookDrift, RepairChoice } from "../../src/core/startup-hooks";

/** Mọi thứ nằm trong thư mục tạm: CLAUDE_CONFIG_DIR / CODEX_HOME / dữ liệu giả. KHÔNG đụng ~/.claude, ~/.codex thật. */
let root: string; let paths: HookPaths; let dataDir: string;
const OLD = () => join(root, "old", ".agent-island", "hook.js");
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ai-install-"));
  dataDir = join(root, "data", ".agent-island");
  mkdirSync(join(root, "claude"), { recursive: true }); mkdirSync(join(root, "codex"), { recursive: true }); mkdirSync(dataDir, { recursive: true });
  paths = { claudeSettings: join(root, "claude", "settings.json"), codexHooks: join(root, "codex", "hooks.json"), hookTarget: join(dataDir, "hook.js"), platform: "win32" };
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

const USER_CLAUDE = { model: "opus", permissions: { allow: ["Bash(ls)"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "echo cua-toi" }] }], Custom: [{ hooks: [{ type: "command", command: "echo x" }] }] } };
const USER_CODEX = { model: "gpt", hooks: { Stop: [{ hooks: [{ type: "command", command: "notify-send xong" }] }] } };
const write = (f: string, v: unknown) => writeFileSync(f, JSON.stringify(v, null, 2) + "\n");
const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const baks = (dir: string) => readdirSync(dir).filter((n) => n.endsWith(".agent-island.bak"));
/** Cấu hình ở trạng thái "bản cũ cài hook trỏ tới đường dẫn khác". */
function seedOld() {
  write(paths.claudeSettings, addHooks(USER_CLAUDE, hookCommand(OLD()), true));
  write(paths.codexHooks, addCodexHooks(USER_CODEX, codexHookCommand(OLD(), "win32"), { permissions: true }));
}
function flow(choice: RepairChoice | "throw", extra: Partial<FlowDeps> = {}) {
  const asked: string[] = [];
  const logs: string[] = [];
  const deps: FlowDeps = {
    paths, declines: createDeclineStore(join(root, "hooks-repair.json")), log: (m) => logs.push(m),
    repair: { copyHook: () => writeFileSync(paths.hookTarget, "// hook moi\n"), hasNode: () => true },
    ask: async (c: HookCheck & { drift: HookDrift }) => { asked.push(c.agent); if (choice === "throw") throw new Error("hộp thoại lỗi"); return choice; },
    ...extra,
  };
  return { deps, asked, logs };
}

describe("kiểm hook khi khởi động: HỎI trước khi ghi", () => {
  it("không cài hook của Agent Island thì không hỏi, không tạo gì", async () => {
    write(paths.claudeSettings, USER_CLAUDE);
    const before = readFileSync(paths.claudeSettings, "utf8");
    const f = flow("update");
    const out = await runHookCheck(f.deps);
    expect(f.asked).toEqual([]);
    expect(out.map((o) => o.action)).toEqual(["none", "none"]);
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe(before);
    expect(existsSync(paths.codexHooks)).toBe(false);          // Codex không có hooks.json: không tạo
    expect(existsSync(paths.hookTarget)).toBe(false);
    expect(baks(join(root, "claude"))).toEqual([]);
  });

  it("cài đúng bản hiện tại: im lặng, không hỏi", async () => {
    write(paths.claudeSettings, addHooks(USER_CLAUDE, hookCommand(paths.hookTarget), true));
    write(paths.codexHooks, addCodexHooks(USER_CODEX, codexHookCommand(paths.hookTarget, "win32"), { permissions: true }));
    writeFileSync(paths.hookTarget, "// hook\n");
    const f = flow("update");
    const out = await runHookCheck(f.deps);
    expect(f.asked).toEqual([]);
    expect(out.map((o) => o.action)).toEqual(["none", "none"]);
  });

  it("lệch + 'Để sau': HỎI, không ghi một byte nào, không sao lưu", async () => {
    seedOld();
    const c0 = readFileSync(paths.claudeSettings, "utf8"), x0 = readFileSync(paths.codexHooks, "utf8");
    const f = flow("later");
    const out = await runHookCheck(f.deps);
    expect(f.asked).toEqual(["claude", "codex"]);
    expect(out.map((o) => o.action)).toEqual(["later", "later"]);
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe(c0);
    expect(readFileSync(paths.codexHooks, "utf8")).toBe(x0);
    expect(baks(join(root, "claude"))).toEqual([]); expect(baks(join(root, "codex"))).toEqual([]);
    expect(existsSync(paths.hookTarget)).toBe(false);          // chưa đồng ý thì chưa chép hook.js
  });

  it("hộp thoại lỗi/đóng → coi như 'Để sau', không ghi", async () => {
    seedOld();
    const c0 = readFileSync(paths.claudeSettings, "utf8");
    const f = flow("throw");
    const out = await runHookCheck(f.deps);
    expect(out.map((o) => o.action)).toEqual(["later", "later"]);
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe(c0);
  });

  it("đồng ý: có sao lưu NGUYÊN VĂN, chỉ đổi mục của Agent Island, giữ mục của người dùng, giữ hook xin quyền", async () => {
    seedOld();
    const c0 = readFileSync(paths.claudeSettings, "utf8"), x0 = readFileSync(paths.codexHooks, "utf8");
    const f = flow("update");
    const out = await runHookCheck(f.deps);
    expect(out.map((o) => o.action)).toEqual(["updated", "updated"]);

    const cb = baks(join(root, "claude")), xb = baks(join(root, "codex"));
    expect(cb).toHaveLength(1); expect(xb).toHaveLength(1);
    expect(readFileSync(join(root, "claude", cb[0]!), "utf8")).toBe(c0);   // sao lưu = bản trước khi ghi
    expect(readFileSync(join(root, "codex", xb[0]!), "utf8")).toBe(x0);

    const c = read(paths.claudeSettings);
    expect(c.model).toBe("opus"); expect(c.permissions).toEqual({ allow: ["Bash(ls)"] });
    expect(JSON.stringify(c.hooks.Stop)).toContain("echo cua-toi");
    expect(JSON.stringify(c.hooks.Custom)).toContain("echo x");
    expect(JSON.stringify(c)).toContain(hookCommand(paths.hookTarget).replace(/\\/g, "\\\\").replace(/"/g, '\\"'));
    expect(JSON.stringify(c)).not.toContain("old");
    expect(c.hooks[PERMISSION_EVENT]).toBeDefined();                        // vẫn có hook xin quyền

    const x = read(paths.codexHooks);
    expect(x.model).toBe("gpt"); expect(JSON.stringify(x.hooks.Stop)).toContain("notify-send xong");
    expect(JSON.stringify(x)).not.toContain("old");

    expect(readFileSync(paths.hookTarget, "utf8")).toBe("// hook moi\n");   // hook.js đã chép
    expect(isInstalled(c)).toBe(true);
    // kiểm lại: hết lệch
    expect(checkHooks(paths).map((k) => k.drift?.state)).toEqual(["ok", "ok"]);
    // không còn tệp tạm
    expect(readdirSync(join(root, "claude")).filter((n) => n.endsWith(".tmp"))).toEqual([]);
    expect(readdirSync(join(root, "codex")).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("'Không hỏi lại' nhớ theo dấu tay: lần sau im lặng; tình trạng lệch đổi thì hỏi lại", async () => {
    seedOld();
    const c0 = readFileSync(paths.claudeSettings, "utf8");
    const first = flow("never");
    expect((await runHookCheck(first.deps)).map((o) => o.action)).toEqual(["never", "never"]);
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe(c0);

    const second = flow("update");       // nếu bị hỏi thì sẽ ghi: test chứng minh KHÔNG bị hỏi
    const out2 = await runHookCheck(second.deps);
    expect(second.asked).toEqual([]);
    expect(out2.map((o) => o.action)).toEqual(["skipped-declined", "skipped-declined"]);
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe(c0);

    // phiên bản mới lại đổi đường dẫn (dấu tay khác) → hỏi lại
    write(paths.claudeSettings, addHooks(USER_CLAUDE, hookCommand(join(root, "old2", ".agent-island", "hook.js")), true));
    const third = flow("later");
    await runHookCheck(third.deps);
    expect(third.asked).toEqual(["claude"]);
  });

  it("tệp cấu hình hỏng (JSON lỗi) → không đụng vào, vẫn xử lý agent còn lại", async () => {
    writeFileSync(paths.claudeSettings, '{ "hooks": { oops');
    write(paths.codexHooks, addCodexHooks(USER_CODEX, codexHookCommand(OLD(), "win32"), { permissions: false }));
    const f = flow("update");
    const out = await runHookCheck(f.deps);
    expect(out.map((o) => o.action)).toEqual(["unreadable", "updated"]);
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe('{ "hooks": { oops');
    expect(baks(join(root, "claude"))).toEqual([]);
    expect(read(paths.codexHooks).hooks.PermissionRequest).toBeUndefined();   // không tự bật hook xin quyền khi trước đó không có
  });

  it("sửa lỗi ghi (không chép được hook.js) → báo lỗi, cấu hình giữ nguyên", async () => {
    seedOld();
    const c0 = readFileSync(paths.claudeSettings, "utf8");
    const f = flow("update", { repair: { copyHook: () => { throw new Error("đĩa đầy"); } } });
    const out = await runHookCheck(f.deps);
    expect(out[0]).toMatchObject({ action: "error", error: "đĩa đầy" });
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe(c0);
    expect(baks(join(root, "claude"))).toEqual([]);
  });

  it("repairHook trực tiếp (nút trong Cài đặt): trả đường dẫn sao lưu; idempotent khi đã đúng", () => {
    seedOld();
    const c = checkHooks(paths)[0]!;
    const r = repairHook("claude", paths, c.drift!, { copyHook: () => writeFileSync(paths.hookTarget, "x"), hasNode: () => true });
    expect(r.ok && r.backup).toBeTruthy();
    const again = repairHook("claude", paths, c.drift!, { copyHook: () => {}, hasNode: () => true });
    expect(again).toMatchObject({ ok: true, backup: null });       // không đổi gì thì không sao lưu
  });

  it("dấu tay 'không hỏi lại' lưu bền qua khởi động lại và chịu được tệp hỏng", () => {
    const file = join(root, "hooks-repair.json");
    createDeclineStore(file).add("claude", "abcd1234");
    expect(createDeclineStore(file).has("claude", "abcd1234")).toBe(true);
    expect(createDeclineStore(file).has("claude", "khac")).toBe(false);
    expect(createDeclineStore(file).has("codex", "abcd1234")).toBe(false);
    writeFileSync(file, "{hỏng"); rmSync(file + ".bak", { force: true });
    expect(createDeclineStore(file).has("claude", "abcd1234")).toBe(false);   // hỏng → coi như chưa từ chối, không ném
  });

  it("hook.js đích có đường dẫn KHÔNG chứa 'agent-island' (thư mục dữ liệu tùy chỉnh): không tự sửa vì mục ghi ra sẽ không còn nhận diện/gỡ được", async () => {
    seedOld();
    const odd: HookPaths = { ...paths, hookTarget: join(root, "du-lieu", "hook.js") };
    expect(targetRecognizable(odd.hookTarget)).toBe(false);
    expect(checkHooks(odd).every((c) => !!c.error && !c.drift)).toBe(true);
    const c0 = readFileSync(paths.claudeSettings, "utf8");
    const f = flow("update", { paths: odd });
    const out = await runHookCheck(f.deps);
    expect(out.map((o) => o.action)).toEqual(["unreadable", "unreadable"]);
    expect(f.asked).toEqual([]);
    expect(readFileSync(paths.claudeSettings, "utf8")).toBe(c0);
    expect(repairHook("claude", odd, { withPermission: true }, { copyHook: () => {}, hasNode: () => true })).toEqual({ ok: false, error: "hook-target-not-recognizable" });
  });
});
