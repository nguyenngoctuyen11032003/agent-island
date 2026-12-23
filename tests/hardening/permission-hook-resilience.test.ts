import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Hook thật (node hook.js / codex-hook.js) nói chuyện với một server HTTP giả.
 * Quy tắc an toàn: mọi lỗi/hết giờ/app sập => thoát 0 và KHÔNG in quyết định (terminal tự hỏi). Không bao giờ "allow" từ lỗi.
 */
const HOOKS = [
  { name: "hook.js (Claude)", file: resolve(__dirname, "../../hook/hook.js"), args: [] as string[] },
  { name: "codex-hook.js (Codex)", file: resolve(__dirname, "../../hook/codex-hook.js"), args: ["--source", "codex"] },
];

let home: string;
let server: Server | null = null;
const sockets = new Set<import("node:net").Socket>();

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "ai-hookres-"));
  mkdirSync(join(home, ".agent-island"));
  writeFileSync(join(home, ".agent-island", "token"), "tok\n");
});
afterEach(async () => {
  for (const s of sockets) s.destroy();
  sockets.clear();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
  rmSync(home, { recursive: true, force: true });
});

function listen(onReq: (req: IncomingMessage, res: ServerResponse) => void): Promise<number> {
  server = createServer((req, res) => {
    req.resume();
    req.on("end", () => onReq(req, res));
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  return new Promise((r) => server!.listen(0, "127.0.0.1", () => r((server!.address() as AddressInfo).port)));
}

const cfg = (port: number) => writeFileSync(join(home, ".agent-island", "config.json"), JSON.stringify({ port, approveFromIsland: true }));

interface Run { code: number | null; out: string; err: string; ms: number }
function run(h: (typeof HOOKS)[number], payload: object, env: Record<string, string> = {}): Promise<Run> {
  return new Promise((resolveRun) => {
    const t = Date.now();
    const p = spawn(process.execPath, [h.file, ...h.args], { env: { ...process.env, USERPROFILE: home, HOME: home, AGENT_ISLAND_HOME: "", AGENT_ISLAND_INTERNAL: "", ...env }, windowsHide: true });
    let out = ""; let err = "";
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err += c));
    p.on("close", (code) => resolveRun({ code, out, err, ms: Date.now() - t }));
    p.stdin.end(JSON.stringify(payload));
  });
}

const perm = { hook_event_name: "PermissionRequest", session_id: "s", tool_name: "Bash", tool_input: { command: "npm test" } };
const ALLOW = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });

describe.each(HOOKS)("$name: PermissionRequest khi island lỗi", (h) => {
  it("app không chạy (cổng đóng) → thoát 0, không in gì", async () => {
    cfg(1);
    const r = await run(h, perm);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
  });

  it("server đóng kết nối ngay khi nhận yêu cầu → thoát 0, không in gì", async () => {
    cfg(await listen((req) => req.socket.destroy()));
    const r = await run(h, perm);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
  });

  it("app thoát giữa lúc chờ (server đóng sau 300 ms) → thoát 0, không in gì, không kẹt", async () => {
    cfg(await listen(() => { setTimeout(() => { for (const s of sockets) s.destroy(); server?.close(); }, 300); }));
    const r = await run(h, perm);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
    expect(r.ms).toBeLessThan(8000);
  });

  it("đã gửi header 200 rồi kết nối bị reset giữa thân (app chết khi đang ghi) → thoát 0, không in gì", async () => {
    cfg(await listen((_req, res) => {
      res.writeHead(200, { "content-length": "500" });
      res.write('{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decis');
      setTimeout(() => res.socket?.destroy(), 100);
    }));
    const r = await run(h, perm);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
  });

  it.each([500, 503, 401, 429, 403])("mã %i → thoát 0, không in gì", async (code) => {
    cfg(await listen((_req, res) => { res.writeHead(code); res.end(ALLOW); }));
    const r = await run(h, perm);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
  });

  it("không phản hồi quá hạn (đặt hạn ngắn bằng biến môi trường) → thoát 0, không in gì, không bao giờ allow", async () => {
    cfg(await listen(() => { /* treo */ }));
    const r = await run(h, perm, { AGENT_ISLAND_DECISION_TIMEOUT_MS: "400" });
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
    expect(r.ms).toBeLessThan(8000);
  });

  it("biến môi trường không thể kéo dài hạn quá 590 s (chặn giá trị phi lý)", async () => {
    cfg(await listen((_req, res) => { res.writeHead(200); res.end(ALLOW); }));
    const r = await run(h, perm, { AGENT_ISLAND_DECISION_TIMEOUT_MS: "99999999999" });
    expect(r.code).toBe(0);
    expect(r.out).toBe(ALLOW);
  });

  it.each([
    ["rỗng", ""],
    ["{}", "{}"],
    ["văn bản", "allow"],
    ["JSON hỏng", '{"hookSpecificOutput":'],
    ["sai sự kiện", JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", decision: { behavior: "allow" } } })],
    ["hành vi lạ", JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "yes" } } })],
    ["thiếu decision", JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest" } })],
    ["mảng", "[]"],
  ])("200 nhưng thân %s → không in gì (chỉ quyết định hợp lệ mới được in)", async (_n, body) => {
    cfg(await listen((_req, res) => { res.writeHead(200); res.end(body); }));
    const r = await run(h, perm);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
  });

  it("quyết định hợp lệ → in đúng JSON, thoát 0", async () => {
    cfg(await listen((_req, res) => { res.writeHead(200); res.end(ALLOW); }));
    const r = await run(h, perm);
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(JSON.parse(r.out)).toEqual(JSON.parse(ALLOW));
  });

  it("deny hợp lệ → in deny kèm message", async () => {
    const deny = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "không" } } });
    cfg(await listen((_req, res) => { res.writeHead(200); res.end(deny); }));
    const r = await run(h, perm);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out).hookSpecificOutput.decision).toMatchObject({ behavior: "deny", message: "không" });
  });

  it("tắt 'duyệt từ island' → không kết nối server, không in gì", async () => {
    let hits = 0;
    const port = await listen((_req, res) => { hits++; res.writeHead(200); res.end(ALLOW); });
    writeFileSync(join(home, ".agent-island", "config.json"), JSON.stringify({ port, approveFromIsland: false }));
    const r = await run(h, perm);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
    expect(hits).toBe(0);
  });
});

describe("hook.js: giữ hành vi riêng của Claude", () => {
  it("updatedPermissions / updatedInput của quyết định hợp lệ đi qua nguyên vẹn", async () => {
    const full = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow", updatedPermissions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test" }] }], updatedInput: { answers: { Q: "A" } } } } });
    cfg(await listen((_req, res) => { res.writeHead(200); res.end(full); }));
    const r = await run(HOOKS[0]!, perm);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out)).toEqual(JSON.parse(full));
  });
});
