import { createServer, type Server } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { HookEnvelope } from "../adapters/hooks";

export interface ServerHandlers {
  onEvent(env: HookEnvelope): void;
  onPermission(env: HookEnvelope, res: import("node:http").ServerResponse): void;
  onStatus(payload: Record<string, unknown>): void;
}

export interface ServerOptions {
  /** Kích thước body tối đa (byte). */
  maxBody?: number;
  /** Số yêu cầu đã xác thực tối đa trong một cửa sổ (chống vòng lặp hook / tiến trình cục bộ spam). */
  rateMax?: number;
  rateWindowMs?: number;
  /** Số yêu cầu quyền được treo cùng lúc (mỗi cái giữ một kết nối tới 10 phút). */
  maxPending?: number;
  /** Thời gian tối đa để nhận xong request (không tính lúc chờ trả lời quyền). */
  requestTimeoutMs?: number;
}

const DEFAULTS: Required<ServerOptions> = { maxBody: 1_000_000, rateMax: 3000, rateWindowMs: 10_000, maxPending: 64, requestTimeoutMs: 30_000 };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Server cục bộ: chỉ 127.0.0.1, bắt buộc token (so sánh hằng-thời-gian), từ chối Origin/Host lạ, giới hạn body + tốc độ. */
export function startServer(port: number, token: string, h: ServerHandlers, options: ServerOptions = {}): Promise<Server> {
  const o = { ...DEFAULTS, ...options };
  const want = Buffer.from(token);
  let windowStart = 0;
  let windowCount = 0;
  let pending = 0;
  const server = createServer((req, res) => {
    const fail = (code: number) => {
      if (res.headersSent) return;
      res.writeHead(code, { connection: "close" });
      res.end();
    };
    // Chống trang web bất kỳ (CORS/DNS rebinding).
    if (req.headers.origin) return fail(403);
    const host = (req.headers.host ?? "").toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return fail(403);
    const got = Buffer.from(String(req.headers["x-agent-island-token"] ?? ""));
    if (want.length === 0 || got.length !== want.length || !timingSafeEqual(got, want)) return fail(401);
    if (req.method !== "POST" || (req.url !== "/event" && req.url !== "/permission" && req.url !== "/status")) return fail(404);
    const now = Date.now();
    if (now - windowStart >= o.rateWindowMs) { windowStart = now; windowCount = 0; }
    if (++windowCount > o.rateMax) return fail(429);
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > o.maxBody) return fail(413);
    if (req.url === "/permission" && pending >= o.maxPending) return fail(503);

    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (c: Buffer) => {
      if (tooBig) return;
      size += c.length;
      if (size > o.maxBody) { tooBig = true; chunks.length = 0; fail(413); req.resume(); }
      else chunks.push(c);
    });
    req.on("error", () => {});
    req.on("end", () => {
      if (tooBig) return;
      let env: HookEnvelope;
      try {
        const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!isObj(v) || (v.payload !== undefined && !isObj(v.payload))) return fail(400);
        env = v as unknown as HookEnvelope;
      } catch {
        return fail(400);
      }
      try {
        if (req.url === "/permission") {
          // Client đã bỏ đi trước khi ta xử lý: 'close' sẽ không phát nữa, đừng đếm/giữ một yêu cầu không ai nghe.
          if (res.destroyed || res.socket?.destroyed) return;
          pending++;
          res.once("close", () => { pending--; });
          return h.onPermission(env, res);
        }
        if (req.url === "/status") { h.onStatus((env.payload ?? {}) as Record<string, unknown>); res.writeHead(200); return void res.end("{}"); }
        h.onEvent(env);
        res.writeHead(200);
        res.end("{}");
      } catch {
        fail(500);
      }
    });
  });
  server.requestTimeout = o.requestTimeoutMs;
  server.headersTimeout = Math.min(10_000, o.requestTimeoutMs);
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server)); // không bao giờ 0.0.0.0
  });
}
