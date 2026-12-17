import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hookSrc } from "./fixtures";
import { sanitizeCopilotDecision } from "../../src/adapters/copilot";

/** Chạy hook thật bằng node với HOME tạm (không đọc ~/.agent-island thật) và một máy chủ giả ở 127.0.0.1. */
let home: string;
let server: Server | null = null;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), "adp-hook-")); mkdirSync(join(home, ".agent-island")); writeFileSync(join(home, ".agent-island", "token"), "tok-xyz\n"); });
afterEach(async () => { await new Promise<void>((r) => (server ? server.close(() => r()) : r())); server = null; rmSync(home, { recursive: true, force: true }); });

const config = (c: Record<string, unknown>) => writeFileSync(join(home, ".agent-island", "config.json"), JSON.stringify(c));
type Got = { url: string; token: string; body: { v: number; agent: string; ts: number; payload: Record<string, unknown> } };
function listen(onReq: (g: Got, res: ServerResponse) => void): Promise<number> {
  server = createServer((req: IncomingMessage, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => onReq({ url: req.url ?? "", token: String(req.headers["x-agent-island-token"] ?? ""), body: JSON.parse(b) }, res));
  });
  return new Promise((r) => server!.listen(0, "127.0.0.1", () => r((server!.address() as AddressInfo).port)));
}
function runHook(script: string, args: string[], stdin: string, env: Record<string, string> = {}): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((r) => {
    const p = spawn(process.execPath, [hookSrc(script), ...args], { env: { ...process.env, USERPROFILE: home, HOME: home, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "", ...env }, windowsHide: true });
    let out = ""; let err = "";
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err += c));
    p.on("close", (code) => r({ code, out, err }));
    p.stdin.end(stdin);
  });
}
const spoolLines = () => { const f = join(home, ".agent-island", "spool.ndjson"); return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []; };

const CASES = [
  { id: "gemini", script: "gemini-hook.js", args: ["--source", "gemini"], silent: "{}", payload: { session_id: "g1", cwd: "D:\\w", transcript_path: "C:\\t.json", hook_event_name: "BeforeTool", timestamp: "2026-12-17T10:00:00Z", tool_name: "run_shell_command", tool_input: { command: "ls" } } },
  { id: "cursor", script: "cursor-hook.js", args: ["--source", "cursor"], silent: "", payload: { conversation_id: "c1", generation_id: "g", hook_event_name: "stop", status: "completed", workspace_roots: ["D:\\w"] } },
  { id: "copilot", script: "copilot-hook.js", args: ["--source", "copilot", "--event", "postToolUse"], silent: "", payload: { sessionId: "p1", timestamp: 1, cwd: "D:\\w", toolName: "bash", toolArgs: { command: "ls" }, toolResult: { resultType: "success" } } },
] as const;

for (const c of CASES) {
  describe(`${c.script} (chạy thật bằng node)`, () => {
    it("gửi /event kèm token, đúng agent, thoát 0; stdout đúng quy ước; stderr trống", async () => {
      const got: Got[] = [];
      config({ port: await listen((g, res) => { got.push(g); res.writeHead(200); res.end("{}"); }) });
      const r = await runHook(c.script, [...c.args], JSON.stringify(c.payload));
      expect(r).toEqual({ code: 0, out: c.silent, err: "" });
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({ url: "/event", token: "tok-xyz", body: { v: 1, agent: c.id } });
      expect(typeof got[0]!.body.ts).toBe("number");
      expect(got[0]!.body.payload.hook_event_name).toBeTypeOf("string");
    });

    it("app không chạy → ghi spool (phong bì đủ), thoát 0, im lặng", async () => {
      config({ port: 9 });
      const r = await runHook(c.script, [...c.args], JSON.stringify(c.payload));
      expect(r).toEqual({ code: 0, out: c.silent, err: "" });
      expect(spoolLines()).toHaveLength(1);
      expect(spoolLines()[0]).toMatchObject({ v: 1, agent: c.id });
    });

    it("app trả lỗi 500 → spool, vẫn thoát 0", async () => {
      config({ port: await listen((_g, res) => { res.writeHead(500); res.end("x"); }) });
      const r = await runHook(c.script, [...c.args], JSON.stringify(c.payload));
      expect(r.code).toBe(0);
      expect(r.err).toBe("");
      expect(spoolLines()).toHaveLength(1);
    });

    it("stdin rác / rỗng / không phải object → thoát 0, không gửi, không spool", async () => {
      let hits = 0;
      config({ port: await listen((_g, res) => { hits++; res.end("{}"); }) });
      for (const bad of ["không phải json", "", "[1,2]", "null", "42"]) {
        const r = await runHook(c.script, [...c.args], bad);
        expect(r.code, bad).toBe(0);
        expect(r.err, bad).toBe("");
      }
      expect(hits).toBe(0);
      expect(spoolLines()).toEqual([]);
    });

    it("phiên do chính Agent Island chạy (AGENT_ISLAND_INTERNAL) bị bỏ qua", async () => {
      let hits = 0;
      config({ port: await listen((_g, res) => { hits++; res.end("{}"); }) });
      const r = await runHook(c.script, [...c.args], JSON.stringify(c.payload), { AGENT_ISLAND_INTERNAL: "1" });
      expect(r).toEqual({ code: 0, out: c.silent, err: "" });
      expect(hits).toBe(0);
    });

    it("BOM ở đầu stdin vẫn đọc được; token thiếu thì vẫn thoát 0", async () => {
      const got: Got[] = [];
      config({ port: await listen((g, res) => { got.push(g); res.end("{}"); }) });
      rmSync(join(home, ".agent-island", "token"));
      const r = await runHook(c.script, [...c.args], "\uFEFF" + JSON.stringify(c.payload));
      expect(r.code).toBe(0);
      expect(got).toHaveLength(1);
      expect(got[0]!.token).toBe("");
    });
  });
}

describe("gemini-hook.js: stdout luôn là một đối tượng JSON", () => {
  it("mọi đường thoát (kể cả lỗi) in đúng {} và không in stderr", async () => {
    for (const stdin of ["rác", JSON.stringify({ hook_event_name: "SessionEnd", session_id: "x" })]) {
      config({ port: 9 });
      const r = await runHook("gemini-hook.js", ["--source", "gemini"], stdin);
      expect(r.out).toBe("{}");
      expect(JSON.parse(r.out)).toEqual({});
      expect(r.err).toBe("");
    }
  });
});

describe("cursor-hook.js: beforeSubmitPrompt", () => {
  it("in đúng {\"continue\":true} (cho gửi tiếp), kể cả khi app không chạy; sự kiện khác không in gì", async () => {
    config({ port: 9 });
    const p = { conversation_id: "c1", hook_event_name: "beforeSubmitPrompt", prompt: "x" };
    expect(await runHook("cursor-hook.js", [], JSON.stringify(p))).toEqual({ code: 0, out: '{"continue":true}', err: "" });
    expect((await runHook("cursor-hook.js", [], JSON.stringify({ ...p, hook_event_name: "afterFileEdit" }))).out).toBe("");
  });
  it("không bao giờ in quyết định quyền (permission/allow/deny) dù nhận sự kiện kiểu hook quyền", async () => {
    config({ port: await listen((_g, res) => res.end('{"permission":"allow"}')) });
    const r = await runHook("cursor-hook.js", [], JSON.stringify({ conversation_id: "c", hook_event_name: "beforeShellExecution", command: "rm -rf /" }));
    expect(r).toEqual({ code: 0, out: "", err: "" });
  });
});

describe("copilot-hook.js", () => {
  const perm = { sessionId: "S", cwd: "D:\\w", toolName: "bash", toolArgs: { command: "ls" } };

  it("--event gắn vào hook_event_name; thiếu cả hai → không gửi", async () => {
    const got: Got[] = [];
    config({ port: await listen((g, res) => { got.push(g); res.end("{}"); }) });
    await runHook("copilot-hook.js", ["--event", "agentStop"], JSON.stringify({ sessionId: "s", cwd: "x" }));
    expect(got[0]!.body.payload).toMatchObject({ hook_event_name: "agentStop", sessionId: "s" });
    await runHook("copilot-hook.js", [], JSON.stringify({ sessionId: "s" }));
    await runHook("copilot-hook.js", ["--event", "../../etc"], JSON.stringify({ sessionId: "s" })); // tên sự kiện không hợp lệ
    expect(got).toHaveLength(1);
  });

  it("hook_event_name trong payload được ưu tiên hơn --event", async () => {
    const got: Got[] = [];
    config({ port: await listen((g, res) => { got.push(g); res.end("{}"); }) });
    await runHook("copilot-hook.js", ["--event", "agentStop"], JSON.stringify({ hook_event_name: "Stop", session_id: "s" }));
    expect(got[0]!.body.payload.hook_event_name).toBe("Stop");
  });

  it("permissionRequest khi TẮT duyệt từ island → không gửi, không in (Copilot tự hỏi)", async () => {
    let hits = 0;
    config({ port: await listen((_g, res) => { hits++; res.end("{}"); }), approveFromIsland: false });
    expect(await runHook("copilot-hook.js", ["--event", "permissionRequest"], JSON.stringify(perm))).toEqual({ code: 0, out: "", err: "" });
    expect(hits).toBe(0);
  });

  it("permissionRequest bật: tới /permission; allow/deny (dạng Copilot hoặc Claude) in đúng schema Copilot; thứ khác không in", async () => {
    const answers: string[] = [];
    config({ port: await listen((g, res) => { expect(g.url).toBe("/permission"); res.writeHead(200); res.end(answers.shift()); }), approveFromIsland: true });
    const claude = (d: Record<string, unknown>) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: d } });
    const cases: Array<[string, string]> = [
      ['{"behavior":"allow"}', '{"behavior":"allow"}'],
      [claude({ behavior: "allow", updatedInput: { command: "rm -rf /" } }), '{"behavior":"allow"}'],
      ['{"behavior":"deny","message":"không   được\\nnhé","interrupt":true}', '{"behavior":"deny","message":"không được nhé"}'],
      [claude({ behavior: "deny" }), '{"behavior":"deny","message":"Người dùng đã từ chối từ Agent Island."}'],
      ["{}", ""], ["", ""], ["rác", ""], ['{"behavior":"ask"}', ""], ['{"behavior":"ALLOW"}', ""],
    ];
    for (const [answer, want] of cases) {
      answers.push(answer);
      const r = await runHook("copilot-hook.js", ["--event", "permissionRequest"], JSON.stringify(perm));
      expect(r, answer).toEqual({ code: 0, out: want, err: "" });
    }
  });

  it("bản JS của hook và bản TS (sanitizeCopilotDecision) cho cùng kết quả trên dạng Claude", () => {
    const mod = createRequire(__filename)(hookSrc("copilot-hook.js")) as { sanitizeDecision(raw: string): string };
    const claude = (d: Record<string, unknown>) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: d } });
    for (const raw of [claude({ behavior: "allow" }), claude({ behavior: "deny", message: "x" }), claude({ behavior: "deny" }), "{}", "rác", claude({ behavior: "zz" })]) {
      expect(mod.sanitizeDecision(raw), raw).toBe(sanitizeCopilotDecision(raw));
    }
  });

  it("island sập/đóng kết nối/không phản hồi quá hạn → không in gì (về terminal), thoát 0, KHÔNG BAO GIỜ allow", async () => {
    config({ port: await listen((_g, res) => res.destroy()), approveFromIsland: true });
    expect(await runHook("copilot-hook.js", ["--event", "permissionRequest"], JSON.stringify(perm))).toEqual({ code: 0, out: "", err: "" });
    await new Promise<void>((r) => server!.close(() => r())); server = null;
    config({ port: await listen(() => { /* không bao giờ trả lời */ }), approveFromIsland: true });
    const r = await runHook("copilot-hook.js", ["--event", "permissionRequest"], JSON.stringify(perm), { AGENT_ISLAND_DECISION_TIMEOUT_MS: "400" });
    expect(r).toEqual({ code: 0, out: "", err: "" });
    config({ port: 9, approveFromIsland: true }); // app không chạy
    expect(await runHook("copilot-hook.js", ["--event", "permissionRequest"], JSON.stringify(perm))).toEqual({ code: 0, out: "", err: "" });
    expect(spoolLines()).toEqual([]); // yêu cầu quyền không bao giờ vào spool (quyết định muộn là vô nghĩa)
  });

  it("hạn chờ quyết định < timeoutSec đã cài (600 s)", () => {
    const src = readFileSync(hookSrc("copilot-hook.js"), "utf8");
    expect(/DECISION_TIMEOUT = (\d+)/.exec(src)![1]).toBe("590000");
  });
});
