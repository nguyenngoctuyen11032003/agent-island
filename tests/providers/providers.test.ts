import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChatProvider, ProviderStatus, StreamEvent } from "../../src/core/provider-types";
import { CLAUDE_DENY_TOOLS, claudeArgs, createClaudeProvider, parseClaudeLogin, type ProviderCtx } from "../../src/main/providers/claude-cli";
import { codexArgs, codexStdin, createCodexProvider, parseCodexLogin } from "../../src/main/providers/codex-cli";
import { transcript, type CliDeps } from "../../src/main/providers/cli-base";
import { ProviderRegistry } from "../../src/main/providers/registry";
import type { Resolved } from "../../src/main/providers/binary";
import { ASSISTANT_DEFAULTS } from "../../src/main/settings-fragments/assistant";

const FAKE = join(__dirname, "fake-cli.cjs");
const FX = (n: string) => join(__dirname, "fixtures", n);
const tmp = mkdtempSync(join(tmpdir(), "prov-"));
const ctx = (over: Partial<typeof ASSISTANT_DEFAULTS> = {}, web = false): ProviderCtx => ({ settings: () => ({ ...ASSISTANT_DEFAULTS, ...over, web }), cwd: () => tmp });

/** Binary giả = node + fake-cli.cjs; env điều khiển fixture/độ trễ/treo. */
const fakeBin = (env: Record<string, string>): Resolved => ({ exe: process.execPath, prefixArgs: [FAKE], env, via: "custom" });
const deps = (bin: Resolved | null, login = '{"loggedIn": true}', loginCode = 0): CliDeps => ({
  find: async () => bin,
  exec: async (_e, args) => (args.includes("--version") ? { code: 0, out: "9.9.9 (Fake)" } : { code: loginCode, out: login }),
});
async function collect(it: AsyncIterable<StreamEvent>) { const out: StreamEvent[] = []; for await (const e of it) out.push(e); return out; }
const req = (signal = new AbortController().signal, over = {}) => ({ convId: "c", messages: [{ role: "user" as const, content: "2+2?" }], model: "haiku", system: "SYS", signal, ...over });

describe("tham số CLI (đã kiểm chứng bằng --help)", () => {
  it("claude: tắt công cụ/MCP/lệnh, không lưu phiên; model + effort hợp lệ mới được thêm", () => {
    const a = claudeArgs({ model: "opus", effort: "xhigh", system: "S", web: false });
    expect(a).toEqual(["-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose", "--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config", "--tools", "", "--disallowedTools", CLAUDE_DENY_TOOLS, "--system-prompt", "S", "--model", "opus", "--effort", "xhigh"]);
    expect(claudeArgs({ model: "--dangerously-skip-permissions", effort: "ultra", system: "S", web: true })).toEqual(
      ["-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose", "--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config", "--tools", "WebSearch,WebFetch", "--disallowedTools", CLAUDE_DENY_TOOLS, "--system-prompt", "S", "--allowedTools", "WebSearch,WebFetch"]);
  });
  it("codex: read-only, không duyệt, không web/plugin/hook/config người dùng; prompt qua stdin '-' ở cuối", () => {
    const a = codexArgs({ model: "gpt-6-luna", effort: "low", web: false, cwd: "C:\\n" });
    expect(a.slice(0, 16)).toEqual(["exec", "--json", "--color", "never", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules", "-s", "read-only", "-C", "C:\\n", "-c", 'approval_policy="never"', "-c", 'web_search="disabled"']);
    for (const f of ["hooks", "plugins", "apps", "browser_use", "computer_use", "memories"]) expect(a.join(" ")).toContain(`--disable ${f}`);
    expect(a.slice(-5)).toEqual(["-m", "gpt-6-luna", "-c", 'model_reasoning_effort="low"', "-"]);
    // Không cho chèn TOML qua effort/model.
    expect(codexArgs({ model: "x\" ; y", effort: 'low"\nsandbox_mode="danger', web: true, cwd: "C:\\n" }).join(" ")).not.toMatch(/danger|x"/);
    expect(codexArgs({ web: true, cwd: "C:\\n" })).toContain('web_search="live"');
  });
  it("codex stdin: lời dặn hệ thống trong khối instructions + bản ghi hội thoại", () => {
    expect(codexStdin("Dặn", [{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }]))
      .toBe("<instructions>\nDặn\n</instructions>\n\nCuộc trò chuyện trước đó:\nNgười dùng: a\nTrợ lý: b\n\nNgười dùng: c");
  });
  it("transcript: một tin → nguyên văn; bỏ tin rỗng", () => {
    expect(transcript([{ role: "assistant", content: "" }, { role: "user", content: "hi" }])).toBe("hi");
  });
  it("trạng thái đăng nhập (đầu ra thật)", () => {
    expect(parseClaudeLogin({ code: 0, out: '{\n  "loggedIn": true,\n  "authMethod": "claude.ai"\n}' })).toBe(true);
    expect(parseClaudeLogin({ code: 1, out: '{"loggedIn": false}' })).toBe(false);
    expect(parseClaudeLogin({ code: null, out: "" })).toBe("unknown");
    expect(parseCodexLogin({ code: 0, out: "Logged in using ChatGPT" })).toBe(true);
    expect(parseCodexLogin({ code: 1, out: "WARNING: …\nNot logged in" })).toBe(false);
    expect(parseCodexLogin({ code: null, out: "" })).toBe("unknown");
  });
});

describe("provider chạy tiến trình giả (phát lại fixture thật)", () => {
  it("claude: start → delta → usage → done; prompt qua stdin, AGENT_ISLAND_INTERNAL=1, tham số đúng", async () => {
    const rec = join(tmp, "rec-claude.json");
    const p = createClaudeProvider(ctx(), deps(fakeBin({ FAKE_FIXTURE: FX("claude-ok.ndjson"), FAKE_RECORD: rec })));
    const evs = await collect(p.run(req()));
    expect(evs.map((e) => e.t)).toEqual(["start", "delta", "usage", "done"]);
    const r = JSON.parse(readFileSync(rec, "utf8"));
    expect(r.stdin).toBe("2+2?");
    expect(r.internal).toBe("1");
    expect(r.args).toContain("--strict-mcp-config");
    expect(r.args.slice(-2)).toEqual(["--model", "haiku"]);
  });
  it("codex: lỗi thật hết credit → start + error rate_limited (đúng một kết thúc)", async () => {
    const p = createCodexProvider(ctx(), { ...deps(fakeBin({ FAKE_FIXTURE: FX("codex-out-of-credits.jsonl"), FAKE_EXIT: "1" }), "Logged in using ChatGPT"), readCache: () => [] });
    const evs = await collect(p.run(req()));
    expect(evs.map((e) => e.t)).toEqual(["start", "error"]);
    expect(evs[1]).toMatchObject({ code: "rate_limited" });
  });
  it("hủy giữa chừng → error cancelled, tiến trình bị giết", async () => {
    const ctl = new AbortController();
    const p = createClaudeProvider(ctx(), deps(fakeBin({ FAKE_FIXTURE: FX("claude-multi-delta.ndjson"), FAKE_DELAY: "150" })));
    const evs: StreamEvent[] = [];
    for await (const e of p.run(req(ctl.signal))) { evs.push(e); if (e.t === "delta") ctl.abort(); }
    expect(evs.at(-1)).toMatchObject({ t: "error", code: "cancelled" });
    expect(evs.filter((e) => e.t === "done" || e.t === "error")).toHaveLength(1);
  });
  it("treo → timeout", async () => {
    const p = createClaudeProvider(ctx({ timeoutSec: 30 }), deps(fakeBin({ FAKE_HANG: "1" })));
    // timeoutSec tối thiểu 30 trong cài đặt; test đặt trực tiếp để chạy nhanh.
    const fast = createClaudeProvider({ ...ctx(), settings: () => ({ ...ASSISTANT_DEFAULTS, timeoutSec: 1.5, web: false }) }, deps(fakeBin({ FAKE_HANG: "1" })));
    void p;
    const evs = await collect(fast.run(req()));
    expect(evs.at(-1)).toMatchObject({ t: "error", code: "timeout" });
  });
  it("người dùng ngắt vòng lặp sớm → tiến trình bị dừng, không treo", async () => {
    const p = createClaudeProvider(ctx(), deps(fakeBin({ FAKE_HANG: "1", FAKE_FIXTURE: FX("claude-ok.ndjson") })));
    const t0 = Date.now();
    for await (const e of p.run(req())) if (e.t === "delta") break;
    expect(Date.now() - t0).toBeLessThan(10_000);
  });
  it("chưa cài → not_installed; chưa đăng nhập → chặn sớm, không spawn", async () => {
    expect((await collect(createClaudeProvider(ctx(), deps(null)).run(req())))[0]).toMatchObject({ t: "error", code: "not_installed" });
    let spawned = false;
    const d: CliDeps = { ...deps(fakeBin({}), "Not logged in", 1), run: async () => { spawned = true; return { code: 0, stderr: "", timedOut: false, cancelled: false, truncated: false }; } };
    const evs = await collect(createCodexProvider(ctx(), { ...d, readCache: () => [] }).run(req()));
    expect(evs).toEqual([{ t: "error", code: "not_logged_in", message: "Codex chưa đăng nhập.", hint: "codex login" }]);
    expect(spawned).toBe(false);
  });
  it("detect: version + đăng nhập, có bộ nhớ đệm; refresh() kiểm lại", async () => {
    let calls = 0;
    const d: CliDeps = { find: async () => { calls++; return fakeBin({}); }, exec: async (_e, a) => (a.includes("--version") ? { code: 0, out: "2.1.348 (Claude Code)" } : { code: 0, out: '{"loggedIn":true}' }) };
    const p = createClaudeProvider(ctx(), d);
    const st = await p.detect();
    expect(st).toMatchObject({ id: "claude", installed: true, loggedIn: true, version: "2.1.348 (Claude Code)" });
    await p.detect();
    expect(calls).toBe(1);
    p.refresh(); await p.detect();
    expect(calls).toBe(2);
  });
  it("codex: effort chỉ gửi khi model hỗ trợ", async () => {
    const rec = join(tmp, "rec-codex.json");
    const p = createCodexProvider(ctx(), { ...deps(fakeBin({ FAKE_FIXTURE: FX("codex-success.synthetic.jsonl"), FAKE_RECORD: rec }), "Logged in using ChatGPT"), readCache: () => [{ id: "m1", efforts: ["low", "high"] }] });
    await collect(p.run(req(undefined, { model: "m1", effort: "xhigh" })));
    expect(JSON.parse(readFileSync(rec, "utf8")).args.join(" ")).not.toMatch(/model_reasoning_effort/);
    const evs = await collect(p.run(req(undefined, { model: "m1", effort: "high" })));
    expect(JSON.parse(readFileSync(rec, "utf8")).args.join(" ")).toMatch(/model_reasoning_effort="high"/);
    expect(evs.at(-1)).toEqual({ t: "done", text: "2 + 2 bằng 4." });
  });
});

describe("ProviderRegistry", () => {
  const prov = (id: "claude" | "codex", st: Partial<ProviderStatus>): ChatProvider => ({
    id, detect: async () => ({ id, installed: true, loggedIn: true, ...st }), listModels: async () => [{ id: `${id}-m`, provider: id, label: "m" }], run: async function* () { /* */ },
  });
  it("gợi ý chuyển khi provider kia sẵn sàng; không gợi ý khi lỗi thường hoặc provider kia cũng hỏng", async () => {
    const r = new ProviderRegistry({ claude: prov("claude", { loggedIn: false }), codex: prov("codex", {}) });
    expect(await r.suggestion("claude", "not_logged_in", () => "gpt-x")).toMatchObject({ provider: "codex", model: "gpt-x" });
    expect(await r.suggestion("claude", "failed")).toBeUndefined();
    const r2 = new ProviderRegistry({ claude: prov("claude", {}), codex: prov("codex", { installed: false }) });
    expect(await r2.suggestion("claude", "rate_limited")).toBeUndefined();
  });
  it("statuses/models gộp cả hai; một provider ném lỗi không làm hỏng cái kia", async () => {
    const bad: ChatProvider = { ...prov("codex", {}), detect: async () => { throw new Error("x"); }, listModels: async () => { throw new Error("y"); } };
    const r = new ProviderRegistry({ claude: prov("claude", {}), codex: bad });
    expect((await r.statuses()).map((s) => [s.id, s.installed])).toEqual([["claude", true], ["codex", false]]);
    expect((await r.models()).map((m) => m.id)).toEqual(["claude-m"]);
  });
});
