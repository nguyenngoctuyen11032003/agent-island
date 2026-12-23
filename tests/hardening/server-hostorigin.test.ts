// M10 / 14.6: máy chủ hook chống trang web gọi vào localhost (DNS rebinding, CORS): Host/Origin/Sec-Fetch-*, token, thân quá lớn, dồn dập.
// Chạy máy chủ THẬT (cổng ngẫu nhiên 127.0.0.1) và hook thật (hook/hook.js) để chắc rằng chặn trình duyệt KHÔNG làm hỏng hook.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { request, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startServer, type ServerHandlers } from "../../src/main/server";

const TOKEN = "k".repeat(48);
const HOOK = resolve(__dirname, "../../hook/hook.js");
let server: Server | undefined;
let port = 0;
let seen: unknown[] = [];

const handlers = (): ServerHandlers => ({ onEvent: (e) => { seen.push(e); }, onPermission: (_e, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end('{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}'); }, onStatus: () => {} });
const ev = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "Stop", session_id: "s" } });

beforeEach(async () => { seen = []; server = await startServer(0, TOKEN, handlers(), { rateMax: 100000 }); port = (server.address() as AddressInfo).port; });
afterEach(async () => { if (server) { server.closeAllConnections(); await new Promise((r) => server!.close(r)); server = undefined; } });

function post(path: string, body: string | Buffer, headers: Record<string, string | string[]> = {}, hostHeader?: string): Promise<number> {
  return new Promise((resolveP) => {
    const r = request({ host: "127.0.0.1", port, path, method: "POST", setHost: hostHeader === undefined, headers: { "x-agent-island-token": TOKEN, ...(hostHeader !== undefined ? { host: hostHeader } : {}), ...headers } }, (res) => { res.resume(); res.on("end", () => resolveP(res.statusCode ?? 0)); });
    r.on("error", () => resolveP(-1));
    r.end(body);
  });
}
describe("lỗi nhận kết nối sau khi cổng đã mở", () => {
  it("hết socket (EMFILE/ENOBUFS): không thành lỗi chưa bắt, hook sau đó vẫn vào được", async () => {
    const boom = () => server!.emit("error", Object.assign(new Error("accept ENOBUFS"), { code: "ENOBUFS" }));
    expect(boom).not.toThrow();
    expect(boom).not.toThrow();
    expect(await post("/event", ev)).toBe(200);
  });
});

/** HTTP thô: kiểm hành vi khi Host vắng hoặc trùng lặp (Node client không cho gửi). */
function raw(text: string): Promise<number> {
  return new Promise((resolveP) => {
    const s = connect(port, "127.0.0.1", () => s.write(text));
    let buf = "";
    s.on("data", (c) => { buf += c; });
    s.on("close", () => resolveP(Number(/^HTTP\/1\.[01] (\d{3})/.exec(buf)?.[1] ?? -1)));
    s.on("error", () => resolveP(-1));
    setTimeout(() => s.destroy(), 1500);
  });
}

describe("hook server: chống trang web / DNS rebinding", () => {
  it("Host lạ bị 403 (kể cả dạng giả mạo gần giống)", async () => {
    for (const h of ["evil.example", `evil.example:${port}`, `127.0.0.1.evil.example:${port}`, `localhost.evil.example:${port}`, `127.0.0.1:${port + 1}`, `127.0.0.1`, `[::1]:${port}`, `0.0.0.0:${port}`, `127.1:${port}`, `2130706433:${port}`, `127.0.0.1:${port}.evil.example`]) {
      expect(await post("/event", ev, {}, h), `Host: ${h}`).toBe(403);
    }
    expect(seen).toHaveLength(0);
  });

  it("Host đúng (127.0.0.1/localhost, hoa thường) vẫn qua", async () => {
    expect(await post("/event", ev, {}, `127.0.0.1:${port}`)).toBe(200);
    expect(await post("/event", ev, {}, `localhost:${port}`)).toBe(200);
    expect(await post("/event", ev, {}, `LOCALHOST:${port}`)).toBe(200);
    expect(seen).toHaveLength(3);
  });

  it("HTTP/1.0 không có Host, và Host trùng lặp: không bao giờ tới handler", async () => {
    const body = ev;
    const base = `POST /event HTTP/1.0\r\nx-agent-island-token: ${TOKEN}\r\ncontent-length: ${body.length}\r\n\r\n${body}`;
    expect([403, 400, -1]).toContain(await raw(base));
    const dup = `POST /event HTTP/1.1\r\nHost: evil.example\r\nHost: 127.0.0.1:${port}\r\nx-agent-island-token: ${TOKEN}\r\ncontent-length: ${body.length}\r\n\r\n${body}`;
    expect([400, 403, -1]).toContain(await raw(dup));
    expect(seen).toHaveLength(0);
  });

  it("mọi dạng Origin bị 403, kể cả rỗng và 'null' (iframe sandbox/file://) — trước đây Origin rỗng lọt qua", async () => {
    for (const o of ["https://evil.example", "http://localhost:5173", `http://127.0.0.1:${port}`, "null", "", "file://"]) {
      expect(await post("/event", ev, { origin: o }), `Origin: "${o}"`).toBe(403);
    }
    expect(seen).toHaveLength(0);
  });

  it("yêu cầu do trình duyệt khởi tạo (Sec-Fetch-*) bị 403 dù có token đúng", async () => {
    for (const h of [{ "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-origin" }, { "sec-fetch-mode": "no-cors" }, { "sec-fetch-dest": "empty" }]) {
      expect(await post("/event", ev, h), JSON.stringify(h)).toBe(403);
    }
    expect(seen).toHaveLength(0);
  });

  it("token sai/thiếu/trùng lặp/dài bất thường: 401; token trong query hoặc cookie không có tác dụng", async () => {
    expect(await post("/event", ev, { "x-agent-island-token": "x" })).toBe(401);
    expect(await post("/event", ev, { "x-agent-island-token": "" })).toBe(401);
    expect(await post("/event", ev, { "x-agent-island-token": TOKEN + "x" })).toBe(401);
    expect(await post("/event", ev, { "x-agent-island-token": TOKEN.slice(0, -1) })).toBe(401);
    expect(await post("/event", ev, { "x-agent-island-token": "a".repeat(8000) })).toBe(401);
    expect(await post("/event?token=" + TOKEN, ev, { "x-agent-island-token": "" })).toBe(401);
    expect(await post("/event", ev, { "x-agent-island-token": "", cookie: `token=${TOKEN}`, authorization: `Bearer ${TOKEN}` })).toBe(401);
    expect(seen).toHaveLength(0);
  });

  it("thân quá lớn: 413 (khai báo và thực tế); đường dẫn/phương thức lạ: 404", async () => {
    const big = "x".repeat(1_100_000);
    // Máy chủ đóng kết nối ngay khi vượt hạn mức: khi máy tải nặng, máy khách có thể nhận ECONNRESET (-1) trước khi đọc được 413. Cả hai đều là từ chối.
    expect([413, -1]).toContain(await post("/event", big));
    expect(await post("/admin", ev)).toBe(404);
    expect(await post("/event/../permission", ev)).toBe(404);
    const get = await new Promise<number>((r) => { request({ host: "127.0.0.1", port, path: "/event", method: "GET", headers: { "x-agent-island-token": TOKEN } }, (res) => { res.resume(); r(res.statusCode ?? 0); }).end(); });
    expect(get).toBe(404);
    expect(seen).toHaveLength(0);
  });

  it("chỉ lắng nghe 127.0.0.1", () => {
    expect((server!.address() as AddressInfo).address).toBe("127.0.0.1");
  });
});

describe("hook server: dồn dập", () => {
  it("quá hạn mức: 429 từ yêu cầu thứ N+1; yêu cầu sai Host/Origin không tốn hạn mức của hook thật", async () => {
    await new Promise((r) => server!.close(r)); server = undefined;
    server = await startServer(0, TOKEN, handlers(), { rateMax: 10, rateWindowMs: 60_000 });
    port = (server.address() as AddressInfo).port;
    for (let i = 0; i < 30; i++) expect(await post("/event", ev, { origin: "https://evil.example" })).toBe(403);
    for (let i = 0; i < 30; i++) expect(await post("/event", ev, { "x-agent-island-token": "sai" })).toBe(401);
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push(await post("/event", ev));
    expect(codes.filter((c) => c === 200)).toHaveLength(10);
    expect(codes.slice(10)).toEqual([429, 429]);
  });

  it("300 yêu cầu song song với Host/Origin lạ: server vẫn sống và đáp đúng hook thật sau đó", async () => {
    const codes = await Promise.all(Array.from({ length: 300 }, (_, i) => post("/event", ev, i % 2 ? { origin: "https://evil.example" } : {}, i % 2 ? undefined : `evil${i}.example:${port}`)));
    // 403 hoặc -1: server đóng kết nối ngay khi từ chối (không đọc thân), nên một phần client thấy ECONNRESET. Điều bắt buộc: không cái nào tới handler.
    expect(codes.every((c) => c === 403 || c === -1)).toBe(true);
    expect(codes.filter((c) => c === 403).length).toBeGreaterThan(100);
    expect(seen).toHaveLength(0);
    expect(await post("/event", ev)).toBe(200);
  });
});

describe("hook thật (hook/hook.js) vẫn qua sau khi chặn trình duyệt", () => {
  let home: string;
  beforeEach(() => { home = mkdtempSync(join(tmpdir(), "ai-sec-hook-")); });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  function runHook(stdin: string, extraEnv: Record<string, string> = {}): Promise<{ code: number | null; out: string; err: string }> {
    return new Promise((res) => {
      const env: Record<string, string> = {};
      for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("AGENT_ISLAND_") && !k.startsWith("CLAUDE")) env[k] = v;
      const p = spawn(process.execPath, [HOOK], { env: { ...env, AGENT_ISLAND_HOME: home, HOME: home, USERPROFILE: home, ...extraEnv } });
      let out = "", err = "";
      p.stdout.on("data", (c) => (out += c)); p.stderr.on("data", (c) => (err += c));
      const t = setTimeout(() => p.kill(), 20_000);
      p.on("close", (code) => { clearTimeout(t); res({ code, out, err }); });
      p.stdin.end(stdin);
    });
  }

  it("sự kiện thường tới handler (token chính, Host 127.0.0.1:cổng, không Origin)", async () => {
    writeFileSync(join(home, "token"), TOKEN);
    writeFileSync(join(home, "config.json"), JSON.stringify({ port }));
    const r = await runHook(JSON.stringify({ hook_event_name: "Stop", session_id: "real-hook-1", cwd: "C:/x" }));
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(seen).toHaveLength(1);
  });

  it("yêu cầu quyền: nhận quyết định allow hợp lệ qua /permission", async () => {
    writeFileSync(join(home, "token"), TOKEN);
    writeFileSync(join(home, "config.json"), JSON.stringify({ port, approveFromIsland: true }));
    const r = await runHook(JSON.stringify({ hook_event_name: "PermissionRequest", session_id: "real-hook-2", tool_name: "Bash", tool_input: { command: "ls" } }));
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out).hookSpecificOutput.decision.behavior).toBe("allow");
  });

  it("hook chạy chế độ từ xa (token môi trường + env-id) vẫn qua kiểm Host/Origin", async () => {
    await new Promise((r) => server!.close(r)); server = undefined;
    const envTok = "aie_" + "Zz9".repeat(14);
    server = await startServer(0, TOKEN, handlers(), { verifyEnv: (id, t) => (id === "e1" && t === envTok ? ({ id: "e1", label: "wsl", kind: "wsl" } as never) : null) });
    port = (server.address() as AddressInfo).port;
    const r = await runHook(JSON.stringify({ hook_event_name: "Stop", session_id: "real-hook-3" }), { AGENT_ISLAND_HOST: "127.0.0.1", AGENT_ISLAND_PORT: String(port), AGENT_ISLAND_ENV_ID: "e1", AGENT_ISLAND_ENV_TOKEN: envTok });
    expect(r.code).toBe(0);
    expect(seen).toHaveLength(1);
  });
});
