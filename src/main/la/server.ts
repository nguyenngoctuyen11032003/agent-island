/**
 * Máy chủ HTTP cục bộ của Live Activity (13.2). `node:http` thuần, CHỈ nghe 127.0.0.1.
 *
 *   POST   /v1/activities        { …LiveActivityInput }       → 200 { ok:true, id }
 *   DELETE /v1/activities/:id                                 → 200 { ok:true }   (idempotent: không có cũng 200)
 *   GET    /v1/activities                                     → 200 { activities: LiveActivity[] }  (chỉ của plugin gọi)
 *   GET    /v1/health                                         → 200 { ok:true, v:1 }  (không cần token, không lộ thông tin)
 *   POST   /v1/webhook/:provider                              → giao cho LaConnector.webhooks[provider] (không dùng token plugin)
 *   GET    /v1/ws                                             → nâng cấp WebSocket
 * Lỗi: { error:{ code, message, field?, retryAfterSec? } } với mã HTTP theo LA_ERROR_HTTP (+ `Retry-After` khi 429).
 *
 * Phòng thủ: Host phải là 127.0.0.1:<cổng>/localhost:<cổng> (chống DNS-rebinding); `Origin` không rỗng → 403 (chặn trang web gọi vào);
 * `Sec-Fetch-Site` khác "none" → 403; không CORS; token chỉ ở header `Authorization: Bearer`; thân đọc dừng sớm khi vượt
 * `maxBodyBytes` (413 + đóng kết nối); timeout request/header; giới hạn kết nối; không bao giờ ghi token/nội dung/đường dẫn thô vào log.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { performance } from "node:perf_hooks";
import { createRateLimiter } from "../../core/la-limits";
import { looksLikeToken, redactTokens } from "../../core/la-token";
import { LA_API_VERSION, LA_CONNECTOR_IDS, LA_ERROR_HTTP, LA_HOST, LA_ID_RE, LA_LIMITS, type LaConnectorId, type LaError, type LaResult, type LaSecretStore, type LaWebhookHandler } from "../../core/m9-types";
import type { LaRegistry } from "./registry";
import { builtinSource, type LaService } from "./service";
import { createWsHub, isValidWsKey, type WsHub } from "./ws";

export const LA_WEBHOOK_MAX_BODY_BYTES = 65_536;
const WEBHOOK_PER_SEC = 10;

export interface LaServerDeps {
  /** Chỉ chấp nhận LA_HOST; giá trị khác → ném khi tạo. */
  host?: string;
  /** Cổng; 0 = cổng ngẫu nhiên (test). */
  port: number;
  registry: LaRegistry;
  service: LaService;
  secrets: LaSecretStore;
  /** Tìm handler webhook trong connector ĐANG CHẠY. */
  findWebhook(provider: string): { connector: LaConnectorId; handler: LaWebhookHandler } | undefined;
  now?: () => number;
  log?: (msg: string) => void;
  maxBodyBytes?: number;
  webhookMaxBodyBytes?: number;
  maxHttpConnections?: number;
  maxWsConnections?: number;
  requestTimeoutMs?: number;
  headersTimeoutMs?: number;
  keepAliveTimeoutMs?: number;
  authTimeoutMs?: number;
  pingIntervalMs?: number;
}
export interface LaServer {
  listen(): Promise<{ port: number }>;
  close(): Promise<void>;
  port(): number | undefined;
  listening(): boolean;
  connectionCount(): number;
  wsCount(): number;
}

const SAFE_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } as const;

function errorBody(e: LaError): string {
  return JSON.stringify({ error: { code: e.code, message: redactTokens(e.message), ...(e.field !== undefined ? { field: e.field } : {}), ...(e.retryAfterSec !== undefined ? { retryAfterSec: e.retryAfterSec } : {}) } });
}
const httpOf = (code: string): number => (LA_ERROR_HTTP as Record<string, number>)[code] ?? 500;

export function createLaServer(deps: LaServerDeps): LaServer {
  if (deps.host !== undefined && deps.host !== LA_HOST) throw new Error(`Cổng Live Activity chỉ được nghe ${LA_HOST}`);
  const log = (m: string): void => { try { deps.log?.(redactTokens(m)); } catch { /* bỏ qua */ } };
  const maxBody = deps.maxBodyBytes ?? LA_LIMITS.maxBodyBytes;
  const maxWebhookBody = deps.webhookMaxBodyBytes ?? LA_WEBHOOK_MAX_BODY_BYTES;
  const now = deps.now ?? (() => Date.now());
  const webhookLimiter = createRateLimiter({ perSec: WEBHOOK_PER_SEC });
  const sockets = new Set<Socket>();
  let server: Server | undefined;
  let boundPort: number | undefined;
  let hub: WsHub | undefined;

  const makeHub = (): WsHub => createWsHub({
    maxConnections: deps.maxWsConnections ?? LA_LIMITS.maxWsConnections,
    maxMessageBytes: maxBody,
    ...(deps.authTimeoutMs !== undefined ? { authTimeoutMs: deps.authTimeoutMs } : {}),
    ...(deps.pingIntervalMs !== undefined ? { pingIntervalMs: deps.pingIntervalMs } : {}),
    log,
    handler: {
      authenticate(token) {
        const r = deps.registry.authenticate(token);
        if (!r.ok) return r;
        deps.registry.touch(r.value.id);
        return { ok: true, value: { pluginId: r.value.id } };
      },
      push: (pluginId, activity) => deps.service.push(pluginId, activity, { t0: performance.now() }),
      remove(pluginId, id) {
        const r = deps.service.remove(pluginId, id);
        return r.ok || r.error.code === "not_found" ? { ok: true, value: null } : r;
      },
      isActive(pluginId) { const r = deps.registry.get(pluginId); return !!r && deps.registry.state(r) === "active"; },
    },
  });

  // ── Tiện ích phản hồi ──
  const respond = (req: IncomingMessage, res: ServerResponse, status: number, body: string, extra: Record<string, string> = {}, closeConn = false): void => {
    if (res.headersSent || res.destroyed || res.writableEnded) return;
    res.writeHead(status, { ...SAFE_HEADERS, "Content-Length": Buffer.byteLength(body), ...extra, ...(closeConn ? { Connection: "close" } : {}) });
    res.end(body, () => { if (closeConn) { try { req.socket.destroySoon(); } catch { /* đã đóng */ } } });
  };
  const fail = (req: IncomingMessage, res: ServerResponse, route: string, e: LaError, closeConn = false): void => {
    const status = httpOf(e.code);
    const extra: Record<string, string> = {};
    if (status === 429 && e.retryAfterSec !== undefined) extra["Retry-After"] = String(e.retryAfterSec);
    if (status === 405) extra["Allow"] = "GET, POST, DELETE";
    log(`${status} ${route} ${e.code}`);
    // Phản hồi lỗi khi thân request chưa đọc: đóng kết nối để không phải nuốt phần thân còn lại.
    const hasBody = req.headers["content-length"] !== undefined && req.headers["content-length"] !== "0" || req.headers["transfer-encoding"] !== undefined;
    respond(req, res, status, errorBody(e), extra, closeConn || hasBody);
  };
  const ok = (req: IncomingMessage, res: ServerResponse, body: unknown): void => respond(req, res, 200, JSON.stringify(body));

  // ── Kiểm Host/Origin ──
  const guard = (headers: IncomingMessage["headers"]): LaError | undefined => {
    const p = boundPort;
    const host = headers.host;
    if (p === undefined || typeof host !== "string") return { code: "forbidden", message: "Host không hợp lệ" };
    const h = host.toLowerCase();
    if (h !== `127.0.0.1:${p}` && h !== `localhost:${p}`) return { code: "forbidden", message: "Host không hợp lệ" };
    if (headers.origin !== undefined) return { code: "forbidden", message: "Không nhận request từ trang web (Origin)" };
    const sfs = headers["sec-fetch-site"];
    if (sfs !== undefined && sfs !== "none") return { code: "forbidden", message: "Không nhận request chéo trang" };
    return undefined;
  };

  const bearer = (headers: IncomingMessage["headers"]): string | undefined => {
    const a = headers.authorization;
    if (typeof a !== "string" || a.length > 200) return undefined;
    const m = /^bearer[ \t]+(\S+)$/i.exec(a.trim());
    return m ? (m[1] as string) : undefined;
  };
  const authenticate = (headers: IncomingMessage["headers"]): LaResult<{ id: string }> => {
    const t = bearer(headers);
    if (t === undefined || !looksLikeToken(t)) return { ok: false, error: { code: "unauthorized", message: "Thiếu hoặc sai Authorization: Bearer <token>" } };
    const r = deps.registry.authenticate(t);
    if (!r.ok) return r;
    deps.registry.touch(r.value.id);
    return { ok: true, value: { id: r.value.id } };
  };

  // Giải mã UTF-8 NGHIÊM: byte hỏng không được lặng lẽ thành U+FFFD rồi lọt vào activity/HMAC. ignoreBOM giữ BOM (JSON.parse sẽ từ chối như trước).
  const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  type Body = { ok: true; text: string } | { ok: false; reason: "too_large" | "aborted" | "bad_utf8" };
  const readBody = (req: IncomingMessage, max: number): Promise<Body> => new Promise((resolve) => {
    const cl = req.headers["content-length"];
    if (cl !== undefined && (!/^\d{1,12}$/.test(cl) || Number(cl) > max)) { resolve({ ok: false, reason: "too_large" }); return; }
    const chunks: Buffer[] = [];
    let total = 0;
    let done = false;
    const finish = (r: Body): void => {
      if (done) return;
      done = true;
      req.off("data", onData); req.off("end", onEnd); req.off("error", onErr); req.off("close", onClose); req.off("aborted", onClose);
      if (!r.ok) req.pause();
      resolve(r);
    };
    const onData = (c: Buffer): void => {
      total += c.length;
      if (total > max) { chunks.length = 0; finish({ ok: false, reason: "too_large" }); return; }
      chunks.push(c);
    };
    const onEnd = (): void => {
      let text: string;
      try { text = strictUtf8.decode(Buffer.concat(chunks)); } catch { finish({ ok: false, reason: "bad_utf8" }); return; }
      finish({ ok: true, text });
    };
    const onErr = (): void => finish({ ok: false, reason: "aborted" });
    const onClose = (): void => { if (!req.complete) finish({ ok: false, reason: "aborted" }); };
    req.on("data", onData); req.on("end", onEnd); req.on("error", onErr); req.on("close", onClose); req.on("aborted", onClose);
  });

  const isJson = (h: IncomingMessage["headers"]): boolean => typeof h["content-type"] === "string" && /^application\/json[ \t]*(;.*)?$/i.test(h["content-type"]);
  const pathOf = (url: string | undefined): string => { const u = url ?? ""; const q = u.indexOf("?"); return q === -1 ? u : u.slice(0, q); };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const t0 = performance.now();
    const method = req.method ?? "";
    const path = pathOf(req.url);
    const g = guard(req.headers);
    if (g) return fail(req, res, "guard", g, true);

    // ── Định tuyến ──
    let route: "push" | "remove" | "list" | "health" | "webhook" | "ws" | undefined;
    let param = "";
    let allowedMethod = true;
    if (path === "/v1/activities") { route = method === "POST" ? "push" : method === "GET" ? "list" : undefined; if (!route) allowedMethod = false; }
    else if (path.startsWith("/v1/activities/") && path.length > "/v1/activities/".length && !path.slice(15).includes("/")) { param = path.slice(15); route = method === "DELETE" ? "remove" : undefined; if (!route) allowedMethod = false; }
    else if (path === "/v1/health") { route = method === "GET" ? "health" : undefined; if (!route) allowedMethod = false; }
    else if (path === "/v1/ws") { route = method === "GET" ? "ws" : undefined; if (!route) allowedMethod = false; }
    else if (path.startsWith("/v1/webhook/") && !path.slice(12).includes("/")) { param = path.slice(12); route = method === "POST" ? "webhook" : undefined; if (!route) allowedMethod = false; }
    if (!route) {
      return allowedMethod
        ? fail(req, res, "unknown", { code: "not_found", message: "Không có đường dẫn này" })
        : fail(req, res, "method", { code: "method_not_allowed", message: "Phương thức không được hỗ trợ" });
    }

    if (route === "health") return ok(req, res, { ok: true, v: LA_API_VERSION });
    if (route === "ws") return fail(req, res, "ws", { code: "bad_schema", message: "Cần nâng cấp WebSocket (Upgrade: websocket)" });

    if (route === "webhook") {
      if (!/^[a-z][a-z0-9-]{0,31}$/.test(param)) return fail(req, res, "webhook", { code: "not_found", message: "Không có webhook này" });
      const wh = deps.findWebhook(param);
      if (!wh) return fail(req, res, "webhook", { code: "not_found", message: "Không có webhook này" });
      const lim = webhookLimiter.take(param, now());
      if (!lim.ok) return fail(req, res, "webhook", { code: "rate_limited", message: "Webhook quá nhanh", retryAfterSec: lim.retryAfterSec }, true);
      const b = await readBody(req, maxWebhookBody);
      if (!b.ok) return b.reason === "too_large" ? fail(req, res, "webhook", { code: "too_large", message: "Thân request quá lớn" }, true) : b.reason === "bad_utf8" ? fail(req, res, "webhook", { code: "bad_json", message: "Thân request không phải UTF-8 hợp lệ" }) : undefined;
      const headers: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v[0] : v;
      let r: LaResult<unknown>;
      try { r = wh.handler({ headers, body: b.text }, { secrets: deps.secrets, now }); } catch { return fail(req, res, "webhook", { code: "internal", message: "Lỗi nội bộ khi xử lý webhook" }); }
      if (!r.ok) return fail(req, res, "webhook", r.error);
      if (r.value === null || r.value === undefined) return ok(req, res, { ok: true });
      const p = deps.service.push(builtinSource(wh.connector), r.value, { t0 });
      if (!p.ok) return fail(req, res, "webhook", p.error);
      return ok(req, res, { ok: true, id: p.value.id });
    }

    // ── Các route cần token plugin ──
    const a = authenticate(req.headers);
    if (!a.ok) return fail(req, res, route, a.error);
    const pluginId = a.value.id;

    if (route === "list") return ok(req, res, { activities: deps.service.store.listBySource(pluginId) });

    if (route === "remove") {
      let id: string;
      try { id = decodeURIComponent(param); } catch { return fail(req, res, route, { code: "bad_schema", message: "Mã id không hợp lệ", field: "id" }); }
      if (!LA_ID_RE.test(id)) return fail(req, res, route, { code: "bad_schema", message: "Mã id không hợp lệ", field: "id" });
      const r = deps.service.remove(pluginId, id);
      if (!r.ok && r.error.code !== "not_found") return fail(req, res, route, r.error);
      return ok(req, res, { ok: true });
    }

    // push
    if (!isJson(req.headers)) return fail(req, res, route, { code: "bad_json", message: "Content-Type phải là application/json" }, true);
    const b = await readBody(req, maxBody);
    if (!b.ok) return b.reason === "too_large" ? fail(req, res, route, { code: "too_large", message: "Thân request quá lớn" }, true) : b.reason === "bad_utf8" ? fail(req, res, route, { code: "bad_json", message: "Thân request không phải UTF-8 hợp lệ" }) : undefined;
    let json: unknown;
    try { json = JSON.parse(b.text); } catch { return fail(req, res, route, { code: "bad_json", message: "Thân request không phải JSON hợp lệ" }); }
    const r = deps.service.push(pluginId, json, { t0 });
    if (!r.ok) return fail(req, res, route, r.error);
    return ok(req, res, { ok: true, id: r.value.id });
  };

  // ── Nâng cấp WebSocket ──
  const rawReject = (socket: Socket, e: LaError): void => {
    const body = errorBody(e);
    socket.on("error", () => {});
    log(`${httpOf(e.code)} ws ${e.code}`);
    try {
      socket.end(`HTTP/1.1 ${httpOf(e.code)} Error\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`);
      socket.destroySoon();
    } catch { socket.destroy(); }
  };
  const onUpgrade = (req: IncomingMessage, socket: Socket, head: Buffer): void => {
    try {
      const h = req.headers;
      const g = guard(h);
      if (g) return rawReject(socket, g);
      if (req.method !== "GET" || pathOf(req.url) !== "/v1/ws") return rawReject(socket, { code: "not_found", message: "Không có đường dẫn này" });
      const up = h.upgrade, conn = h.connection;
      if (typeof up !== "string" || up.toLowerCase() !== "websocket" || typeof conn !== "string" || !/(^|,)\s*upgrade\s*(,|$)/i.test(conn) || h["sec-websocket-version"] !== "13" || !isValidWsKey(h["sec-websocket-key"])) {
        return rawReject(socket, { code: "bad_schema", message: "Yêu cầu nâng cấp WebSocket không hợp lệ" });
      }
      if (!hub || hub.full()) return rawReject(socket, { code: "quota_exceeded", message: "Quá số kết nối WebSocket tối đa" });
      let pluginId: string | undefined;
      if (h.authorization !== undefined) {
        const a = authenticate(h);
        if (!a.ok) return rawReject(socket, a.error);
        pluginId = a.value.id;
      }
      hub.upgrade(req, socket, head, pluginId);
    } catch {
      try { socket.destroy(); } catch { /* đã đóng */ }
    }
  };

  return {
    listen() {
      if (server) return Promise.reject(new Error("Máy chủ đã chạy"));
      hub = makeHub();
      const s = createServer({ maxHeaderSize: 8192, keepAliveTimeout: deps.keepAliveTimeoutMs ?? 5000, connectionsCheckingInterval: 1000, requestTimeout: deps.requestTimeoutMs ?? 10_000, headersTimeout: deps.headersTimeoutMs ?? 5000 }, (req, res) => {
        handle(req, res).catch(() => fail(req, res, "internal", { code: "internal", message: "Lỗi nội bộ" }, true));
      });
      s.maxConnections = deps.maxHttpConnections ?? 64;
      s.on("connection", (sock: Socket) => { sockets.add(sock); sock.on("close", () => sockets.delete(sock)); });
      s.on("upgrade", onUpgrade);
      s.on("clientError", (_e, sock: Socket) => {
        if (!sock.writable) { sock.destroy(); return; }
        const body = errorBody({ code: "bad_json", message: "Request không hợp lệ" });
        try { sock.end(`HTTP/1.1 400 Bad Request\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`); sock.destroySoon(); } catch { sock.destroy(); }
      });
      server = s;
      return new Promise((resolve, reject) => {
        const onErr = (e: Error): void => { server = undefined; hub = undefined; reject(new Error((e as NodeJS.ErrnoException).code === "EADDRINUSE" ? "Cổng đang bị chương trình khác dùng" : "Không mở được cổng")); };
        s.once("error", onErr);
        s.listen({ host: LA_HOST, port: deps.port, exclusive: true }, () => {
          s.off("error", onErr);
          s.on("error", () => log("lỗi máy chủ"));
          const addr = s.address();
          boundPort = typeof addr === "object" && addr ? addr.port : undefined;
          const h = hub;
          deps.service.setSink({
            action: (pid, aid, act, at) => h?.sendAction(pid, aid, act, at) ?? false,
            kick: (pid, why) => h?.kick(pid, why),
          });
          resolve({ port: boundPort as number });
        });
      });
    },
    async close() {
      const s = server;
      if (!s) return;
      server = undefined;
      deps.service.setSink(undefined);
      hub?.closeAll();
      hub = undefined;
      boundPort = undefined;
      await new Promise<void>((resolve) => {
        s.close(() => resolve());
        try { s.closeAllConnections(); } catch { /* bản Node cũ */ }
        for (const sock of sockets) sock.destroy();
      });
    },
    port: () => boundPort,
    listening: () => server !== undefined && boundPort !== undefined,
    connectionCount: () => sockets.size,
    wsCount: () => hub?.size() ?? 0,
  };
}

/** Danh sách id connector hợp lệ (để module/feature kiểm). */
export const isConnectorId = (s: string): s is LaConnectorId => (LA_CONNECTOR_IDS as readonly string[]).includes(s);
