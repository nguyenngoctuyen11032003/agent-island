/**
 * Máy chủ HTTP cục bộ của NGƯỜI GÁC: chỉ 127.0.0.1, cổng ngẫu nhiên, token ngẫu nhiên mỗi phiên. Nhận yêu cầu hành động từ máy chủ MCP (tiến trình con của CLI).
 * Chặt: chỉ POST /v1/action (+ GET /v1/health), Authorization: Bearer so sánh thời gian hằng, Host phải là 127.0.0.1:<cổng>, KHÔNG chấp nhận Origin
 * (trình duyệt) hay Sec-Fetch-*, giới hạn thân 64 KiB, JSON, không CORS, hạn chót cho mỗi yêu cầu, khoá tạm khi dò token sai nhiều lần. Token không bao giờ vào log.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { CuResult } from "../../core/cu";

export const MAX_BODY = 64 * 1024;
export const REQUEST_TIMEOUT_MS = 125_000;
const MAX_FAILS = 20;
const LOCK_MS = 10_000;

export interface CuServerOpts {
  /** Xử lý một hành động đã xác thực. `signal` bị hủy khi máy khách (MCP) ngắt kết nối giữa chừng: người gác phải rút thẻ duyệt và không chạy gì nữa (D-G). */
  handle(tool: unknown, args: unknown, signal?: AbortSignal): Promise<CuResult>;
  /** Thông tin thêm cho GET /v1/health (vd. kích thước ảnh = không gian toạ độ). */
  info?(): Record<string, unknown> | null;
  token?: string;
  now?(): number;
  log?(msg: string): void;
}

export interface CuServer { port: number; token: string; close(): Promise<void> }

const sha = (s: string) => createHash("sha256").update(s).digest();

export function newToken(): string { return randomBytes(32).toString("hex"); }

export function startCuServer(o: CuServerOpts): Promise<CuServer> {
  const token = o.token ?? newToken();
  const tokenHash = sha(token);
  const now = o.now ?? Date.now;
  let fails = 0; let lockedUntil = 0;
  let port = 0;
  const sockets = new Set<import("node:net").Socket>();

  const send = (res: ServerResponse, status: number, body: unknown) => {
    const text = JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    res.end(text);
  };
  const authOk = (req: IncomingMessage): boolean => {
    const h = req.headers.authorization;
    const m = typeof h === "string" ? /^Bearer ([A-Za-z0-9_-]{16,128})$/.exec(h) : null;
    const got = sha(m ? m[1]! : "");
    // So sánh thời gian hằng trên băm SHA-256 (độ dài cố định) để không lộ độ dài/tiền tố.
    return timingSafeEqual(got, tokenHash) && m !== null;
  };

  const server: Server = createServer((req, res) => {
    // Chống DNS rebinding/trình duyệt: Host đúng, không Origin, không Sec-Fetch-*.
    const host = req.headers.host;
    if (host !== `127.0.0.1:${port}`) return send(res, 400, { ok: false, code: "invalid", message: "bad host" });
    if (req.headers.origin !== undefined || req.headers["sec-fetch-site"] !== undefined || req.headers["sec-fetch-mode"] !== undefined) return send(res, 403, { ok: false, code: "unauthorized", message: "browser requests are not allowed" });
    const t = now();
    if (t < lockedUntil) { res.setHeader("Retry-After", String(Math.ceil((lockedUntil - t) / 1000))); return send(res, 429, { ok: false, code: "rate-limited", message: "too many failed attempts" }); }
    if (!authOk(req)) {
      if (++fails >= MAX_FAILS) { lockedUntil = t + LOCK_MS; fails = 0; o.log?.("nhiều lần xác thực sai, khoá tạm"); }
      return send(res, 401, { ok: false, code: "unauthorized", message: "unauthorized" });
    }
    fails = 0;
    const url = req.url ?? "";
    if (url === "/v1/health") return req.method === "GET" ? send(res, 200, { ok: true, ...(o.info?.() ?? {}) }) : send(res, 405, { ok: false, code: "invalid", message: "method not allowed" });
    if (url !== "/v1/action") return send(res, 404, { ok: false, code: "invalid", message: "not found" });
    if (req.method !== "POST") { res.setHeader("Allow", "POST"); return send(res, 405, { ok: false, code: "invalid", message: "method not allowed" }); }
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return send(res, 415, { ok: false, code: "invalid", message: "content-type must be application/json" });
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > MAX_BODY) return send(res, 413, { ok: false, code: "too-large", message: "body too large" });

    const chunks: Buffer[] = []; let size = 0; let over = false;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { over = true; req.destroy(); return; }
      chunks.push(c);
    });
    req.on("error", () => { /* đóng giữa chừng */ });
    req.on("end", () => {
      if (over) return;
      let body: unknown;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return send(res, 400, { ok: false, code: "invalid", message: "invalid JSON" }); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { ok: false, code: "invalid", message: "body must be an object" });
      const { tool, args } = body as { tool?: unknown; args?: unknown };
      const ac = new AbortController();
      // Socket đóng mà chưa trả lời xong (CLI/MCP bị hủy hoặc chết): báo người gác hủy để rút thẻ duyệt đang chờ, không để "thẻ ma" còn bấm Cho phép được.
      res.on("close", () => { if (!res.writableFinished) ac.abort(); });
      o.handle(tool, args, ac.signal).then((r) => { if (!ac.signal.aborted && !res.writableEnded) send(res, 200, r); }, () => { if (!res.writableEnded && !ac.signal.aborted) send(res, 500, { ok: false, code: "failed", message: "internal error" }); });
    });
  });
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.headersTimeout = 10_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 40;
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  server.on("clientError", (_e, s) => { try { s.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"); } catch { /* socket đã đóng */ } });

  return new Promise<CuServer>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      port = (server.address() as AddressInfo).port;
      resolve({
        port, token,
        close: () => new Promise<void>((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); }),
      });
    });
  });
}
