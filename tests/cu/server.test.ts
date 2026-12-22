import { readFileSync } from "node:fs";
import { request } from "node:http";
import { describe, expect, it, afterEach } from "vitest";
import { startCuServer, MAX_BODY, type CuServer } from "../../src/main/cu/server";

let srv: CuServer | null = null;
afterEach(async () => { await srv?.close(); srv = null; });

interface Res { status: number; body: string; headers: Record<string, string | string[] | undefined> }
function http(port: number, o: { method?: string; path?: string; headers?: Record<string, string>; body?: string | Buffer; host?: string | null }): Promise<Res> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { ...(o.headers ?? {}) };
    if (o.host !== null) headers.Host = o.host ?? `127.0.0.1:${port}`;
    const req = request({ host: "127.0.0.1", port, method: o.method ?? "POST", path: o.path ?? "/v1/action", headers, setHost: false }, (res) => {
      const ch: Buffer[] = []; res.on("data", (c) => ch.push(c)); res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(ch).toString("utf8"), headers: res.headers }));
    });
    req.on("error", reject);
    if (o.body !== undefined) req.write(o.body);
    req.end();
  });
}
const json = (token: string, extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...extra });
async function boot(handle = async (tool: unknown, args: unknown) => ({ ok: true as const, text: `got ${String(tool)} ${JSON.stringify(args)}` }), now?: () => number) {
  srv = await startCuServer({ handle, now }); return srv;
}

describe("máy chủ người gác: xác thực", () => {
  it("nghe 127.0.0.1, cổng ngẫu nhiên, token 64 hex khác nhau mỗi lần", async () => {
    const a = await boot(); const tokenA = a.token; await a.close(); srv = null;
    const b = await boot();
    expect(b.port).toBeGreaterThan(1024); expect(b.token).toMatch(/^[0-9a-f]{64}$/); expect(b.token).not.toBe(tokenA);
  });
  it("token đúng → 200 và chuyển tool/args cho người gác", async () => {
    const s = await boot();
    const r = await http(s.port, { headers: json(s.token), body: JSON.stringify({ tool: "click", args: { x: 1, y: 2 } }) });
    expect(r.status).toBe(200); expect(JSON.parse(r.body)).toEqual({ ok: true, text: 'got click {"x":1,"y":2}' });
    expect(r.headers["access-control-allow-origin"]).toBeUndefined(); expect(r.headers["cache-control"]).toBe("no-store");
  });
  it("thiếu/sai token, sai lược đồ, token ngắn → 401, người gác KHÔNG được gọi", async () => {
    let called = 0; const s = await boot(async () => { called++; return { ok: true, text: "x" }; });
    const body = JSON.stringify({ tool: "screenshot" });
    for (const h of [{ "Content-Type": "application/json" }, json("0".repeat(64)), json("abc"), { ...json(s.token), Authorization: `Basic ${s.token}` }, { ...json(s.token), Authorization: `Bearer ${s.token}x` }, { ...json(s.token), Authorization: `bearer ${s.token}` }]) {
      const r = await http(s.port, { headers: h, body }); expect(r.status, JSON.stringify(h)).toBe(401);
    }
    expect(called).toBe(0);
  });
  it("khoá tạm sau 20 lần sai, kể cả token đúng; hết khoá thì dùng lại được", async () => {
    let t = 1_000_000; const s = await boot(undefined, () => t);
    for (let i = 0; i < 20; i++) await http(s.port, { headers: json("f".repeat(64)), body: "{}" });
    expect((await http(s.port, { headers: json(s.token), body: JSON.stringify({ tool: "screenshot" }) })).status).toBe(429);
    t += 11_000; expect((await http(s.port, { headers: json(s.token), body: JSON.stringify({ tool: "screenshot" }) })).status).toBe(200);
  });
  it("token không xuất hiện trong thông điệp lỗi/tiêu đề trả lời", async () => {
    const s = await boot(); const r = await http(s.port, { headers: json(s.token), path: "/nope", body: "{}" });
    expect(r.status).toBe(404); expect(JSON.stringify(r)).not.toContain(s.token);
  });
});

describe("máy chủ người gác: ràng buộc giao thức", () => {
  it("Host sai (DNS rebinding) → 400; có Origin hoặc Sec-Fetch-* (trình duyệt) → 403 dù token đúng", async () => {
    const s = await boot(); const b = JSON.stringify({ tool: "screenshot" });
    expect((await http(s.port, { headers: json(s.token), body: b, host: "evil.example:80" })).status).toBe(400);
    expect((await http(s.port, { headers: json(s.token), body: b, host: `localhost:${s.port}` })).status).toBe(400);
    expect((await http(s.port, { headers: json(s.token, { Origin: "http://evil.example" }), body: b })).status).toBe(403);
    expect((await http(s.port, { headers: json(s.token, { "Sec-Fetch-Site": "cross-site" }), body: b })).status).toBe(403);
    expect((await http(s.port, { headers: json(s.token, { "Sec-Fetch-Mode": "cors" }), body: b })).status).toBe(403);
  });
  it("OPTIONS (preflight CORS) không được trả CORS; GET /v1/action 405; đường dẫn/phương thức lạ", async () => {
    const s = await boot();
    const o = await http(s.port, { method: "OPTIONS", headers: json(s.token) }); expect(o.status).toBe(405); expect(o.headers["access-control-allow-origin"]).toBeUndefined();
    expect((await http(s.port, { method: "GET", headers: json(s.token) })).status).toBe(405);
    expect((await http(s.port, { method: "PUT", headers: json(s.token), body: "{}" })).status).toBe(405);
    expect((await http(s.port, { method: "GET", path: "/v1/health", headers: json(s.token) })).status).toBe(200);
    expect((await http(s.port, { path: "/", headers: json(s.token), body: "{}" })).status).toBe(404);
    expect((await http(s.port, { path: "/v1/action/../x", headers: json(s.token), body: "{}" })).status).toBe(404);
  });
  it("Content-Type phải là JSON; JSON hỏng/không phải object → 4xx", async () => {
    const s = await boot();
    expect((await http(s.port, { headers: { Authorization: `Bearer ${s.token}`, "Content-Type": "text/plain" }, body: "{}" })).status).toBe(415);
    expect((await http(s.port, { headers: json(s.token), body: "{nope" })).status).toBe(400);
    expect((await http(s.port, { headers: json(s.token), body: "[1]" })).status).toBe(400);
    expect((await http(s.port, { headers: json(s.token), body: "null" })).status).toBe(400);
  });
  it("thân quá 64 KiB → 413 (khai báo) hoặc cắt kết nối (không khai báo); người gác không được gọi", async () => {
    let called = 0; const s = await boot(async () => { called++; return { ok: true, text: "x" }; });
    const big = Buffer.alloc(MAX_BODY + 10, 97);
    expect((await http(s.port, { headers: json(s.token, { "Content-Length": String(big.length) }), body: big })).status).toBe(413);
    // Không khai báo độ dài (chunked): máy chủ cắt kết nối khi vượt ngưỡng.
    const chunked = await http(s.port, { headers: json(s.token), body: big }).then((r) => r.status, () => "hang-up");
    expect([413, "hang-up"]).toContain(chunked);
    expect(called).toBe(0);
  });
  it("lỗi trong người gác → 500 chung chung (không lộ chi tiết)", async () => {
    const s = await boot(async () => { throw new Error("SECRET-DETAIL"); });
    const r = await http(s.port, { headers: json(s.token), body: JSON.stringify({ tool: "screenshot" }) });
    expect(r.status).toBe(500); expect(r.body).not.toMatch(/SECRET-DETAIL/);
  });
  it("mã nguồn: so sánh token bằng timingSafeEqual trên băm; bind 127.0.0.1; không CORS", () => {
    const t = readFileSync("src/main/cu/server.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(t).toMatch(/timingSafeEqual\(got, tokenHash\)/); expect(t).toMatch(/listen\(0, "127\.0\.0\.1"/); expect(t).not.toMatch(/Access-Control-Allow/i); expect(t).not.toMatch(/0\.0\.0\.0/);
  });
  it("đóng máy chủ: cổng ngừng nhận", async () => {
    const s = await boot(); const port = s.port; await s.close(); srv = null;
    await expect(http(port, { headers: json(s.token), body: "{}" })).rejects.toBeTruthy();
  });
});


describe("D-G: máy khách (MCP) ngắt kết nối giữa chừng → người gác được báo HỦY", () => {
  it("socket đóng khi đang xử lý → signal.aborted = true (guard hủy thẻ duyệt, không chạy hành động)", async () => {
    let seen: AbortSignal | undefined; let release: (() => void) | undefined;
    const s = await boot(async (_t, _a, signal?: AbortSignal) => { seen = signal; await new Promise<void>((r) => { release = r; signal?.addEventListener("abort", () => r(), { once: true }); }); return { ok: true, text: "late" }; });
    await new Promise<void>((resolve) => {
      const req = request({ host: "127.0.0.1", port: s.port, method: "POST", path: "/v1/action", headers: { Host: `127.0.0.1:${s.port}`, ...json(s.token) }, setHost: false });
      req.on("error", () => undefined); req.end(JSON.stringify({ tool: "computer", args: { action: "left_click" } }));
      setTimeout(() => { req.destroy(); resolve(); }, 80);
    });
    for (let i = 0; i < 40 && !seen?.aborted; i++) await new Promise((r) => setTimeout(r, 25));
    release?.(); expect(seen).toBeDefined(); expect(seen!.aborted).toBe(true);
  });
  it("kết thúc bình thường thì KHÔNG bị coi là hủy", async () => {
    let seen: AbortSignal | undefined; const s = await boot(async (_t, _a, signal?: AbortSignal) => { seen = signal; return { ok: true, text: "x" }; });
    const r = await http(s.port, { headers: json(s.token), body: JSON.stringify({ tool: "computer", args: {} }) }); expect(r.status).toBe(200);
    await new Promise((r2) => setTimeout(r2, 60)); expect(seen!.aborted).toBe(false);
  });
});
