import { afterEach, describe, expect, it } from "vitest";
import { request, type Server } from "node:http";
import { startServer, type ServerHandlers } from "../../src/main/server";

const TOKEN = "t".repeat(48);
let server: Server | undefined;
let port = 47790 + Math.floor(Math.random() * 100);

afterEach(async () => {
  if (server) { server.closeAllConnections(); await new Promise((r) => server!.close(r)); server = undefined; }
  port++;
});

interface Res { status: number; body: string }
function post(path: string, body: string | Buffer, headers: Record<string, string> = {}): Promise<Res> {
  return new Promise((resolve) => {
    const r = request({ host: "127.0.0.1", port, path, method: "POST", headers: { "x-agent-island-token": TOKEN, ...headers } }, (res) => {
      let b = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (b += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: b }));
    });
    r.on("error", () => resolve({ status: -1, body: "" }));
    r.end(body);
  });
}

function handlers(seen: unknown[] = []): ServerHandlers {
  return {
    onEvent: (e) => { seen.push(e); },
    onPermission: (_e, res) => { seen.push("perm"); void res; /* giữ mở */ },
    onStatus: () => {},
  };
}

const ev = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "Stop", session_id: "s" } });

describe("server cục bộ: bảo mật", () => {
  it("chỉ bind 127.0.0.1", async () => {
    server = await startServer(port, TOKEN, handlers());
    expect((server.address() as { address: string }).address).toBe("127.0.0.1");
  });

  it("sai token 401, có Origin 403, Host lạ (DNS rebinding) 403", async () => {
    server = await startServer(port, TOKEN, handlers());
    expect((await post("/event", ev, { "x-agent-island-token": "x" })).status).toBe(401);
    expect((await post("/event", ev, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("/event", ev, { host: `evil.example:${port}` })).status).toBe(403);
    expect((await post("/event", ev)).status).toBe(200);
  });

  it("body vượt giới hạn: trả 413 (đếm theo byte, không theo ký tự) và không gọi handler", async () => {
    const seen: unknown[] = [];
    server = await startServer(port, TOKEN, handlers(seen), { maxBody: 1000 });
    // 400 ký tự tiếng Việt có dấu = ~1200 byte UTF-8
    const big = JSON.stringify({ v: 1, ts: 1, payload: { x: "ệ".repeat(400) } });
    expect(Buffer.byteLength(big)).toBeGreaterThan(1000);
    expect(big.length).toBeLessThan(1000);
    expect((await post("/event", big)).status).toBe(413);
    expect(seen).toHaveLength(0);
  });

  it("JSON không phải object (null, mảng, số) bị từ chối 400 trước khi tới handler", async () => {
    const seen: unknown[] = [];
    server = await startServer(port, TOKEN, handlers(seen));
    for (const b of ["null", "[]", "42", '"x"', '{"v":1,"payload":"str"}']) expect((await post("/event", b)).status, b).toBe(400);
    expect(seen).toHaveLength(0);
  });

  it("giới hạn tốc độ: quá ngưỡng trong cửa sổ thì 429", async () => {
    server = await startServer(port, TOKEN, handlers(), { rateMax: 5, rateWindowMs: 60_000 });
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await post("/event", ev)).status);
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes.slice(5)).toEqual([429, 429]);
  });

  it("giới hạn số yêu cầu quyền đang treo: quá ngưỡng thì 503 ngay (hook để terminal tự hỏi)", async () => {
    const seen: unknown[] = [];
    server = await startServer(port, TOKEN, handlers(seen), { maxPending: 2 });
    const perm = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s" } });
    void post("/permission", perm);
    void post("/permission", perm);
    await new Promise((r) => setTimeout(r, 150));
    expect((await post("/permission", perm)).status).toBe(503);
    expect(seen.filter((x) => x === "perm")).toHaveLength(2);
  });
});

describe("server cục bộ: yêu cầu quyền treo lâu", () => {
  it("requestTimeout chỉ áp cho lúc nhận request: quyết định trả sau thời hạn vẫn tới được hook", async () => {
    server = await startServer(port, TOKEN, {
      onEvent: () => {}, onStatus: () => {},
      onPermission: (_e, res) => { setTimeout(() => { res.writeHead(200); res.end('{"ok":1}'); }, 1500); },
    }, { requestTimeoutMs: 500 });
    const perm = JSON.stringify({ v: 1, ts: 1, payload: { hook_event_name: "PermissionRequest", session_id: "s" } });
    const r = await post("/permission", perm);
    expect(r).toEqual({ status: 200, body: '{"ok":1}' });
  });
});
