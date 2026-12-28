import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addHooks, claudeHookCommand, enableStatusChain, disableStatusChain, EVENTS, hookCommand, install, isInstalled, NODE_MISSING_WARNING, uninstall } from "../../src/cli/hooks-config";
import { addCodexHooks, codexHookCommand, readCodexHooks } from "../../src/cli/codex-hooks-config";
import { codexStatus, installCodex, type CodexPaths } from "../../src/cli/codex-cli";
import { claudeHooks, codexHooks } from "../../src/cli/adapter-hooks";
import { findNode, type NodeProbe } from "../../src/cli/node-detect";
import { driftNotice, extractScriptPath } from "../../src/core/startup-hooks";
import { isTombstone, TOMBSTONE_HOOK_PS1 } from "../../src/core/startup-uninstall";
import { checkHooks, hookPathsFor, repairHook } from "../../src/main/hooks-repair/check";
import { resolveAdapterPaths } from "../../src/adapters/paths";
import { evalHooks, type HookAgentFacts, type HooksFacts } from "../../src/core/trouble-eval";
import { hookAgentFacts } from "../../src/core/trouble-facts";
import { runClaudeTest, type ClaudeTestDeps } from "../../src/main/features/onb";
import { normalizeCodex } from "../../src/renderer/onboarding/onbApi";
import { buildEnv, connectPlan } from "../../src/renderer/onboarding/connectItems";
import { hookInstalledText } from "../../src/core/labels";

/** Máy không có Node.js (Windows): hook Claude Code/Codex chạy bằng hook.ps1. Mọi thứ trong thư mục tạm. */
const ROOT = resolve(__dirname, "../..");
const src = (n: string) => join(ROOT, "hook", n);
const NO = () => false;
const YES = () => true;

let tmp: string;
let data: string;
let settings: string;
let codexDir: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "ai-psinst-"));
  data = join(tmp, "Người Dùng", ".agent-island");
  codexDir = join(tmp, ".codex");
  settings = join(tmp, ".claude", "settings.json");
  mkdirSync(data, { recursive: true });
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const js = () => join(data, "hook.js");
const ps1 = () => join(data, "hook.ps1");
const deploy = () => { writeFileSync(js(), "//"); writeFileSync(ps1(), "exit 0"); };
const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const commands = (f: string): string[] => Object.values(read(f).hooks as Record<string, Array<{ hooks: Array<{ command: string }> }>>).flatMap((g) => g.flatMap((x) => x.hooks.map((h) => h.command)));
const entry = (f: string, ev: string) => read(f).hooks[ev][0].hooks[0] as { command: string; timeout: number; async?: boolean };
const PS_PREFIX = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ";

describe("lệnh hook", () => {
  it("lệnh PowerShell trỏ tới hook.ps1 cạnh hook.js, ngoặc kép; lệnh Node như cũ", () => {
    expect(claudeHookCommand("C:\\Users\\a b\\.agent-island\\hook.js", "powershell")).toBe(`${PS_PREFIX}"C:\\Users\\a b\\.agent-island\\hook.ps1"`);
    expect(claudeHookCommand("C:\\u\\.agent-island\\hook.js", "node")).toBe(hookCommand("C:\\u\\.agent-island\\hook.js"));
    // UNC: Git Bash nuốt bớt dấu \ trong ngoặc kép nên đổi sang /
    expect(claudeHookCommand("\\\\may\\chia se\\.agent-island\\hook.js", "powershell")).toBe(`${PS_PREFIX}"//may/chia se/.agent-island/hook.ps1"`);
  });
  it("lệnh Codex cho hook.ps1: PowerShell đọc stdin rồi pipe, gắn --source codex", () => {
    const c = codexHookCommand("C:\\u\\.agent-island\\hook.ps1", "win32");
    expect(c).toContain("ReadToEnd()");
    expect(c).toContain(`& ${PS_PREFIX}"C:\\u\\.agent-island\\hook.ps1" --source codex`);
    expect(c).not.toContain("node");
    expect(extractScriptPath(c)).toBe("C:\\u\\.agent-island\\hook.ps1");
    expect(extractScriptPath(`${claudeHookCommand(js(), "powershell")} --status`)).toBe(ps1());
  });
  it("Codex: hook PowerShell (hai tiến trình PowerShell) có hạn rộng hơn hạn của hook Node", () => {
    const timeouts = (script: string) => {
      const d = addCodexHooks({}, codexHookCommand(script, "win32"), { permissions: true });
      return Object.fromEntries(Object.entries(d.hooks!).map(([ev, g]) => [ev, g[0]!.hooks![0]!.timeout]));
    };
    expect(timeouts("C:\\u\\.agent-island\\hook.ps1")).toEqual({ SessionStart: 30, UserPromptSubmit: 30, PreToolUse: 30, PermissionRequest: 600, PostToolUse: 30, Stop: 30, SessionEnd: 15 });
    expect(timeouts("C:\\u\\.agent-island\\codex-hook.js")).toEqual({ SessionStart: 10, UserPromptSubmit: 10, PreToolUse: 10, PermissionRequest: 600, PostToolUse: 10, Stop: 10, SessionEnd: 3 });
  });
});

describe("cài Claude Code khi không có Node.js", () => {
  it("Windows + đã có hook.ps1 → ghi lệnh PowerShell (kể cả status line), không cảnh báo, hạn hook dài hơn", () => {
    deploy();
    const r = install(settings, js(), true, NO, { platform: "win32" });
    expect(r.warning).toBeUndefined();
    expect(r.runtime).toBe("powershell");
    const want = claudeHookCommand(js(), "powershell");
    expect(new Set(commands(settings))).toEqual(new Set([want]));
    expect(read(settings).statusLine.command).toBe(`${want} --status`);
    expect(entry(settings, "Stop").timeout).toBeGreaterThanOrEqual(15);
    expect(entry(settings, "PermissionRequest").timeout).toBe(600);
    expect(entry(settings, "PreToolUse").async).toBe(true);
    expect(isInstalled(read(settings))).toBe(true);
    expect(uninstall(settings).changed).toBe(true);
    expect(read(settings)).toEqual({});
  });
  it("có Node.js → đúng như cũ (hook.js), dù hook.ps1 đã chép", () => {
    deploy();
    install(settings, js(), false, YES, { platform: "win32" });
    expect(new Set(commands(settings))).toEqual(new Set([hookCommand(js())]));
    expect(entry(settings, "Stop").timeout).toBe(5);
  });
  it("không dùng được hook.ps1 (chưa chép, không phải Windows, đường dẫn có $) → lệnh Node + cảnh báo", () => {
    expect(install(settings, js(), false, NO, { platform: "win32" }).warning).toBe(NODE_MISSING_WARNING);
    deploy();
    expect(install(settings, js(), false, NO, { platform: "linux" }).warning).toBe(NODE_MISSING_WARNING);
    const odd = join(tmp, "a$b", ".agent-island");
    mkdirSync(odd, { recursive: true });
    writeFileSync(join(odd, "hook.ps1"), "exit 0");
    expect(install(settings, join(odd, "hook.js"), false, NO, { platform: "win32" }).warning).toBe(NODE_MISSING_WARNING);
    expect(commands(settings).every((c) => c.startsWith("node "))).toBe(true);
  });
  it("status line: nối/tháo với hook.ps1 giữ nguyên lệnh gốc; đổi từ node sang PowerShell không mất phần nối", () => {
    deploy();
    mkdirSync(join(tmp, ".claude"), { recursive: true });
    writeFileSync(settings, JSON.stringify({ statusLine: { type: "command", command: "my-status.sh" } }));
    expect(enableStatusChain(settings, js(), YES, "win32")).toMatchObject({ ok: true, state: "chained" });
    install(settings, js(), false, NO, { platform: "win32" });
    expect(read(settings).statusLine.command.startsWith(`${claudeHookCommand(js(), "powershell")} --status --chain `)).toBe(true);
    expect(enableStatusChain(settings, js(), NO, "win32")).toMatchObject({ ok: true, changed: false, state: "chained" });
    expect(disableStatusChain(settings)).toMatchObject({ ok: true, state: "foreign" });
    expect(read(settings).statusLine.command).toBe("my-status.sh");
  });
  it("adapter: chép cả hook.ps1; trạng thái đúng, không báo \"đường dẫn đã đổi\" với hook PowerShell", () => {
    const paths = resolveAdapterPaths(tmp, {});
    const r = claudeHooks.install({ paths, permissions: false, platform: "win32", hookSource: src("hook.js"), hasNode: NO });
    expect(r.warning).toBeUndefined();
    expect(readFileSync(join(paths.dataDir, "hook.ps1"), "utf8")).toBe(readFileSync(src("hook.ps1"), "utf8"));
    const s = claudeHooks.state(paths, "win32");
    expect(s).toEqual({ installed: true, permissions: false, powershell: true });
  });
});

describe("cài Codex khi không có Node.js", () => {
  const paths = (): CodexPaths => ({ codexDir, hooksFile: join(codexDir, "hooks.json"), dataDir: data });
  const opts = (hasNode: () => boolean, platform: NodeJS.Platform = "win32") => ({ permissions: true, paths: paths(), source: src("codex-hook.js"), platform, hasNode });

  it("Windows → lệnh trỏ hook.ps1, không báo thiếu Node; trạng thái 'on' không outdated", () => {
    mkdirSync(codexDir);
    const r = installCodex(opts(NO));
    expect(r).toMatchObject({ changed: true, nodeMissing: false, hookFile: ps1() });
    expect(existsSync(ps1())).toBe(true);
    const all = commands(paths().hooksFile);
    expect(new Set(all)).toEqual(new Set([codexHookCommand(ps1(), "win32")]));
    expect(codexStatus(paths(), "win32")).toEqual({ state: "on", permissions: true, powershell: true });
    expect(codexHooks.state({ ...resolveAdapterPaths(tmp, {}), codexDir, dataDir: data }, "win32")).toEqual({ installed: true, permissions: true, powershell: true });
  });
  it("có Node.js → codex-hook.js như cũ (hook.ps1 vẫn được chép sẵn); không phải Windows thiếu Node → nodeMissing", () => {
    mkdirSync(codexDir);
    expect(installCodex(opts(YES))).toMatchObject({ nodeMissing: false, hookFile: join(data, "codex-hook.js") });
    expect(codexStatus(paths(), "win32")).toEqual({ state: "on", permissions: true });
    expect(existsSync(ps1())).toBe(true);
    expect(installCodex(opts(NO, "linux")).nodeMissing).toBe(true);
  });
});

describe("kiểm hook lúc khởi động khi Node biến mất", () => {
  const paths = () => ({ ...hookPathsFor(data, settings, join(codexDir, "hooks.json")), platform: "win32" as const });
  const drift = (hasNode: () => boolean) => Object.fromEntries(checkHooks(paths(), { hasNode }).map((c) => [c.agent, c.drift!]));
  const copyHook = () => { writeFileSync(js(), "//"); writeFileSync(join(data, "codex-hook.js"), "//"); writeFileSync(ps1(), "exit 0"); };
  const installNode = () => {
    copyHook();
    mkdirSync(codexDir, { recursive: true });
    install(settings, js(), true, YES, { platform: "win32" });
    installCodex({ permissions: true, paths: { codexDir, hooksFile: join(codexDir, "hooks.json"), dataDir: data }, source: src("codex-hook.js"), platform: "win32", hasNode: YES });
  };

  it("hook do app cài (codex-hook.js) không bị coi là lệch; có Node → ok", () => {
    installNode();
    const d = drift(YES);
    expect(d.claude!.reasons).toEqual([]);
    expect(d.codex!.reasons).toEqual([]);
  });
  it("hook node + thiếu Node → lệch 'node-missing'; sửa (đã đồng ý) chuyển sang PowerShell, giữ quyền; hết lệch", () => {
    installNode();
    const before = drift(NO);
    for (const a of ["claude", "codex"] as const) expect(before[a]).toMatchObject({ state: "drift", reasons: ["node-missing"], withPermission: true });
    expect(driftNotice(before.claude!, "~/.claude/settings.json", true).detail).toContain("PowerShell");
    expect(driftNotice(before.claude!, "~/.claude/settings.json", false).detail).toContain("PowerShell");
    for (const a of ["claude", "codex"] as const) expect(repairHook(a, paths(), before[a]!, { copyHook, hasNode: NO })).toMatchObject({ ok: true, changed: true });
    expect(new Set(commands(settings))).toEqual(new Set([claudeHookCommand(js(), "powershell")]));
    expect(read(settings).statusLine.command).toBe(`${claudeHookCommand(js(), "powershell")} --status`);
    expect(new Set(commands(join(codexDir, "hooks.json")))).toEqual(new Set([codexHookCommand(ps1(), "win32")]));
    expect(readCodexHooks(join(codexDir, "hooks.json")).data.hooks!.PermissionRequest).toBeDefined();
    const after = drift(NO);
    expect(after.claude!.state).toBe("ok");
    expect(after.codex!.state).toBe("ok");
    // Cài Node lại: hook PowerShell vẫn chạy tốt, không hỏi đổi ngược.
    expect(drift(YES).claude!.state).toBe("ok");
    expect(drift(YES).codex!.state).toBe("ok");
  });
  it("hook PowerShell mà tệp ps1 mất / thiếu sự kiện → vẫn báo lệch", () => {
    deploy();
    install(settings, js(), false, NO, { platform: "win32" });
    const file = read(settings);
    delete file.hooks[EVENTS[0]!];
    writeFileSync(settings, JSON.stringify(file));
    rmSync(ps1());
    expect(drift(NO).claude!.reasons).toEqual(["events", "script-missing"]);
  });
  it("không phải Windows: không có đường PowerShell, không báo node-missing", () => {
    mkdirSync(join(tmp, ".claude"), { recursive: true });
    writeFileSync(settings, JSON.stringify(addHooks({}, hookCommand(js()), false)));
    deploy();
    const c = checkHooks({ ...paths(), platform: "linux" }, { hasNode: NO }).find((x) => x.agent === "claude")!;
    expect(c.drift!.reasons).toEqual([]);
  });
});

describe("dò Node.js (PATH của app có thể cũ)", () => {
  const probe = (over: Partial<NodeProbe>): NodeProbe => ({ platform: "win32", env: { SystemRoot: "C:\\Windows" }, runs: () => false, exists: () => false, regQuery: () => "", ...over });
  const reg = (path: string, extra = "") => `\r\nHKEY_LOCAL_MACHINE\\SYSTEM\\...\\Environment\r\n    Path    REG_EXPAND_SZ    ${path}\r\n${extra}\r\n`;

  it("chạy được `node` trên PATH của app → dùng luôn, không đọc registry", () => {
    let asked = 0;
    expect(findNode(probe({ runs: (c) => c === "node", regQuery: () => { asked++; return ""; } }))).toBe("node");
    expect(asked).toBe(0);
  });
  it("PATH của app cũ nhưng registry đã có (mở rộng %BIẾN%) → tìm thấy", () => {
    const p = probe({
      regQuery: (key) => (key.startsWith("HKLM") ? reg("%SystemRoot%\\system32;%NVM_SYMLINK%", "    NVM_SYMLINK    REG_SZ    C:\\nvm\\node\r\n") : ""),
      exists: (f) => f === "C:\\nvm\\node\\node.exe", runs: (c) => c === "C:\\nvm\\node\\node.exe",
    });
    expect(findNode(p)).toBe("C:\\nvm\\node\\node.exe");
  });
  it("không ở đâu cả / registry lỗi / không phải Windows → null", () => {
    expect(findNode(probe({ regQuery: () => reg("C:\\Windows") }))).toBeNull();
    expect(findNode(probe({ regQuery: () => { throw new Error("x"); } }))).toBeNull();
    expect(findNode(probe({ platform: "linux", exists: () => true, regQuery: () => reg("C:\\n") }))).toBeNull();
  });
});

describe("gỡ cài đặt giữ hook mà xóa dữ liệu", () => {
  it("bia mộ hook.ps1 khớp từng dòng với installer.nsh", () => {
    expect(isTombstone(TOMBSTONE_HOOK_PS1)).toBe(false); // hàm cũ chỉ nhận bia mộ hook.js
    const nsh = readFileSync(join(ROOT, "packaging", "installer.nsh"), "utf8");
    expect(nsh).toContain('FileOpen $1 "$PROFILE\\.agent-island\\hook.ps1" w');
    const written = [...nsh.matchAll(/FileWrite \$1 "([^"]*)\$\\r\$\\n"/g)].map((m) => m[1]);
    expect(written).toEqual(TOMBSTONE_HOOK_PS1.split("\r\n").filter(Boolean));
    expect(written.at(-1)).toBe("exit 0");
  });
});

describe("không báo thành công/thất bại sai quanh Node.js", () => {
  const agent = (id: string, over: Partial<HookAgentFacts> = {}): HookAgentFacts => ({ id, name: id, found: true, canInstall: true, installed: true, outdated: false, ...over });
  const facts = (over: Partial<HooksFacts>): HooksFacts => ({ agentsOn: true, agents: [], nodeOk: false, serverOk: true, port: 1, spoolBytes: 0, now: 0, liveSessions: 0, psFallback: true, ...over });
  const codes = (f: HooksFacts) => evalHooks(f).map((x) => `${x.code}:${x.level}`).filter((x) => x.startsWith("node"));

  it("khắc phục sự cố: Windows thiếu Node chỉ báo lỗi khi còn hook đang gọi node", () => {
    expect(codes(facts({ agents: [agent("claude", { powershell: true }), agent("codex", { installed: false })] }))).toEqual(["nodeFallback:info"]);
    expect(codes(facts({ agents: [agent("claude")] }))).toEqual(["nodeMissing:bad"]);
    expect(codes(facts({ agents: [agent("claude", { powershell: true }), agent("gemini")] }))).toEqual(["nodeMissing:bad"]);
    expect(codes(facts({ psFallback: false }))).toEqual(["nodeMissing:bad"]);
    expect(hookAgentFacts([{ id: "claude", caps: { install: true }, hooksInstalled: true, hookState: { powershell: true } }])[0]!.powershell).toBe(true);
  });
  it("\"Thử ngay\" chạy hook.ps1 khi cấu hình dùng PowerShell, không đòi Node", async () => {
    const ran: string[] = [];
    const d: ClaudeTestDeps = { hookJs: "C:/x/hook.js", psHook: () => "C:/x/hook.ps1", dataDir: "C:/x", lang: "vi", hasHookFile: () => true, hookConfigured: () => true, hasNode: () => false, run: async (h) => { ran.push(h); return 0; }, readSpool: () => "", later: () => {}, newId: () => "i" };
    expect(await runClaudeTest(d)).toMatchObject({ ok: true });
    expect(new Set(ran)).toEqual(new Set(["C:/x/hook.ps1"]));
  });
  it("\"Thử ngay\": hook thoát 0 mà app không nhận được phiên thử (vd. PowerShell bị chính sách chặn ngầm) → không báo thành công", async () => {
    let closed = 0;
    const asked: string[] = [];
    const d: ClaudeTestDeps = { hookJs: "C:/x/hook.js", psHook: () => "C:/x/hook.ps1", dataDir: "C:/x", lang: "en", hasHookFile: () => true, hookConfigured: () => true, hasNode: () => false, run: async () => 0, readSpool: () => "", later: () => { closed++; }, newId: () => "i", received: async (id) => { asked.push(id); return false; } };
    const r = await runClaudeTest(d);
    expect(r).toMatchObject({ ok: false, error: "not-delivered" });
    expect((r as { message: string }).message).not.toContain("queued");
    expect(asked).toEqual(["agent-island-test-i"]);
    expect(closed).toBe(0);
    expect(await runClaudeTest({ ...d, received: () => true })).toMatchObject({ ok: true });
  });
  it("hướng dẫn làm quen: hook Codex đang gọi node mà không có Node.js thì chưa tính là đã kết nối, vẫn mời cài lại", () => {
    const view = normalizeCodex({ dirExists: true, node: false, needsNode: true, psAvailable: true, hooks: { state: "on", outdated: true } });
    expect(view).toMatchObject({ installed: false, nodeMissing: false });
    const snap = { env: null, claudeCli: null, codex: view, mic: { devices: null, permission: "unknown" as const }, calendarCount: null, inboxSources: null };
    const plan = connectPlan(buildEnv(snap, { claudeHookInstalled: false, notifOn: false, modules: {} }), {} as never);
    expect(plan.items.find((i) => i.id === "codex")).toMatchObject({ done: false, recommended: true });
    // Không dùng được PowerShell: không có nút nào sửa được → ẩn với lý do thiếu Node.
    expect(normalizeCodex({ dirExists: true, node: false, needsNode: true, hooks: { state: "on", outdated: true } })).toMatchObject({ installed: false, nodeMissing: true });
  });
  it("hướng dẫn làm quen: có hook.ps1 thì Codex không bị ẩn vì thiếu Node; thông báo cài nói rõ dùng PowerShell", () => {
    expect(normalizeCodex({ dirExists: true, node: false, psHook: true, hooks: { state: "off" } }).nodeMissing).toBe(false);
    expect(normalizeCodex({ dirExists: true, node: false, hooks: { state: "off" } }).nodeMissing).toBe(true);
    for (const lang of ["vi", "en"] as const) {
      expect(hookInstalledText(lang, null, undefined, "powershell")).toContain("PowerShell");
      expect(hookInstalledText(lang, null)).not.toContain("PowerShell");
    }
  });
});
