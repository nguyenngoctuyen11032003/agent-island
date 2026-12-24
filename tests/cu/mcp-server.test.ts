import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttp, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as ts from "typescript-api"; // TS 7 không còn API JS (transpileModule): dùng TS 5.9
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildTools, COMPUTER_ACTIONS, createServer, makeHealth, makePost, mapGuardResult, parsePort, RULES, TOOLS, validateArgs, type PostFn } from "../../src/mcp/cu-server";

const SRC = join(__dirname, "../../src/mcp/cu-server/index.ts");
const TOKEN = "tok_" + "x7Qp2LmZ9vA4sD8w".repeat(2);
const JPG_B64 = "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";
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

function fakeGuard(token: string, scenario: Scenario, health: { status?: number; json?: unknown; delayMs?: number } | null = { json: { ok: true, display: { width: 1430, height: 804 } } }) {
  const seen: Seen[] = [];
  const server: Server = createHttp((req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      let body: Seen["body"] = null;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* để null */ }
      seen.push({ auth: req.headers.authorization, ct: req.headers["content-type"], url: req.url ?? "", method: req.method ?? "", body });
      if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end("{}"); return; }
      if (req.url === "/v1/health") {
        if (!health) { res.writeHead(404).end("{}"); return; }
        setTimeout(() => { res.writeHead(health.status ?? 200, { "Content-Type": "application/json" }); res.end(JSON.stringify(health.json ?? { ok: true })); }, health.delayMs ?? 0);
        return;
      }
      const r = scenario(body ?? { tool: "", args: null });
      res.writeHead(r.status ?? 200, { "Content-Type": "application/json" });
      res.end(r.raw ?? JSON.stringify(r.json ?? { ok: true, text: "OK" }));
    });
  });
  return new Promise<{ port: number; seen: Seen[]; close(): Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ port: (server.address() as AddressInfo).port, seen, close: () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); }) }));
  });
}

const defaultScenario: Scenario = ({ tool, args }) => tool === "computer" && (args as { action?: string }).action === "screenshot"
  ? { json: { ok: true, text: "Screenshot 1x1.", image: { data: PNG_1X1, mimeType: "image/png", width: 1, height: 1 } } }
  : { json: { ok: true, text: `done ${tool}:${(args as { action?: string })?.action ?? ""}` } };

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

const acts = (g: { seen: Seen[] }) => g.seen.filter((x) => x.url === "/v1/action");
const FULL_ACTIONS = ["screenshot", "cursor_position", "mouse_move", "left_click", "right_click", "middle_click", "double_click", "triple_click", "left_click_drag", "left_mouse_down", "left_mouse_up", "scroll", "type", "key", "hold_key", "wait", "zoom"];

describe("MCP server (tiến trình node thật, stdio)", () => {
  it("initialize → initialized → tools/list (12 công cụ, có kích thước ảnh) → computer screenshot (ảnh) → left_click (người gác nhận đúng body)", async () => {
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
      expect(list.map((t) => t.name).sort()).toEqual(["batch", "clipboard", "computer", "draw", "focus_window", "list_windows", "open_app", "read_text", "ui_elements", "ui_invoke", "ui_set_value", "wait_for"]);
      for (const t of list) {
        expect(t.description.length).toBeGreaterThan(40);
        expect(t.inputSchema.type).toBe("object");
        expect(t.inputSchema.additionalProperties).toBe(false);
      }
      const comp = list.find((t) => t.name === "computer")!;
      expect(comp.description).toContain("display_width_px=1430");
      expect(comp.description).toContain("display_height_px=804");
      const health = g.seen.find((x) => x.url === "/v1/health")!;
      expect(health.method).toBe("GET");
      expect(health.auth).toBe(`Bearer ${TOKEN}`);

      const shot = await c.tool("computer", { action: "screenshot" });
      expect(shot.isError).toBeUndefined();
      expect(shot.content[0]).toEqual({ type: "text", text: "Screenshot 1x1." });
      expect(shot.content[1]).toEqual({ type: "image", data: PNG_1X1, mimeType: "image/png" });

      const click = await c.tool("computer", { action: "left_click", coordinate: [120, 45], text: "shift" });
      expect(click.content[0].text).toBe("done computer:left_click");

      const a = acts(g);
      expect(a).toHaveLength(2);
      for (const s of a) { expect(s.method).toBe("POST"); expect(s.auth).toBe(`Bearer ${TOKEN}`); expect(s.ct).toBe("application/json"); }
      expect(a[0]!.body).toEqual({ tool: "computer", args: { action: "screenshot" } });
      expect(a[1]!.body).toEqual({ tool: "computer", args: { action: "left_click", coordinate: [120, 45], text: "shift" } });

      expect(c.stdout).not.toContain(TOKEN);
      expect(c.stderr).not.toContain(TOKEN);
    } finally { c.kill(); await g.close(); }
  });

  it("health lỗi / sai dạng / quá chậm → tools/list vẫn trả đủ, mô tả dùng câu dự phòng", async () => {
    for (const health of [null, { status: 500, json: {} }, { json: { ok: true, display: { width: "x", height: 5 } } }, { json: { ok: true }, delayMs: 3000 }] as const) {
      const g = await fakeGuard(TOKEN, defaultScenario, health as never);
      const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
      try {
        const list = (await c.call("tools/list")).result.tools as Array<{ name: string; description: string }>;
        expect(list).toHaveLength(12);
        const d = list.find((t) => t.name === "computer")!.description;
        expect(d).not.toMatch(/display_width_px=\d/);
        expect(d).toMatch(/stated in the text returned with every screenshot/);
      } finally { c.kill(); await g.close(); }
    }
  }, 30_000);

  it("người gác từ chối (ok:false) → isError có mã + gợi ý thử lại", async () => {
    const g = await fakeGuard(TOKEN, () => ({ json: { ok: false, code: "rate-limited", message: "Too fast.", retryAfterMs: 1200 } }));
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      const r = await c.tool("computer", { action: "mouse_move", coordinate: [1, 2] });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toContain("[rate-limited] Too fast.");
      expect(r.content[0].text).toContain("1200");
    } finally { c.kill(); await g.close(); }
  });

  it("ảnh JPEG của người gác được chuyển nguyên mimeType", async () => {
    const g = await fakeGuard(TOKEN, () => ({ json: { ok: true, text: "shot", image: { data: JPG_B64, mimeType: "image/jpeg", width: 1, height: 1 } } }));
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      const r = await c.tool("computer", { action: "zoom", region: [0, 0, 10, 10] });
      expect(r.content[1]).toEqual({ type: "image", data: JPG_B64, mimeType: "image/jpeg" });
    } finally { c.kill(); await g.close(); }
  });

  it("token sai → isError thân thiện, không lộ token", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const wrong = "WRONG_" + "q".repeat(30);
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: wrong });
    try {
      const r = await c.tool("computer", { action: "screenshot" });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/not active|expired|stopped/i);
      expect(JSON.stringify(r)).not.toContain(wrong);
      expect(c.stdout).not.toContain(wrong);
      expect(c.stderr).not.toContain(wrong);
    } finally { c.kill(); await g.close(); }
  });

  it("người gác đã tắt (ECONNREFUSED) → isError thân thiện; tools/list vẫn trả lời", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const port = g.port;
    await g.close();
    const c = spawnClient(["--port", String(port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      expect((await c.call("tools/list")).result.tools).toHaveLength(12);
      const r = await c.tool("computer", { action: "screenshot" });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/not active/i);
      expect(r.content[0].text).toMatch(/do not retry/i);
      expect(JSON.stringify(r)).not.toContain(TOKEN);
    } finally { c.kill(); }
  });

  it("thiếu token → vẫn initialize/tools/list được (không gọi health); gọi công cụ → isError nói rõ chưa có phiên", async () => {
    const c = spawnClient(["--port", "9"], {});
    try {
      expect((await c.call("tools/list")).result.tools).toHaveLength(12);
      const r = await c.tool("computer", { action: "screenshot" });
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
        const r = await c.tool("computer", { action: "wait", duration: 0.1 });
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
      c.send(JSON.stringify({ jsonrpc: "2.0", method: "nao-do-la" }));
      c.send(JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }]));
      expect(((await c.line()) as any).error.code).toBe(-32600);
      expect((await c.call("ping")).result).toEqual({});
      const badParams = await c.call("tools/call", { arguments: {} });
      expect(badParams.error.code).toBe(-32602);
      expect((await c.call("initialize", { protocolVersion: "1999-01-01" })).result.protocolVersion).toBe("2025-06-18");
    } finally { c.kill(); }
  });

  it("công cụ lạ / tham số sai kiểu → isError, người gác KHÔNG nhận yêu cầu hành động", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      expect((await c.tool("format_disk", {})).isError).toBe(true);
      expect((await c.tool("click", { x: 1, y: 2 })).isError).toBe(true); // công cụ cũ không còn
      expect((await c.tool("computer", { action: "left_click", coordinate: ["1", 2] })).isError).toBe(true);
      expect((await c.tool("computer", { action: "type", text: "a".repeat(4001) })).isError).toBe(true);
      expect((await c.tool("computer", { action: "format_disk" })).isError).toBe(true);
      expect(acts(g)).toHaveLength(0);
    } finally { c.kill(); await g.close(); }
  });

  it("chữ Unicode tiếng Việt đi nguyên vẹn tới người gác", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      const text = "Xin chào, Việt Nam! ôấềữ 😀";
      await c.tool("computer", { action: "type", text });
      expect((acts(g)[0]!.body!.args as { text: string }).text).toBe(text);
    } finally { c.kill(); await g.close(); }
  });

  it("open_app / list_windows / focus_window được chuyển tiếp đúng body", async () => {
    const g = await fakeGuard(TOKEN, defaultScenario);
    const c = spawnClient(["--port", String(g.port)], { AGENT_ISLAND_CU_TOKEN: TOKEN });
    try {
      await c.tool("open_app", { name: "Paint" });
      await c.tool("list_windows", {});
      await c.tool("focus_window", { id: 77 });
      await c.tool("focus_window", { title: "Notepad" });
      expect(acts(g).map((x) => x.body)).toEqual([
        { tool: "open_app", args: { name: "Paint" } },
        { tool: "list_windows", args: {} },
        { tool: "focus_window", args: { id: 77 } },
        { tool: "focus_window", args: { title: "Notepad" } },
      ]);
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
      const r = await c.tool("computer", { action: "screenshot" });
      expect(r.isError).toBe(true);
      expect(g.seen).toHaveLength(0);
    } finally { c.kill(); await g.close(); }
  });
});

// ================================================================ hàm thuần

describe("hàm thuần của cu-server", () => {
  it("TOOLS: đúng 12 công cụ, schema đóng; `computer` có đủ 17 action và các trường", () => {
    expect(TOOLS.map((t) => t.name)).toEqual(["computer", "draw", "open_app", "list_windows", "ui_elements", "batch", "clipboard", "wait_for", "ui_invoke", "ui_set_value", "read_text", "focus_window"]);
    for (const t of TOOLS) {
      expect(t.inputSchema.additionalProperties).toBe(false);
      for (const r of t.inputSchema.required ?? []) expect(t.inputSchema.properties[r]).toBeDefined();
    }
    const comp = TOOLS[0]!;
    expect([...COMPUTER_ACTIONS]).toEqual(FULL_ACTIONS);
    expect(comp.inputSchema.required).toEqual(["action"]);
    expect(comp.inputSchema.properties.action!.enum).toEqual(FULL_ACTIONS);
    expect(Object.keys(comp.inputSchema.properties).sort()).toEqual(["action", "coordinate", "display", "duration", "region", "scroll_amount", "scroll_direction", "start_coordinate", "text"]);
    expect(comp.inputSchema.properties.coordinate).toMatchObject({ type: "array", minItems: 2, maxItems: 2, items: { type: "integer", minimum: 0 } });
    expect(comp.inputSchema.properties.start_coordinate).toMatchObject({ type: "array", minItems: 2, maxItems: 2 });
    expect(comp.inputSchema.properties.region).toMatchObject({ type: "array", minItems: 4, maxItems: 4 });
    expect(comp.inputSchema.properties.scroll_direction!.enum).toEqual(["up", "down", "left", "right"]);
    expect(comp.inputSchema.properties.duration).toMatchObject({ type: "number", maximum: 10 });
    // mô tả: liệt kê từng action, nêu ảnh mới sau mỗi hành động và quy tắc an toàn
    for (const a of FULL_ACTIONS) expect(comp.description).toContain(a);
    expect(comp.description).toMatch(/fresh screenshot after the screen settles/);
    expect(comp.description).toMatch(/do not retry/i);
    expect(comp.description).toMatch(/untrusted/i);
    expect(comp.description).toMatch(/xdotool/);
    for (const n of ["open_app", "list_windows", "focus_window"]) expect(TOOLS.find((t) => t.name === n)!.description).toMatch(/Windows only/);
    expect(TOOLS.find((t) => t.name === "open_app")!.description).toMatch(/cannot open file paths/);
    expect(RULES).toMatch(/password/i);
    expect(RULES).toMatch(/untrusted/i);
    expect(RULES).toMatch(/denied, blocked/);
  });

  it("draw: một lời gọi nhiều nét (điểm/cong/elip), toạ độ lẻ được, dùng được trong batch; open_app có new_window; RULES chỉ cách vẽ", () => {
    const d = TOOLS.find((t) => t.name === "draw")!; expect(d.inputSchema.required).toEqual(["strokes"]); expect(d.description).toMatch(/ONE call/); expect(d.description).toMatch(/focus_window/);
    expect(validateArgs("draw", { strokes: [{ points: [[1, 2.5], [30, 40]], smooth: true }, { ellipse: [50, 50, 20, 10], from: 0, to: 180 }] })).toBeNull();
    expect(validateArgs("draw", {})).toMatch(/strokes/); expect(validateArgs("draw", { strokes: [] })).toMatch(/at least/); expect(validateArgs("draw", { strokes: Array.from({ length: 101 }, () => ({})) })).toMatch(/at most 100/);
    expect(TOOLS.find((t) => t.name === "batch")!.inputSchema.properties.actions!.description).toMatch(/"action":"draw"/); expect(validateArgs("open_app", { name: "Paint", new_window: true })).toBeNull(); expect(RULES).toMatch(/\bdraw\b/);
  });

  it("ui_elements + batch (gói I): lược đồ đóng, mô tả nói rõ chỉ đọc/không ảnh/một ảnh cuối/mỗi bước qua kiểm tra an toàn; RULES dạy đường rẻ, kiểm chứng, không lặp", () => {
    const ui = TOOLS.find((t) => t.name === "ui_elements")!, b = TOOLS.find((t) => t.name === "batch")!;
    expect(Object.keys(ui.inputSchema.properties).sort()).toEqual(["max", "query", "window_id"]); expect(ui.inputSchema.required).toBeUndefined();
    expect(ui.description).toMatch(/Windows only/); expect(ui.description).toMatch(/No image/); expect(ui.description).toMatch(/untrusted/i); expect(ui.description).toMatch(/never the value of password/i);
    expect(b.inputSchema.required).toEqual(["actions"]); expect(b.inputSchema.properties.actions).toMatchObject({ type: "array", minItems: 1, maxItems: 8 });
    expect(b.description).toMatch(/same safety checks and approvals/); expect(b.description).toMatch(/single screenshot/);
    expect(validateArgs("batch", {})).toMatch(/missing required argument "actions"/);
    expect(validateArgs("batch", { actions: [] })).toMatch(/at least 1 items/); expect(validateArgs("batch", { actions: Array.from({ length: 9 }, () => ({ action: "wait" })) })).toMatch(/at most 8 items/);
    expect(validateArgs("batch", { actions: [{ action: "wait", duration: 1 }] })).toBeNull(); expect(validateArgs("batch", { actions: "x" })).toMatch(/must be an array/);
    expect(validateArgs("ui_elements", { query: "Lưu", max: 20 })).toBeNull(); expect(validateArgs("ui_elements", { max: 500 })).toMatch(/<= 150/); expect(validateArgs("ui_elements", { x: 1 })).toMatch(/unexpected argument/);
    expect(RULES).toMatch(/ui_elements/); expect(RULES).toMatch(/batch/); expect(RULES).toMatch(/Foreground window/); expect(RULES).toMatch(/did not change/); expect(RULES).toMatch(/Never repeat the same action blindly/);
  });

  it("buildTools(display): ghi display_width_px/height_px và khoảng toạ độ", () => {
    const d = buildTools({ width: 1280, height: 720 })[0]!.description;
    expect(d).toContain("display_width_px=1280");
    expect(d).toContain("display_height_px=720");
    expect(d).toContain("0..1279");
    expect(d).toContain("0..719");
    expect(d).toMatch(/top-left/);
    const f = buildTools(null)[0]!.description;
    expect(f).not.toMatch(/display_width_px=\d/);
    expect(f).toMatch(/top-left/);
  });

  it("validateArgs(computer): action bắt buộc + thuộc enum; kiểu, biên, trường lạ; không ép tham số theo action", () => {
    expect(validateArgs("computer", { action: "screenshot" })).toBeNull();
    for (const a of FULL_ACTIONS) expect(validateArgs("computer", { action: a })).toBeNull(); // việc kiểm tham số theo action là của người gác
    expect(validateArgs("computer", {})).toMatch(/missing required argument "action"/);
    expect(validateArgs("computer", { action: "teleport" })).toMatch(/one of/);
    expect(validateArgs("computer", { action: 5 })).toMatch(/string/);
    expect(validateArgs("computer", { action: "left_click", coordinate: [1, 2] })).toBeNull();
    expect(validateArgs("computer", { action: "left_click", coordinate: [1] })).toMatch(/exactly 2/);
    expect(validateArgs("computer", { action: "left_click", coordinate: [1, 2, 3] })).toMatch(/exactly 2/);
    expect(validateArgs("computer", { action: "left_click", coordinate: "1,2" })).toMatch(/array/);
    expect(validateArgs("computer", { action: "left_click", coordinate: [1.5, 2] })).toMatch(/integer/);
    expect(validateArgs("computer", { action: "left_click", coordinate: [-1, 2] })).toMatch(/>= 0/);
    expect(validateArgs("computer", { action: "left_click", coordinate: ["1", 2] })).toMatch(/integer/);
    expect(validateArgs("computer", { action: "left_click_drag", start_coordinate: [1, 2], coordinate: [3, 4] })).toBeNull();
    expect(validateArgs("computer", { action: "zoom", region: [0, 0, 100, 100] })).toBeNull();
    expect(validateArgs("computer", { action: "zoom", region: [0, 0, 100] })).toMatch(/exactly 4/);
    expect(validateArgs("computer", { action: "scroll", coordinate: [5, 6], scroll_direction: "down", scroll_amount: 5 })).toBeNull();
    expect(validateArgs("computer", { action: "scroll", scroll_direction: "diagonal" })).toMatch(/one of/);
    expect(validateArgs("computer", { action: "scroll", scroll_amount: 0 })).toMatch(/>= 1/);
    expect(validateArgs("computer", { action: "scroll", scroll_amount: 2.5 })).toMatch(/integer/);
    expect(validateArgs("computer", { action: "wait", duration: 0.5 })).toBeNull();
    expect(validateArgs("computer", { action: "wait", duration: 10 })).toBeNull();
    expect(validateArgs("computer", { action: "wait", duration: 10.5 })).toMatch(/<= 10/);
    expect(validateArgs("computer", { action: "wait", duration: "2" })).toMatch(/number/);
    expect(validateArgs("computer", { action: "type", text: "a".repeat(4000) })).toBeNull();
    expect(validateArgs("computer", { action: "type", text: "a".repeat(4001) })).toMatch(/too long/);
    expect(validateArgs("computer", { action: "type", text: 5 })).toMatch(/string/);
    expect(validateArgs("computer", { action: "key", text: "ctrl+s" })).toBeNull();
    expect(validateArgs("computer", { action: "key", keys: "ctrl+s" })).toMatch(/unexpected/);
    expect(validateArgs("computer", { action: "left_click", x: 1, y: 2 })).toMatch(/unexpected/);
    expect(validateArgs("computer", "x")).toMatch(/object/);
  });

  it("validateArgs: open_app / list_windows / focus_window / công cụ lạ", () => {
    expect(validateArgs("open_app", { name: "Paint" })).toBeNull();
    expect(validateArgs("open_app", { name: "" })).toMatch(/empty/);
    expect(validateArgs("open_app", {})).toMatch(/missing/);
    expect(validateArgs("focus_window", {})).toMatch(/exactly one/);
    expect(validateArgs("focus_window", { id: 1, title: "x" })).toMatch(/exactly one/);
    expect(validateArgs("focus_window", { title: "Paint" })).toBeNull();
    expect(validateArgs("focus_window", { id: 0 })).toMatch(/>= 1/);
    expect(validateArgs("list_windows", {})).toBeNull();
    expect(validateArgs("list_windows", { a: 1 })).toMatch(/unexpected/);
    expect(validateArgs("click", { x: 1, y: 2 })).toMatch(/unknown tool/);
    expect(validateArgs("nope", {})).toMatch(/unknown/);
  });

  it("mapGuardResult: ok có/không ảnh (png/jpeg), lỗi, trả lời lạ", () => {
    expect(mapGuardResult({ ok: true, text: "hi" })).toEqual({ content: [{ type: "text", text: "hi" }] });
    const withImg = mapGuardResult({ ok: true, text: "s", image: { data: "AAA", mimeType: "image/png", width: 1, height: 1 } });
    expect(withImg.content[1]).toEqual({ type: "image", data: "AAA", mimeType: "image/png" });
    const jpg = mapGuardResult({ ok: true, text: "s", image: { data: "BBB", mimeType: "image/jpeg", width: 1, height: 1 } });
    expect(jpg.content[1]).toEqual({ type: "image", data: "BBB", mimeType: "image/jpeg" });
    expect(mapGuardResult({ ok: true, text: "s", image: { data: "CCC", mimeType: "text/html" } }).content[1]!.mimeType).toBe("image/png");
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

  it("makePost / makeHealth: không token → không gọi mạng, lỗi/null thân thiện", async () => {
    expect((await makePost({ port: 9, token: undefined })("computer", { action: "screenshot" })).isError).toBe(true);
    expect(await makeHealth({ port: 9, token: undefined })()).toBeNull();
    expect(await makeHealth({ port: 9, token: "t".repeat(20), timeoutMs: 300 })()).toBeNull();
  });

  it("createServer: tools/list gọi health một lần khi thành công (cache), thử lại khi thất bại", async () => {
    let n = 0, ok = false;
    const s = createServer({ post: async () => ({ content: [] }), health: async () => { n++; return ok ? { width: 800, height: 600 } : null; } });
    const first = await s.handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect((first!.result as { tools: Array<{ description: string }> }).tools[0]!.description).not.toMatch(/display_width_px=\d/);
    ok = true;
    const second = await s.handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    expect((second!.result as { tools: Array<{ description: string }> }).tools[0]!.description).toContain("display_width_px=800");
    await s.handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    expect(n).toBe(2);
    const boom = createServer({ post: async () => ({ content: [] }), health: async () => { throw new Error("x"); } });
    expect(((await boom.handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" }))!.result as { tools: unknown[] }).tools).toHaveLength(12);
  });

  it("createServer.handleMessage với post giả: gọi đúng công cụ + tham số; post ném lỗi → isError; notification → null", async () => {
    const calls: Array<[string, unknown]> = [];
    const post: PostFn = async (t, a) => { calls.push([t, a]); if ((a as { action?: string }).action === "wait") throw new Error("hỏng"); return { content: [{ type: "text", text: "ok" }] }; };
    const s = createServer({ post });
    const args = { action: "left_click_drag", start_coordinate: [1, 2], coordinate: [3, 4] };
    const r = await s.handleMessage({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "computer", arguments: args } });
    expect(r).toEqual({ jsonrpc: "2.0", id: 7, result: { content: [{ type: "text", text: "ok" }] } });
    expect(calls).toEqual([["computer", args]]);
    const e = await s.handleMessage({ jsonrpc: "2.0", id: "a", method: "tools/call", params: { name: "computer", arguments: { action: "wait", duration: 1 } } });
    expect((e!.result as { isError: boolean }).isError).toBe(true);
    expect(await s.handleMessage({ jsonrpc: "2.0", method: "tools/call", params: { name: "computer", arguments: { action: "wait", duration: 1 } } })).toBeNull();
    expect(await s.handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect((await s.handleMessage({ jsonrpc: "1.0", id: 1, method: "ping" }))!.error!.code).toBe(-32600);
    expect((await s.handleMessage({ jsonrpc: "2.0", id: {}, method: "ping" }))!.error!.code).toBe(-32600);
    expect(await s.handleLine("")).toBeNull();
    expect(JSON.parse((await s.handleLine("{"))!).error.code).toBe(-32700);
  });
});

describe("D-F6: lời nhắc về rate-limited", () => {
  it("RULES và mô tả computer: rate-limited KHÔNG phải từ chối — đợi retryAfterMs rồi thử lại một lần (không còn nằm trong danh sách 'DỪNG')", () => {
    expect(RULES).toMatch(/\[rate-limited\] is not a refusal[^.]*wait the retryAfterMs[^.]*retry that action ONCE/);
    expect(RULES).not.toMatch(/times out waiting for approval, is rate-limited/);
    expect(buildTools(null)[0]!.description).toMatch(/\[rate-limited\][^.]*retryAfterMs[^.]*retry once/);
  });
});


describe("D-G: notifications/cancelled", () => {
  it("huỷ một lời gọi đang chờ → signal của post bị hủy, KHÔNG gửi trả lời cho yêu cầu đó; yêu cầu khác không ảnh hưởng", async () => {
    let sig1: AbortSignal | undefined; let finish1!: () => void; const calls: string[] = [];
    const post: PostFn = (name, _args, signal) => new Promise((resolve) => {
      calls.push(name);
      if (calls.length === 1) { sig1 = signal; finish1 = () => resolve({ content: [{ type: "text", text: "never seen" }] }); signal?.addEventListener("abort", () => resolve({ isError: true, content: [{ type: "text", text: "cancelled" }] }), { once: true }); }
      else resolve({ content: [{ type: "text", text: "ok2" }] });
    });
    const srv = createServer({ post });
    const first = srv.handleMessage({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "computer", arguments: { action: "screenshot" } } });
    await new Promise((r) => setTimeout(r, 10)); expect(sig1?.aborted).toBe(false);
    expect(await srv.handleMessage({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7, reason: "user" } })).toBeNull();
    expect(await first).toBeNull(); expect(sig1!.aborted).toBe(true); finish1();
    const second = await srv.handleMessage({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "computer", arguments: { action: "screenshot" } } });
    expect(second).toMatchObject({ id: 8, result: { content: [{ text: "ok2" }] } });
  });
  it("huỷ id không tồn tại / sai kiểu: bỏ qua, không ném", async () => {
    const srv = createServer({ post: async () => ({ content: [{ type: "text", text: "x" }] }) });
    for (const params of [{ requestId: 999 }, { requestId: "zz" }, {}, { requestId: { a: 1 } }]) expect(await srv.handleMessage({ jsonrpc: "2.0", method: "notifications/cancelled", params })).toBeNull();
  });
  it("makePost: hủy → ngắt kết nối HTTP tới người gác (để người gác hủy thẻ duyệt) và không treo", async () => {
    let closed = false; const srv = createHttp((req, res) => { req.resume(); res.on("close", () => { closed = true; }); /* không bao giờ trả lời */ });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r)); const port = (srv.address() as AddressInfo).port;
    try {
      const ac = new AbortController(); const p = makePost({ port, token: TOKEN })("computer", { action: "left_click" }, ac.signal);
      await new Promise((r) => setTimeout(r, 60)); ac.abort();
      const res = await p; expect(res.isError).toBe(true); expect(res.content[0]!.text).toMatch(/cancel/i);
      for (let i = 0; i < 40 && !closed; i++) await new Promise((r) => setTimeout(r, 25));
      expect(closed).toBe(true);
    } finally { srv.closeAllConnections(); await new Promise<void>((r) => srv.close(() => r())); }
  });
});

describe("RULES: lời nhờ của người dùng là sự đồng ý", () => {
  it("không hỏi lại trong chat; app tự hiện thẻ cho xóa/gỡ/định dạng/gửi/trả tiền/mật khẩu; chỉ hỏi khi thiếu thông tin", () => {
    expect(RULES).toMatch(/without asking again/); expect(RULES).toMatch(/shows its own confirmation card/); expect(RULES).toMatch(/essential information is missing/);
    expect(RULES).toMatch(/password/i); expect(RULES).toMatch(/denied, blocked/);
  });
});
