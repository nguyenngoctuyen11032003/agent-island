// Hook từ xa chạy bằng tiến trình thật (child_process) với máy chủ giả: biến môi trường AGENT_ISLAND_*, token riêng, không đọc token chính.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { isSafeHookHost } from "../../src/core/remote-env";
import { createEnvStore } from "../../src/main/remote/env-store";
import { startServer, type ServerHandlers } from "../../src/main/server";

const HOOK = resolve(__dirname, "../../hook/hook.js");
const HOOK_SRC = readFileSync(HOOK, "utf8");
const MAIN = "MAINTOKEN-" + "z".repeat(30);

let dir: string;
let servers: Server[] = [];
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-hookr-")); });
afterEach(async () => {
  for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
  rmSync(dir, { recursive: true, force: true });
});

interface RunResult { code: number | null; out: string; err: string; ms: number }
function runHook(payload: object, env: Record<string, string>, args: string[] = [], timeoutMs = 20_000): Promise<RunResult> {
  return new Promise((res) => {
    const home = join(dir, "home");
    mkdirSync(home, { recursive: true });
    const t0 = Date.now();
    const base: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("AGENT_ISLAND_")) base[k] = v;
    const p = spawn(process.execPath, [HOOK, ...args], { env: { ...base, AGENT_ISLAND_HOME: join(dir, "ai-home"), HOME: home, USERPROFILE: home, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (c) => (out += c));
    p.stderr.on("data", (c) => (err += c));
    const kill = setTimeout(() => p.kill(), timeoutMs);
    p.on("close", (code) => { clearTimeout(kill); res({ code, out, err, ms: Date.now() - t0 }); });
    p.stdin.end(JSON.stringify(payload));
  });
}

/** Máy chủ thô ghi lại header + thân. */
function rawServer(reply: (path: string, res: import("node:http").ServerResponse) => void = (_p, r) => { r.writeHead(200); r.end("{}"); }) {
  const got: { path: string; headers: IncomingHttpHeaders; body: string }[] = [];
  const s = createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => { got.push({ path: req.url ?? "", headers: req.headers, body: b }); reply(req.url ?? "", res); });
  });
  servers.push(s);
  return new Promise<{ s: Server; port: number; got: typeof got }>((r) => s.listen(0, "127.0.0.1", () => r({ s, port: (s.address() as AddressInfo).port, got })));
}

const TOKEN = "aie_" + "A1b2C3d4".repeat(5);
const baseEnv = (port: number): Record<string, string> => ({ AGENT_ISLAND_HOST: "127.0.0.1", AGENT_ISLAND_PORT: String(port), AGENT_ISLAND_ENV_ID: "e1234", AGENT_ISLAND_ENV_TOKEN: TOKEN });
const stop = { hook_event_name: "Stop", session_id: "sess-1" };
const permReq = { hook_event_name: "PermissionRequest", session_id: "sess-1", tool_name: "Bash", tool_input: { command: "ls" } };

describe("hook.js từ xa: gửi bằng token riêng", () => {
  it("sự kiện: header env-token + env-id, envId trong phong bì, KHÔNG có token chính (kể cả khi tệp token cục bộ tồn tại)", async () => {
    const { port, got } = await rawServer();
    mkdirSync(join(dir, "ai-home"), { recursive: true });
    writeFileSync(join(dir, "ai-home", "token"), MAIN);
    writeFileSync(join(dir, "ai-home", "config.json"), JSON.stringify({ port: 1, approveFromIsland: true }));
    const r = await runHook(stop, baseEnv(port));
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
    expect(got).toHaveLength(1);
    const g = got[0]!;
    expect(g.path).toBe("/event");
    expect(g.headers["x-agent-island-env-token"]).toBe(TOKEN);
    expect(g.headers["x-agent-island-env-id"]).toBe("e1234");
    expect(g.headers["x-agent-island-token"]).toBeUndefined();
    expect(g.headers.host).toBe(`127.0.0.1:${port}`);
    expect(JSON.parse(g.body)).toMatchObject({ v: 1, envId: "e1234", payload: stop });
    expect(g.body).not.toContain(TOKEN);
    expect(g.body).not.toContain(MAIN);
  });

  it("cục bộ (không đặt biến): hành vi cũ, token chính, không có header env", async () => {
    const { port, got } = await rawServer();
    mkdirSync(join(dir, "ai-home"), { recursive: true });
    writeFileSync(join(dir, "ai-home", "token"), MAIN);
    writeFileSync(join(dir, "ai-home", "config.json"), JSON.stringify({ port }));
    const r = await runHook(stop, {});
    expect(r.code).toBe(0);
    expect(got[0]!.headers["x-agent-island-token"]).toBe(MAIN);
    expect(got[0]!.headers["x-agent-island-env-token"]).toBeUndefined();
    expect("envId" in JSON.parse(got[0]!.body)).toBe(false);
  });

  it("đầu-cuối với server thật: token môi trường được xác thực, handler nhận nhãn từ kho", async () => {
    const store = createEnvStore({ file: join(dir, "envs.json") });
    const { env, token } = store.create("wsl", "WSL: Debian");
    const seen: { remote?: unknown; env: Record<string, unknown> }[] = [];
    const h: ServerHandlers = { onEvent: (e, remote) => { seen.push({ env: e as never, remote }); }, onPermission: () => {}, onStatus: () => {} };
    const s = await startServer(0, MAIN, h, { verifyEnv: (i, t) => store.verify(i, t) });
    servers.push(s);
    const port = (s.address() as AddressInfo).port;
    const r = await runHook(stop, { ...baseEnv(port), AGENT_ISLAND_ENV_ID: env.id, AGENT_ISLAND_ENV_TOKEN: token });
    expect(r.code).toBe(0);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.remote).toEqual(env);
    expect(existsSync(join(dir, "ai-home", "spool.ndjson"))).toBe(false);
    // token sai: server từ chối → hook ghi spool cục bộ của môi trường này, im lặng, thoát 0
    const bad = await runHook(stop, { ...baseEnv(port), AGENT_ISLAND_ENV_ID: env.id, AGENT_ISLAND_ENV_TOKEN: "aie_" + "x".repeat(43) });
    expect(bad).toMatchObject({ code: 0, out: "", err: "" });
    expect(seen).toHaveLength(1);
    const spooled = readFileSync(join(dir, "ai-home", "spool.ndjson"), "utf8");
    expect(spooled).toContain("sess-1");
    expect(spooled).not.toContain("x".repeat(43)); // token không bao giờ vào spool
  });

  it("duyệt quyền từ xa: nhận quyết định hợp lệ và in ra đúng một lần; luôn hỏi island (không cần config.json cục bộ)", async () => {
    const decision = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
    const { port, got } = await rawServer((_p, r) => { r.writeHead(200); r.end(decision); });
    const r = await runHook(permReq, baseEnv(port));
    expect(r).toMatchObject({ code: 0, out: decision, err: "" });
    expect(got[0]!.path).toBe("/permission");
    expect(got[0]!.headers["x-agent-island-env-token"]).toBe(TOKEN);
  });

  it("duyệt quyền: island trả {} / 503 / rác / đóng ngang → không in gì, thoát 0 (rơi về terminal)", async () => {
    for (const reply of [
      (r: import("node:http").ServerResponse) => { r.writeHead(200); r.end("{}"); },
      (r: import("node:http").ServerResponse) => { r.writeHead(503); r.end(); },
      (r: import("node:http").ServerResponse) => { r.writeHead(200); r.end("<html>"); },
      (r: import("node:http").ServerResponse) => { r.writeHead(200); r.end('{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"maybe"}}}'); },
      (r: import("node:http").ServerResponse) => { r.socket?.destroy(); },
    ]) {
      const { port } = await rawServer((_p, r) => reply(r));
      const out = await runHook(permReq, baseEnv(port));
      expect(out, String(reply)).toMatchObject({ code: 0, out: "", err: "" });
    }
  });

  it("AGENT_ISLAND_APPROVE=0: để terminal hỏi, không gửi gì", async () => {
    const { port, got } = await rawServer();
    const r = await runHook(permReq, { ...baseEnv(port), AGENT_ISLAND_APPROVE: "0" });
    expect(r).toMatchObject({ code: 0, out: "" });
    expect(got).toHaveLength(0);
  });

  it("hạn chờ quyết định vẫn ≤ 590 s và rút ngắn được bằng AGENT_ISLAND_DECISION_TIMEOUT_MS (island treo → thoát 0, không in)", async () => {
    expect(HOOK_SRC).toMatch(/DECISION_TIMEOUT_MAX = 590000/);
    const { port } = await rawServer(() => { /* không trả lời */ });
    const r = await runHook(permReq, { ...baseEnv(port), AGENT_ISLAND_DECISION_TIMEOUT_MS: "400" });
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
    expect(r.ms).toBeLessThan(5000);
  });

  it("--status ở chế độ từ xa: không gửi gì (số liệu hạn mức của máy khác không trộn vào island)", async () => {
    const { port, got } = await rawServer();
    const r = await runHook({ rate_limits: {} }, baseEnv(port), ["--status"]);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
    expect(got).toHaveLength(0);
  });

  it("island không chạy (cổng đóng): sự kiện vào spool cục bộ, quyền rơi về terminal; thoát 0, im lặng", async () => {
    const { s, port } = await rawServer();
    s.close();
    const ev = await runHook(stop, baseEnv(port));
    expect(ev).toMatchObject({ code: 0, out: "", err: "" });
    const line = JSON.parse(readFileSync(join(dir, "ai-home", "spool.ndjson"), "utf8").trim());
    expect(line.envId).toBe("e1234");
    expect(JSON.stringify(line)).not.toContain(TOKEN);
    const pm = await runHook(permReq, baseEnv(port));
    expect(pm).toMatchObject({ code: 0, out: "", err: "" });
  });

  it("địa chỉ bị tường lửa thả gói (không từ chối): quyền không treo tới 590 s mà thoát sau hạn kết nối", async () => {
    // 10.255.255.1: địa chỉ riêng không có máy nào. Tùy hệ điều hành sẽ "không tới được" ngay hoặc treo: cả hai đều phải thoát 0 nhanh.
    const r = await runHook(permReq, { ...baseEnv(1), AGENT_ISLAND_HOST: "10.255.255.1" }, [], 30_000);
    expect(r).toMatchObject({ code: 0, out: "", err: "" });
    expect(r.ms).toBeLessThan(8000);
  }, 40_000);
});

describe("hook.js từ xa: từ chối cấu hình lạ (token không bao giờ tới host lạ)", () => {
  const bad: [string, Record<string, string>][] = [
    ["host tên miền", { AGENT_ISLAND_HOST: "evil.example.com" }],
    ["host công cộng", { AGENT_ISLAND_HOST: "8.8.8.8" }],
    ["host 0.0.0.0", { AGENT_ISLAND_HOST: "0.0.0.0" }],
    ["host có cổng chèn", { AGENT_ISLAND_HOST: "127.0.0.1:80" }],
    ["host có đường dẫn", { AGENT_ISLAND_HOST: "127.0.0.1/x" }],
    ["host giả localhost", { AGENT_ISLAND_HOST: "localhost.evil.com" }],
    ["cổng chữ", { AGENT_ISLAND_PORT: "abc" }],
    ["cổng 0", { AGENT_ISLAND_PORT: "0" }],
    ["cổng 70000", { AGENT_ISLAND_PORT: "70000" }],
    ["thiếu envId", { AGENT_ISLAND_ENV_ID: "" }],
    ["envId lạ", { AGENT_ISLAND_ENV_ID: "../x" }],
    ["thiếu token", { AGENT_ISLAND_ENV_TOKEN: "" }],
    ["token ngắn", { AGENT_ISLAND_ENV_TOKEN: "abc" }],
    ["token có ký tự lạ", { AGENT_ISLAND_ENV_TOKEN: "aie_" + "a".repeat(20) + "\r\nx-evil: 1" }],
  ];
  for (const [name, patch] of bad) {
    it(`${name}: không gửi tới ai, sự kiện vào spool, quyền về terminal, thoát 0`, async () => {
      const { port, got } = await rawServer();
      mkdirSync(join(dir, "ai-home"), { recursive: true });
      writeFileSync(join(dir, "ai-home", "token"), MAIN);
      writeFileSync(join(dir, "ai-home", "config.json"), JSON.stringify({ port, approveFromIsland: true }));
      const env = { ...baseEnv(port), ...patch };
      const e = await runHook(stop, env);
      expect(e).toMatchObject({ code: 0, out: "", err: "" });
      const p = await runHook(permReq, env);
      expect(p).toMatchObject({ code: 0, out: "", err: "" });
      // Không rơi về token chính / cổng cục bộ: server cục bộ giả (cùng cổng trong config) không nhận gì.
      expect(got).toHaveLength(0);
      expect(existsSync(join(dir, "ai-home", "spool.ndjson"))).toBe(true);
    });
  }
});

describe("bản sao safeHost trong hook.js khớp isSafeHookHost", () => {
  const src = /function safeHost\(h\) \{[\s\S]*?\n\}\n/.exec(HOOK_SRC)?.[0];
  it("trích được hàm", () => { expect(src).toBeTruthy(); });
  const safeHost = new Function(`${src}; return safeHost;`)() as (h: string) => boolean;
  it("trùng trên bảng cố định và 2000 chuỗi ngẫu nhiên có hạt giống", () => {
    const table = ["localhost", "host.docker.internal", "127.0.0.1", "127.255.255.255", "10.0.0.1", "172.16.0.1", "172.31.0.1", "172.15.0.1", "172.32.0.1", "192.168.0.1", "192.169.0.1", "0.0.0.0", "8.8.8.8", "", "01.2.3.4", "1.2.3", "256.0.0.1", "::1", "LOCALHOST", "a.b", "10.0.0.1 ", "169.254.1.1"];
    for (const x of table) expect(safeHost(x), x).toBe(isSafeHookHost(x));
    let s = 123456789;
    const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 2 ** 32; };
    const alpha = ["0", "1", "2", "7", "9", "10", "127", "172", "168", "192", "255", ".", ".", ".", "a", "-", " "];
    for (let i = 0; i < 2000; i++) {
      const str = Array.from({ length: 1 + Math.floor(rnd() * 12) }, () => alpha[Math.floor(rnd() * alpha.length)]).join("");
      expect(safeHost(str), `hạt 123456789 #${i}: ${JSON.stringify(str)}`).toBe(isSafeHookHost(str));
    }
  });
});
