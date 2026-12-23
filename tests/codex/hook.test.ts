import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sanitizeCodexDecision } from "../../src/adapters/codex";

const HOOK = resolve(__dirname, "../../hook/codex-hook.js");
const hookMod = createRequire(__filename)(HOOK) as { sanitizeDecision(raw: string): string };

let home: string;
let server: Server | null = null;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "codex-hook-home-")); mkdirSync(join(home, ".agent-island")); writeFileSync(join(home, ".agent-island", "token"), "tok-123\n"); });
afterEach(async () => { await new Promise<void>((r) => (server ? server.close(() => r()) : r())); server = null; rmSync(home, { recursive: true, force: true }); });

const config = (c: Record<string, unknown>) => writeFileSync(join(home, ".agent-island", "config.json"), JSON.stringify(c));
type Got = { url: string; token: string; body: { agent: string; payload: Record<string, unknown> } };
function listen(onReq: (g: Got, res: ServerResponse) => void): Promise<number> {
  server = createServer((req: IncomingMessage, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => onReq({ url: req.url ?? "", token: String(req.headers["x-agent-island-token"] ?? ""), body: JSON.parse(b) }, res));
  });
  return new Promise((r) => server!.listen(0, "127.0.0.1", () => r((server!.address() as AddressInfo).port)));
}
function runHook(stdin: string): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((r) => {
    const p = spawn(process.execPath, [HOOK, "--source", "codex"], { env: { ...process.env, USERPROFILE: home, HOME: home, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "" }, windowsHide: true });
    let out = ""; let err = "";
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err += c));
    p.on("close", (code) => r({ code, out, err }));
    p.stdin.end(stdin);
  });
}
const base = { session_id: "s1", cwd: "D:\\w", transcript_path: null, model: "m", permission_mode: "default", turn_id: "t" };

describe("codex-hook.js (chạy thật bằng node)", () => {
  it("gửi sự kiện tới /event kèm token, agent=codex, thoát 0, không in gì", async () => {
    const got: Got[] = [];
    config({ port: await listen((g, res) => { got.push(g); res.writeHead(200); res.end("{}"); }) });
    const r = await runHook(JSON.stringify({ ...base, hook_event_name: "SessionStart", source: "startup" }));
    expect(r).toEqual({ code: 0, out: "", err: "" });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ url: "/event", token: "tok-123", body: { agent: "codex", payload: { hook_event_name: "SessionStart" } } });
  });

  it("app không chạy → ghi spool, vẫn thoát 0 và im lặng", async () => {
    config({ port: 9 }); // cổng discard: không có server
    const r = await runHook(JSON.stringify({ ...base, hook_event_name: "Stop" }));
    expect(r).toEqual({ code: 0, out: "", err: "" });
    const line = JSON.parse(readFileSync(join(home, ".agent-island", "spool.ndjson"), "utf8").trim());
    expect(line).toMatchObject({ v: 1, agent: "codex", payload: { hook_event_name: "Stop" } });
  });

  it("stdin rác / rỗng → thoát 0, không gửi", async () => {
    let hits = 0;
    config({ port: await listen((_g, res) => { hits++; res.end("{}"); }) });
    expect(await runHook("không phải json")).toEqual({ code: 0, out: "", err: "" });
    expect(await runHook("")).toEqual({ code: 0, out: "", err: "" });
    expect(hits).toBe(0);
  });

  it("PermissionRequest khi TẮT duyệt từ island → không gửi, không in (Codex tự hỏi)", async () => {
    let hits = 0;
    config({ port: await listen((_g, res) => { hits++; res.end("{}"); }), approveFromIsland: false });
    expect(await runHook(JSON.stringify({ ...base, hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "ls" } }))).toEqual({ code: 0, out: "", err: "" });
    expect(hits).toBe(0);
  });

  it("hai yêu cầu quyền song song không lẫn; trả lời được lọc đúng schema Codex", async () => {
    const pending = new Map<string, ServerResponse>();
    let release!: () => void;
    const both = new Promise<void>((r) => (release = r));
    const port = await listen((g, res) => { pending.set(String(g.body.payload.session_id), res); if (pending.size === 2) release(); });
    config({ port, approveFromIsland: true });
    const a = runHook(JSON.stringify({ ...base, session_id: "A", hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "ls" } }));
    const b = runHook(JSON.stringify({ ...base, session_id: "B", hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: "rm -rf x" } }));
    await both;
    // Trả B trước, A sau; A kèm trường kiểu Claude mà Codex không nhận.
    pending.get("B")!.end(JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "không" } } }));
    pending.get("A")!.end(JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedPermissions: [{}] } } }));
    const [ra, rb] = await Promise.all([a, b]);
    expect(JSON.parse(ra.out)).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
    expect(JSON.parse(rb.out)).toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "không" } } });
    expect([ra.code, rb.code]).toEqual([0, 0]);
  });

  it("app trả '{}' (để terminal quyết) hoặc lỗi → không in gì", async () => {
    config({ port: await listen((_g, res) => res.end("{}")), approveFromIsland: true });
    expect((await runHook(JSON.stringify({ ...base, hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: {} }))).out).toBe("");
  });
});

describe("sanitizeDecision của hook trùng khớp bản TS", () => {
  it.each([
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedInput: {} } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny" } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "x" } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "ask" } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "dòng 1\n\n  dòng 2\t\tx" } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "x".repeat(500) } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "   " } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: 42 } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", message: "bỏ qua" } } }),
    JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest" } }),
    JSON.stringify([]), "null", "",
    "{}", "rác",
  ])("%s", (raw) => expect(hookMod.sanitizeDecision(raw)).toBe(sanitizeCodexDecision(raw)));
});
