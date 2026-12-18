import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttp, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, mapGuardResult, parsePort, RULES, TOOLS, validateArgs, type PostFn } from "../../src/mcp/cu-server";

const SRC = join(__dirname, "../../src/mcp/cu-server/index.ts");
const TOKEN = "tok_" + "x7Qp2LmZ9vA4sD8w".repeat(2);
const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

let dir = "";
let script = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "ai-cu-mcp-"));
  script = join(dir, "cu-mcp.js");
  const out = ts.transpileModule(readFileSync(SRC, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  writeFileSync(script, out.outputText);
});
afterAll(() => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* bỏ qua */ } });

// ---------------------------------------------------------------- người gác giả

interface Seen { auth: string | undefined; ct: string | undefined; url: string; method: string; body: { tool: string; args: unknown } | null }
type Scenario = (b: { tool: string; args: unknown }) => { status?: number; json?: unknown; raw?: string };

function fakeGuard(token: string, scenario: Scenario) {
  const seen: Seen[] = [];
  const server: Server = createHttp((req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      let body: Seen["body"] = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* để null */ }
      seen.push({ auth: req.headers.authorization, ct: req.headers["content-type"], url: req.url ?? "", method: req.method ?? "", body });
      if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end("{}"); return; }
      const r = scenario(body ?? { tool: "", args: null });
      res.writeHead(r.status ?? 200, { "Content-Type": "application/json" });
      res.end(r.raw ?? JSON.stringify(r.json ?? { ok: true, text: "OK" }));
    });
  });
  return new Promise<{ port: number; seen: Seen[]; close(): Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ port: (server.address() as AddressInfo).port, seen, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) }));
  });
}

const defaultScenario: Scenario = ({ tool }) => tool === "screenshot"
  ? { json: { ok: true, text: "Screenshot 1x1.", image: { data: PNG_1X1, mimeType: "image/png", width: 1, height: 1 } } }
  : { json: { ok: true, text: `done ${tool}` } };

// ---------------------------------------------------------------- khách stdio

class Client {
  readonly proc: ChildProcessWithoutNullStreams;
  stdout = "";
  stderr = "";
  private lines: string[] = [];
  private waiters: Array<() => void> = [];
  private buf = "";
  private nextId = 1;
  exited: Promise<number | null>;

  constructor(args: string[], env: Record<string, string | undefined>) {
    this.proc = spawn(process.execPath, [script, ...args], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } as NodeJS.ProcessEnv, windowsHide: true });
    this.proc.stdout.setEncoding("utf8");
    this.proc.stderr.setEncoding("utf8");
    this.proc.stdout.on("data", (c: string) => {
      this.stdout += c; this.buf += c;
      let i: number;
      while ((i = this.buf.indexOf("\n")) >= 0) { this.lines.push(this.buf.slice(0, i)); this.buf = this.buf.slice(i + 1); }
      this.waiters.splice(0).forEach((w) => w());
    });
    this.proc.stderr.on("data", (c: string) => { this.stderr += c; });
    this.proc.stdin.on("error", () => { /* tiến trình đã thoát */ });
    this.exited = new Promise((r) => this.proc.on("exit", (code) => r(code)));
  }

  send(raw: string) { this.proc.stdin.write(raw + "\n"); }
  async line(timeoutMs = 20_000): Promise<unknown> {
    const t0 = Date.now();
    while (this.lines.length === 0) {
      if (Date.now() - t0 > timeoutMs) throw new Error("hết giờ chờ dòng từ MCP server");
      await new Promise<void>((r) => { this.waiters.push(r); setTimeout(r, 200); });
    }
    return JSON.parse(this.lines.shift()!);
  }
  async call(method: string, params?: unknown): Promise<any> {
    const id = this.nextId++;
    this.send(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) }));
    const r = (await this.line()) as { id: unknown };
    expect(r.id).toBe(id);
    return r;
  }
  async tool(name: string, args: unknown) { return (await this.call("tools/call", { name, arguments: args })).result; }
  kill() { try { this.proc.kill(); } catch { /* đã thoát */ } }
}

const clients: Client[] = [];
const spawnClient = (args: string[], env: Record<string, string | undefined>) => { const c = new Client(args, env); clients.push(c); return c; };
afterAll(() => clients.forEach((c) => c.kill()));

// ================================================================ tiến trình thật

describe("MCP server (tiến trình node thật, stdio)", () => {
  it("initialize → initialized → tools/list → screenshot (ảnh) → click (người gác nhận đúng body)", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      const init = await c.call("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } });
      expect(init.result.protocolVersion).toBe("2025-03-26");
      expect(init.result.serverInfo.name).toBe("agent-island-cu");
      expect(init.result.capabilities).toEqual({ tools: {} });
      expect(init.result.instructions).toContain("screenshot");
      c.send(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));

      const list = (await c.call("tools/list")).result.tools as Array<{ name: string; description: string; inputSchema: any }>;
      expect(list.map((t) => t.name).sort()).toEqual(["click", "double_click", "drag", "focus_window", "key", "list_windows", "move", "open_app", "right_click", "screenshot", "scroll", "type_text", "wait"]);
      for (const t of list) {
        expect(t.description.length).toBeGreaterThan(40);
        expect(t.inputSchema.type).toBe("object");
        expect(t.inputSchema.additionalProperties).toBe(false);
      }

      const shot = await c.tool("screenshot", {});
      expect(shot.isError).toBeUndefined();
      expect(shot.content[0]).toEqual({ type: "text", text: "Screenshot 1x1." });
      expect(shot.content[1]).toEqual({ type: "image", data: PNG_1X1, mimeType: "image/png" });

      const click = await c.tool("click", { x: 120, y: 45, button: "right" });
      expect(click.content[0].text).toBe("done click");

      expect(g.seen).toHaveLength(2);
      for (const s of g.seen) { expect(s.method).toBe("POST"); expect(s.url).toBe("/v1/action"); expect(s.auth).toBe(`Bearer ${TOKEN}`); expect(s.ct).toBe("application/json"); }
      expect(g.seen[0]!.body).toEqual({ tool: "screenshot", args: {} });
      expect(g.seen[1]!.body).toEqual({ tool: "click", args: { x: 120, y: 45, button: "right" } });

      // token không bao giờ xuất hiện ở stdout/stderr, cũng không nằm trong argv
      expect(c.stdout).not.toContain(TOKEN);
      expect(c.stderr).not.toContain(TOKEN);
    } finally { c.kill(); await g.close(); }
  });

  it("người gác từ chối (ok:false) → isError có mã + gợi ý thử lại", async () => {
    const g = await fakeGuard(TOKEN, () => ({ json: { ok: false, code: "rate-limited", message: "Too fast.", retryAfterMs: 1200 } }));
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      const r = await c.tool("move", { x: 1, y: 2 });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toContain("[rate-limited] Too fast.");
      expect(r.content[0].text).toContain("1200");
    } finally { c.kill(); await g.close(); }
  });

  it("token sai → isError thân thiện, không lộ token", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const wrong = "WRONG_" + "q".repeat(30);
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: wrong });
    try {
      const r = await c.tool("screenshot", {});
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/not active|expired|stopped/i);
      expect(JSON.stringify(r)).not.toContain(wrong);
      expect(c.stdout).not.toContain(wrong);
      expect(c.stderr).not.toContain(wrong);
    } finally { c.kill(); await g.close(); }
  });

  it("người gác đã tắt (ECONNREFUSED) → isError thân thiện", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const port = g.port;
    await g.close();
    const c = spawnClient(["--port", String(port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      const r = await c.tool("screenshot", {});
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/not active/i);
      expect(r.content[0].text).toMatch(/do not retry/i);
      expect(JSON.stringify(r)).not.toContain(TOKEN);
    } finally { c.kill(); }
  });

  it("thiếu token → vẫn initialize/tools/list được; gọi công cụ → isError nói rõ chưa có phiên", async () => {
    const c = spawnClient(["--port", "9"], {});
    try {
      expect((await c.call("tools/list")).result.tools).toHaveLength(13);
      const r = await c.tool("screenshot", {});
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/no active/i);
    } finally { c.kill(); }
  });

  it("HTTP 429 / 500 / trả lời không phải JSON → isError, không treo", async () => {
    let mode = 0;
    const g = await fakeGuard(TOKEN, () => (mode === 0 ? { status: 429, raw: "{}" } : mode === 1 ? { status: 500, raw: "boom" } : { raw: "<html>" }));
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      for (mode = 0; mode < 3; mode++) {
        const r = await c.tool("wait", { ms: 1 });
        expect(r.isError).toBe(true);
      }
    } finally { c.kill(); await g.close(); }
  });

  it("giao thức: ping, method lạ (-32601), JSON hỏng (-32700), dòng rỗng bỏ qua, notification không được trả lời, mảng (batch) bị từ chối", async () => {
    const c = spawnClient(["--port", "9"], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      expect((await c.call("ping")).result).toEqual({});
      const unk = await c.call("resources/list");
      expect(unk.error.code).toBe(-32601);
      c.send("");
      c.send("   ");
      c.send("{khong phai json");
      const bad = (await c.line()) as any;
      expect(bad.error.code).toBe(-32700);
      expect(bad.id).toBeNull();
      c.send(JSON.stringify({ jsonrpc: "2.0", method: "nao-do-la" })); // notification lạ: im lặng
      c.send(JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }]));
      expect(((await c.line()) as any).error.code).toBe(-32600);
      // sau chuỗi trên, ping kế tiếp vẫn là tin NGAY SAU (không có tin thừa từ dòng rỗng/notification)
      expect((await c.call("ping")).result).toEqual({});
      const badParams = await c.call("tools/call", { arguments: {} });
      expect(badParams.error.code).toBe(-32602);
      expect((await c.call("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion).toBe("2025-06-18");
    } finally { c.kill(); }
  });

  it("công cụ lạ / tham số sai → isError, người gác KHÔNG bị gọi", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      expect((await c.tool("format_disk", {})).isError).toBe(true);
      expect((await c.tool("click", { x: "1", y: 2 })).isError).toBe(true);
      expect((await c.tool("type_text", { text: "a".repeat(4001) })).isError).toBe(true);
      expect(g.seen).toHaveLength(0);
    } finally { c.kill(); await g.close(); }
  });

  it("chữ Unicode tiếng Việt đi nguyên vẹn tới người gác", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      const text = "Xin chào, Việt Nam! ôấềữ 😀";
      await c.tool("type_text", { text });
      expect((g.seen[0]!.body!.args as { text: string }).text).toBe(text);
    } finally { c.kill(); await g.close(); }
  });

  it("stdin đóng → thoát mã 0", async () => {
    const c = spawnClient(["--port", "9"], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    await c.call("ping");
    c.proc.stdin.end();
    expect(await c.exited).toBe(0);
  });

  it("thiếu / sai --port → thoát mã ≠ 0, thông báo ở stderr, stdout trống", async () => {
    for (const args of [[], ["--port"], ["--port", "0"], ["--port", "70000"], ["--port", "abc"]]) {
      const c = spawnClient(args, { AGENT_ISLAND_CU_TOKEN: TOKEN });
      const code = await c.exited;
      expect(code).not.toBe(0);
      expect(c.stderr).toMatch(/--port/);
      expect(c.stdout).toBe("");
      expect(c.stderr).not.toContain(TOKEN);
    }
  });

  it("token chỉ nhận qua biến môi trường: đưa vào argv không có tác dụng", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const c = spawnClient(["--port", String(g.port), "--token", TOKEN], {});
    try {
      const r = await c.tool("screenshot", {});
      expect(r.isError).toBe(true);
      expect(g.seen).toHaveLength(0);
    } finally { c.kill(); await g.close(); }
  });
});

// ================================================================ hàm thuần

describe("hàm thuần của cu-server", () => {
  it("TOOLS: đủ 13 công cụ, tên duy nhất, schema đóng, toạ độ là integer có biên", () => {
    expect(TOOLS).toHaveLength(13);
    expect(new Set(TOOLS.map((t) => t.name)).size).toBe(13);
    for (const t of TOOLS) {
      expect(t.inputSchema.additionalProperties).toBe(false);
      for (const r of t.inputSchema.required ?? []) expect(t.inputSchema.properties[r]).toBeDefined();
    }
    const click = TOOLS.find((t) => t.name === "click")!;
    expect(click.inputSchema.properties.x).toMatchObject({ type: "integer", minimum: 0 });
    expect(TOOLS.find((t) => t.name === "screenshot")!.description).toContain(RULES);
    expect(RULES).toMatch(/password/i);
    expect(RULES).toMatch(/untrusted/i);
  });

  it("validateArgs: kiểu, thiếu/thừa trường, biên, ràng buộc riêng", () => {
    expect(validateArgs("click", { x: 1, y: 2 })).toBeNull();
    expect(validateArgs("click", { x: 1.5, y: 2 })).toMatch(/integer/);
    expect(validateArgs("click", { x: 1 })).toMatch(/missing/);
    expect(validateArgs("click", { x: 1, y: 2, z: 3 })).toMatch(/unexpected/);
    expect(validateArgs("click", { x: -1, y: 2 })).toMatch(/>=/);
    expect(validateArgs("click", { x: 1, y: 2, button: "side" })).toMatch(/one of/);
    expect(validateArgs("click", "x")).toMatch(/object/);
    expect(validateArgs("scroll", { direction: "down" })).toBeNull();
    expect(validateArgs("scroll", { direction: "down", amount: 31 })).toMatch(/<=/);
    expect(validateArgs("scroll", { direction: "down", x: 5 })).toMatch(/both/);
    expect(validateArgs("scroll", { direction: "down", x: 5, y: 6 })).toBeNull();
    expect(validateArgs("wait", { ms: 10_001 })).toMatch(/<=/);
    expect(validateArgs("wait", { ms: 10_000 })).toBeNull();
    expect(validateArgs("type_text", { text: "a".repeat(4000) })).toBeNull();
    expect(validateArgs("type_text", { text: "a".repeat(4001) })).toMatch(/too long/);
    expect(validateArgs("type_text", { text: 5 })).toMatch(/string/);
    expect(validateArgs("key", { keys: "ctrl+shift+t" })).toBeNull();
    expect(validateArgs("key", { keys: "a+b+c+d+e+f+g" })).toMatch(/1 to 6/);
    expect(validateArgs("key", { keys: "ctrl++" })).toMatch(/1 to 6/);
    expect(validateArgs("open_app", { name: "" })).toMatch(/empty/);
    expect(validateArgs("focus_window", {})).toMatch(/exactly one/);
    expect(validateArgs("focus_window", { id: 1, title: "x" })).toMatch(/exactly one/);
    expect(validateArgs("focus_window", { title: "Paint" })).toBeNull();
    expect(validateArgs("list_windows", {})).toBeNull();
    expect(validateArgs("list_windows", { a: 1 })).toMatch(/unexpected/);
    expect(validateArgs("nope", {})).toMatch(/unknown/);
  });

  it("mapGuardResult: ok có/không ảnh, lỗi, trả lời lạ", () => {
    expect(mapGuardResult({ ok: true, text: "hi" })).toEqual({ content: [{ type: "text", text: "hi" }] });
    const withImg = mapGuardResult({ ok: true, text: "s", image: { data: "AAA", mimeType: "image/png", width: 1, height: 1 } });
    expect(withImg.content[1]).toEqual({ type: "image", data: "AAA", mimeType: "image/png" });
    const err = mapGuardResult({ ok: false, code: "denied", message: "User said no." });
    expect(err.isError).toBe(true);
    expect(err.content[0]!.text).toBe("[denied] User said no.");
    expect(mapGuardResult("rác").isError).toBe(true);
    expect(mapGuardResult({ ok: "yes" }).isError).toBe(true);
  });

  it("parsePort", () => {
    expect(parsePort(["--port", "8080"])).toBe(8080);
    expect(parsePort(["--port=65535"])).toBe(65535);
    expect(parsePort(["--port", "0"])).toBeNull();
    expect(parsePort(["--port", "65536"])).toBeNull();
    expect(parsePort(["--port", "1e3"])).toBeNull();
    expect(parsePort([])).toBeNull();
  });

  it("createServer.handleMessage với post giả: gọi đúng công cụ + tham số; post ném lỗi → isError; notification → null", async () => {
    const calls: Array<[string, unknown]> = [];
    const post: PostFn = async (t, a) => { calls.push([t, a]); if (t === "wait") throw new Error("hỏng"); return { content: [{ type: "text", text: "ok" }] }; };
    const s = createServer({ post });
    const r = await s.handleMessage({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "drag", arguments: { start_x: 1, start_y: 2, end_x: 3, end_y: 4 } } });
    expect(r).toEqual({ jsonrpc: "2.0", id: 7, result: { content: [{ type: "text", text: "ok" }] } });
    expect(calls).toEqual([["drag", { start_x: 1, start_y: 2, end_x: 3, end_y: 4 }]]);
    const e = await s.handleMessage({ jsonrpc: "2.0", id: "a", method: "tools/call", params: { name: "wait", arguments: { ms: 5 } } });
    expect((e!.result as { isError: boolean }).isError).toBe(true);
    expect(await s.handleMessage({ jsonrpc: "2.0", method: "tools/call", params: { name: "wait", arguments: { ms: 5 } } })).toBeNull();
    expect(await s.handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect((await s.handleMessage({ jsonrpc: "1.0", id: 1, method: "ping" }))!.error!.code).toBe(-32600);
    expect((await s.handleMessage({ jsonrpc: "2.0", id: {}, method: "ping" }))!.error!.code).toBe(-32600);
    expect(await s.handleLine("")).toBeNull();
    expect(JSON.parse((await s.handleLine("{"))!).error.code).toBe(-32700);
  });
});
