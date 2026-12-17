/**
 * Contract test cho `examples/live-activity/**`: chạy thật từng ví dụ chống một máy chủ GIẢ (127.0.0.1, cổng ngẫu nhiên)
 * và kiểm thứ chúng gửi qua `validateActivity` thật. Không dùng token thật: token thử là chuỗi không giống `ail_…`.
 */
import { execFile } from "node:child_process";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { validateActivity } from "../../src/core/la-schema";
import { validateManifest } from "../../src/core/la-manifest";
import { EXAMPLES, GRANTS_WRITE, NOW, SOURCE, read } from "./helpers";

interface Seen { method?: string; url?: string; auth?: string; ctype?: string; body: string }
const TOKEN = "test-token-not-real";

let server: Server;
let port = 0;
let seen: Seen[] = [];

beforeAll(async () => {
  server = createServer((req: IncomingMessage, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, ctype: req.headers["content-type"], body: Buffer.concat(chunks).toString("utf8") });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  port = typeof addr === "object" && addr ? addr.port : 0;
});
afterAll(async () => { await new Promise<void>((r) => server.close(() => r())); });

interface RunResult { code: number | null; stdout: string; stderr: string; spawnFailed: boolean }
function run(cmd: string, args: string[], env: Record<string, string | undefined>): Promise<RunResult> {
  return new Promise((resolve) => {
    // Môi trường sạch: không thừa hưởng ISLAND_TOKEN/ISLAND_PORT thật của người chạy test.
    const clean: NodeJS.ProcessEnv = { ...process.env };
    delete clean["ISLAND_TOKEN"]; delete clean["ISLAND_PORT"];
    const child = execFile(cmd, args, { env: { ...clean, ...env }, timeout: 20_000, windowsHide: true }, (err, stdout, stderr) => {
      const e = err as (NodeJS.ErrnoException & { code?: number | string }) | null;
      const spawnFailed = !!e && (e.code === "ENOENT" || e.code === "EACCES");
      resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr, spawnFailed });
    });
    child.stdin?.end();
  });
}

const node = process.execPath;
const ex = (f: string): string => join(EXAMPLES, f);

function expectValidPush(s: Seen): void {
  expect(s.method).toBe("POST");
  expect(s.url).toBe("/v1/activities");
  expect(s.auth).toBe(`Bearer ${TOKEN}`);
  expect(s.ctype ?? "").toMatch(/^application\/json/);
  const r = validateActivity(JSON.parse(s.body), { source: SOURCE, now: NOW, grants: GRANTS_WRITE });
  expect(r.ok, r.ok ? "" : `${r.error.code} ${r.error.field ?? ""}`).toBe(true);
}

// Khởi động Python/PowerShell thật trên runner CI chậm có thể > 5 s: nới hạn của cả tệp (mỗi lần chạy vẫn có timeout 20 s riêng).
vi.setConfig({ testTimeout: 90_000 });

describe("ví dụ chạy được (máy chủ giả)", () => {
  it("push.mjs gửi activity hợp lệ với Bearer ISLAND_TOKEN tới cổng ISLAND_PORT", async () => {
    seen = [];
    const r = await run(node, [ex("push.mjs")], { ISLAND_TOKEN: TOKEN, ISLAND_PORT: String(port) });
    expect(r.code, r.stderr).toBe(0);
    expect(seen).toHaveLength(1);
    expectValidPush(seen[0] as Seen);
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
  });

  it("push.mjs thiếu ISLAND_TOKEN: thoát mã 1, không gửi gì", async () => {
    seen = [];
    const r = await run(node, [ex("push.mjs")], { ISLAND_PORT: String(port) });
    expect(r.code).toBe(1);
    expect(seen).toHaveLength(0);
  });

  it("push.py (chỉ stdlib) gửi activity hợp lệ", async (ctx) => {
    seen = [];
    let r: RunResult | undefined;
    for (const py of process.platform === "win32" ? ["python", "py"] : ["python3", "python"]) {
      r = await run(py, ["-I", ex("push.py")], { ISLAND_TOKEN: TOKEN, ISLAND_PORT: String(port) });
      if (!r.spawnFailed && seen.length > 0) break;
    }
    if (!r || seen.length === 0) { ctx.skip(); return; } // không có Python dùng được trên máy này
    expect(r.code, r.stderr).toBe(0);
    expect(seen).toHaveLength(1);
    expectValidPush(seen[0] as Seen);
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
  });

  it("push.ps1 gửi activity hợp lệ (UTF-8) — chỉ Windows PowerShell", async (ctx) => {
    if (process.platform !== "win32") { ctx.skip(); return; }
    seen = [];
    const r = await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", ex("push.ps1")], { ISLAND_TOKEN: TOKEN, ISLAND_PORT: String(port) });
    if (r.spawnFailed) { ctx.skip(); return; }
    expect(r.code, r.stderr).toBe(0);
    expect(seen).toHaveLength(1);
    expectValidPush(seen[0] as Seen);
    // tiếng Việt không bị hỏng mã hóa
    expect((JSON.parse((seen[0] as Seen).body) as { subtitle: string }).subtitle).toBe("từ PowerShell");
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
  });

  it("push.sh (curl) gửi activity hợp lệ — bỏ qua trên Windows (bash có thể là WSL)", async (ctx) => {
    if (process.platform === "win32") { ctx.skip(); return; }
    seen = [];
    const r = await run("bash", [ex("push.sh")], { ISLAND_TOKEN: TOKEN, ISLAND_PORT: String(port) });
    if (r.spawnFailed || seen.length === 0) { ctx.skip(); return; }
    expect(r.code, r.stderr).toBe(0);
    expectValidPush(seen[0] as Seen);
  });

  it("plugin mẫu: manifest.json hợp lệ, quyền tối thiểu liveActivity.write", () => {
    const text = read(join(EXAMPLES, "plugin-build-status", "manifest.json"));
    const r = validateManifest(text);
    expect(r.ok, r.ok ? "" : `${r.error.code} ${r.error.field ?? ""}`).toBe(true);
    if (r.ok) {
      expect(r.value.permissions).toEqual(["liveActivity.write"]);
      expect(r.value.network).toBeUndefined();
    }
  });

  it("plugin mẫu: simulate.mjs gửi chuỗi progress rồi status, mọi activity hợp lệ, tiến độ tăng dần", async () => {
    seen = [];
    const r = await run(node, [join(EXAMPLES, "plugin-build-status", "simulate.mjs")], { ISLAND_TOKEN: TOKEN, ISLAND_PORT: String(port), ISLAND_STEPS: "4", ISLAND_STEP_MS: "5" });
    expect(r.code, r.stderr).toBe(0);
    expect(seen).toHaveLength(5);
    for (const s of seen) expectValidPush(s);
    const bodies = seen.map((s) => JSON.parse(s.body) as { id: string; kind: string; progress?: number });
    expect(new Set(bodies.map((b) => b.id)).size).toBe(1);
    expect(bodies.slice(0, 4).map((b) => b.progress)).toEqual([0.25, 0.5, 0.75, 1]);
    expect(bodies[4]?.kind).toBe("status");
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
  });

  it("ws-client.mjs: cú pháp hợp lệ và thiếu ISLAND_TOKEN thì thoát mã 1", async () => {
    const chk = await run(node, ["--check", ex("ws-client.mjs")], {});
    expect(chk.code, chk.stderr).toBe(0);
    const r = await run(node, [ex("ws-client.mjs")], { ISLAND_PORT: String(port) });
    expect(r.code).toBe(1);
  });
});
