/**
 * Máy chủ HTTPS cho duyệt quyền từ điện thoại (Prompt 14.3). Thay `PhoneLink` HTTP trần cũ (đã xóa ở Gói H).
 *
 * Mô hình: chỉ nghe MỘT địa chỉ (giao diện người dùng chọn), TLS tự ký, mỗi yêu cầu (trừ trang và /pair) xác thực bằng
 * deviceId + secret qua `core.authenticate`; mọi quyết định cần nonce một lần (`core.issueNonce`/`consumeNonce`).
 *
 * Xác nhận lần hai cho lệnh nguy hiểm: GIỮ NÚT ≥ 1,5 s (không phải nhập số). Lý do: kiểu "nhập 2 chữ số cuối của mã trên island" cần
 * island hiện một mã riêng cho từng yêu cầu (UI + IPC mới, ngoài hợp đồng PairingCoreApi); giữ nút làm được hoàn toàn ở tầng truyền tải
 * và ép bằng đồng hồ máy chủ: /nonce → nonce 1 → /hold (đốt nonce 1, cấp nonce 2, ghi mốc) → /decide chỉ nhận nonce 2 khi đã qua ≥ HOLD_MS.
 * Nó chặn chạm nhầm/bấm theo phản xạ; nó KHÔNG chặn điện thoại đã bị chiếm (ngoài mô hình đe dọa, xem NOTES/pairing-net.md).
 */
import { createServer as createHttpsServer, type Server } from "node:https";
import type { IncomingMessage, ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import type { AddressInfo, Socket } from "node:net";
import type { NetIface, PairingCoreApi, PairingLogEntry, PairingSettings } from "../../core/m7-types";
import { assertListenable, listInterfaces, normalizeAddress, sourceAllowed } from "./net";
import { HOLD_MS, pageCsp, pickLang, renderPage } from "./page";
import { phoneItems, phoneMode, liveOnly, type Listed } from "./view";

export { HOLD_MS };

export interface PhonePerms {
  list(): Listed[];
  /** `opts.by = "phone"` để nhật ký quyền ghi đúng nguồn. */
  decide(id: number, decision: "allow" | "deny", opts?: { by: "phone" }): boolean;
}

export interface TlsCredentials { key: string; cert: string; fingerprint: string }

export interface ServerLimits {
  maxBodyBytes: number;
  /** Thời gian tối đa để nhận xong HEADER (chống slowloris). */
  headersTimeoutMs: number;
  /** Thời gian tối đa để nhận xong CẢ yêu cầu. */
  requestTimeoutMs: number;
  /** Thời gian tối đa để nhận xong BODY sau khi có header. */
  bodyTimeoutMs: number;
  handshakeTimeoutMs: number;
  idleSocketMs: number;
  /** Chu kỳ Node kiểm tra các hạn trên. */
  checkIntervalMs: number;
  maxConnections: number;
  maxConnPerRemote: number;
  /** Số yêu cầu tối đa mỗi phút theo nguồn. */
  ratePerMinute: number;
  /** Số yêu cầu "xấu" (sai host, 404, 401, 400…) tối đa mỗi phút theo nguồn trước khi bị 429. */
  badPerMinute: number;
  /** Giữ nút tối thiểu/tối đa giữa /hold và /decide. */
  holdMinMs: number;
  holdMaxMs: number;
  /** Chu kỳ quét thiết bị đã bị thu hồi để đóng socket. */
  sweepMs: number;
}
export const DEFAULT_LIMITS: ServerLimits = {
  maxBodyBytes: 2048, headersTimeoutMs: 5000, requestTimeoutMs: 15_000, bodyTimeoutMs: 5000, handshakeTimeoutMs: 5000, idleSocketMs: 30_000, checkIntervalMs: 1000,
  maxConnections: 32, maxConnPerRemote: 8, ratePerMinute: 120, badPerMinute: 20, holdMinMs: HOLD_MS, holdMaxMs: 30_000, sweepMs: 3000,
};

export interface PhoneServerOptions {
  core: PairingCoreApi;
  perms: PhonePerms;
  settings: PairingSettings | (() => PairingSettings);
  /** null = không dựng được TLS: `start()` từ chối (không bao giờ mở HTTP trần). */
  tls: TlsCredentials | null;
  /** Địa chỉ IP của giao diện đã chọn (KHÔNG phải 0.0.0.0/::). */
  address: string;
  /** 0 = cổng ngẫu nhiên. */
  port?: number;
  now?: () => number;
  /** Danh sách giao diện hiện có để kiểm tra trước khi nghe (tiêm để test). */
  interfaces?: () => NetIface[];
  limits?: Partial<ServerLimits>;
  /** Gọi sau khi một thiết bị ghép xong (để controller cập nhật trạng thái). */
  onPaired?: (deviceId: string) => void;
}

export type ServerFailCode = "no-tls" | "listen-failed" | "wrong-address";
export class PhoneServerError extends Error {
  constructor(readonly code: ServerFailCode, detail?: string) { super(detail ? `${code}:${detail}` : code); this.name = "PhoneServerError"; }
}

export interface PhoneServer {
  start(): Promise<{ address: string; port: number; url: string }>;
  stop(): Promise<void>;
  /** Đóng NGAY mọi kết nối/phiên của các thiết bị này; trả số socket đã đóng. */
  closeDevices(ids: string[]): number;
  readonly listening: boolean;
  readonly port: number;
  readonly url: string | undefined;
  connectionCount(): number;
}

type Json = Record<string, unknown>;

/** Cửa sổ trượt theo khóa. */
class Rate {
  private hits = new Map<string, number[]>();
  constructor(private windowMs = 60_000) {}
  /** Ghi nhận một lượt; true nếu CÒN trong hạn mức `limit`. */
  hit(key: string, now: number, limit: number): boolean {
    const arr = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    arr.push(now);
    this.hits.set(key, arr);
    if (this.hits.size > 2000) for (const [k, v] of this.hits) if (!v.length || now - v[v.length - 1]! >= this.windowMs) this.hits.delete(k);
    return arr.length <= limit;
  }
  /** Đã quá hạn mức chưa (không ghi nhận thêm). */
  over(key: string, now: number, limit: number): boolean {
    return (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs).length >= limit;
  }
}

const MAX_HOLDS = 100;

export function createPhoneServer(opts: PhoneServerOptions): PhoneServer {
  const { core, perms } = opts;
  const clock = opts.now ?? Date.now;
  const limits: ServerLimits = { ...DEFAULT_LIMITS, ...opts.limits };
  const getSettings = (): PairingSettings => (typeof opts.settings === "function" ? opts.settings() : opts.settings);
  const ifaces = opts.interfaces ?? (() => listInterfaces());
  const address = normalizeAddress(opts.address);

  let server: Server | null = null;
  let boundPort = 0;
  let sweeper: NodeJS.Timeout | undefined;
  const general = new Rate();
  const bad = new Rate();
  const sockets = new Set<Socket>();
  const perRemote = new Map<string, number>();
  const devSockets = new Map<string, Set<Socket>>();
  /** (deviceId|permId) → mốc cấp nonce 2 của luồng giữ nút. */
  const holds = new Map<string, number>();
  const logAt = new Map<string, number>();

  /** Danh sách giao diện (nhớ vài giây: gọi mỗi kết nối mới, không để kẻ quét làm tốn CPU). */
  let ifaceCache: { at: number; list: NetIface[] } | null = null;
  const sourceOk = (remote: string): boolean => {
    const t = clock();
    if (!ifaceCache || t - ifaceCache.at > 3000 || t < ifaceCache.at) {
      let list: NetIface[] = [];
      try { list = ifaces(); } catch { /* không đọc được: giữ luật "mạng riêng" */ }
      ifaceCache = { at: t, list };
    }
    return sourceAllowed(remote, address, ifaceCache.list);
  };

  const hostHeader = () => (address.includes(":") ? `[${address}]` : address) + `:${boundPort}`;

  function log(e: Omit<PairingLogEntry, "at">, throttleKey?: string, everyMs = 0) {
    const t = clock();
    if (throttleKey) {
      const last = logAt.get(throttleKey);
      if (last !== undefined && t - last < everyMs) return;
      logAt.set(throttleKey, t);
      if (logAt.size > 500) for (const [k, v] of logAt) if (t - v > 600_000) logAt.delete(k);
    }
    try { core.log({ at: t, ...e }); } catch { /* nhật ký hỏng không được làm sập kênh duyệt */ }
  }

  const baseHeaders = (extra: Record<string, string> = {}): Record<string, string> => ({
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "cross-origin-resource-policy": "same-origin",
    "cross-origin-opener-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
    ...extra,
  });

  function send(res: ServerResponse, code: number, body: string, type: string, extra: Record<string, string> = {}, close = false) {
    if (res.headersSent) return;
    res.writeHead(code, baseHeaders({ "content-type": type, ...(close ? { connection: "close" } : {}), ...extra }));
    res.end(body);
    if (close) res.once("finish", () => { const s = res.socket; if (s) { s.destroySoon(); setTimeout(() => s.destroy(), 1000).unref(); } });
  }
  const json = (res: ServerResponse, code: number, obj: Json, close = false) => send(res, code, JSON.stringify(obj), "application/json; charset=utf-8", {}, close);
  const fail = (res: ServerResponse, code: number, error: string, extra: Json = {}, close = false) => json(res, code, { error, ...extra }, close);

  // ---------------------------------------------------------------- đọc body có giới hạn

  function readBody(req: IncomingMessage, res: ServerResponse): Promise<Json | null> {
    return new Promise((resolve) => {
      const ct = String(req.headers["content-type"] ?? "").toLowerCase();
      if (!ct.startsWith("application/json")) { fail(res, 415, "content-type"); return resolve(null); }
      const declared = Number(req.headers["content-length"]);
      if (Number.isFinite(declared) && declared > limits.maxBodyBytes) { fail(res, 413, "too-large", {}, true); return resolve(null); }
      const chunks: Buffer[] = [];
      let size = 0, settled = false;
      const end = (v: Json | null) => { if (settled) return; settled = true; clearTimeout(timer); resolve(v); };
      const timer = setTimeout(() => { fail(res, 408, "timeout", {}, true); end(null); }, limits.bodyTimeoutMs);
      timer.unref();
      req.on("data", (c: Buffer) => {
        if (settled) return;
        size += c.length;
        if (size > limits.maxBodyBytes) { req.pause(); fail(res, 413, "too-large", {}, true); return end(null); }
        chunks.push(c);
      });
      req.on("error", () => end(null));
      req.on("aborted", () => end(null));
      req.on("end", () => {
        if (settled) return;
        try {
          const j = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
          if (!j || typeof j !== "object" || Array.isArray(j)) throw new Error("not-object");
          end(j as Json);
        } catch { fail(res, 400, "bad-json"); end(null); }
      });
    });
  }

  // ---------------------------------------------------------------- xác thực

  function bindSocket(sock: Socket, id: string) {
    let set = devSockets.get(id);
    if (!set) devSockets.set(id, (set = new Set()));
    if (set.has(sock)) return;
    set.add(sock);
    sock.once("close", () => { set!.delete(sock); if (!set!.size) devSockets.delete(id); });
  }

  function closeDevices(ids: string[]): number {
    let n = 0;
    for (const id of ids) {
      for (const k of [...holds.keys()]) if (k.startsWith(`${id}|`)) holds.delete(k);
      const set = devSockets.get(id);
      if (!set) continue;
      for (const s of [...set]) { s.destroy(); n++; }
      devSockets.delete(id);
    }
    return n;
  }

  function authenticate(req: IncomingMessage, res: ServerResponse, remote: string, now: number) {
    const id = String(req.headers["x-device-id"] ?? "");
    const m = /^Bearer (\S+)$/.exec(String(req.headers.authorization ?? ""));
    if (!id || id.length > 64 || !m || m[1]!.length > 256) { bad.hit(remote, now, limits.badPerMinute); log({ kind: "reject", remote, detail: "thiếu thông tin xác thực" }, `noauth|${remote}`, 30_000); fail(res, 401, "auth", {}, true); return null; }
    const lock = core.isLocked(remote, now);
    if (lock.locked) { log({ kind: "lockout", remote }, `lock|${remote}`, 60_000); fail(res, 429, "locked", { lockedUntil: lock.until }); return null; }
    const dev = core.authenticate(id, m[1]!, remote, now);
    if (!dev) {
      bad.hit(remote, now, limits.badPerMinute);
      fail(res, 401, "auth", {}, true);
      return null;
    }
    bindSocket(req.socket, dev.id);
    return dev;
  }

  const livePerms = () => liveOnly(perms.list(), clock());
  const permIdOf = (b: Json): number | null => (typeof b.permId === "number" && Number.isSafeInteger(b.permId) && b.permId >= 0 ? b.permId : null);

  // ---------------------------------------------------------------- tuyến

  async function route(req: IncomingMessage, res: ServerResponse, path: string, remote: string, now: number) {
    const method = req.method ?? "GET";

    if (path === "/" && method === "GET") {
      log({ kind: "connect", remote, detail: "tải trang ghép đôi" }, `page|${remote}`, 60_000);
      const nonce = randomBytes(16).toString("base64");
      const html = renderPage({ lang: pickLang(req.headers["accept-language"] as string | undefined), nonce, fingerprint: opts.tls?.fingerprint ?? "" });
      return send(res, 200, html, "text/html; charset=utf-8", { "content-security-policy": pageCsp(nonce) });
    }
    if (path === "/favicon.ico" && method === "GET") return send(res, 204, "", "image/x-icon");

    if (path === "/pair" && method === "POST") {
      if (core.isLocked(remote, now).locked) { log({ kind: "lockout", remote }, `lock|${remote}`, 60_000); return fail(res, 429, "locked", { lockedUntil: core.isLocked(remote, now).until }); }
      const b = await readBody(req, res);
      if (!b) return;
      const code = typeof b.code === "string" ? b.code.replace(/\s+/g, "") : "";
      const name = typeof b.name === "string" ? b.name.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40) : undefined;
      if (!/^\d{6}$/.test(code)) { bad.hit(remote, now, limits.badPerMinute); return fail(res, 400, "bad-code"); }
      const r = core.redeem(code, remote, name || undefined, now);
      if (r.ok) {
        // pair-ok / pair-fail / connect / reject do lõi ghi (core.redeem/authenticate): server không ghi lại để khỏi trùng dòng.
        // Bí mật chỉ đi trong phản hồi NÀY, không bao giờ được ghi vào nhật ký.
        json(res, 200, { deviceId: r.device.id, secret: r.secret, name: r.device.name });
        try { opts.onPaired?.(r.device.id); } catch { /* không quan trọng */ }
        return;
      }
      bad.hit(remote, now, limits.badPerMinute);
      if (r.reason === "locked") log({ kind: "lockout", remote }, `lock|${remote}`, 60_000);
      const status = r.reason === "locked" ? 429 : r.reason === "expired" ? 410 : r.reason === "no-pairing" ? 409 : 403;
      return fail(res, status, r.reason, r.lockedUntil ? { lockedUntil: r.lockedUntil } : {});
    }

    if (path === "/perms" || path === "/nonce" || path === "/hold" || path === "/decide") {
      const want = path === "/perms" ? "GET" : "POST";
      if (method !== want) return fail(res, 405, "method", {}, false);
      const dev = authenticate(req, res, remote, now);
      if (!dev) return;
      const st = getSettings();

      if (path === "/perms") return json(res, 200, { items: phoneItems(perms.list(), now, st.allowDanger), now, allowDanger: st.allowDanger });

      const b = await readBody(req, res);
      if (!b) return;
      const permId = permIdOf(b);
      if (permId === null) return fail(res, 400, "bad-request");
      const perm = livePerms().find((p) => p.id === permId);
      if (!perm) return fail(res, 409, "gone");
      const mode = phoneMode(perm, st.allowDanger);

      if (path === "/nonce") {
        if (mode === "pc") return fail(res, 409, "pc");
        const g = core.issueNonce(dev.id, permId, now);
        return json(res, 200, { nonce: g.nonce, expiresAt: g.expiresAt });
      }

      if (path === "/hold") {
        if (mode !== "hold") return fail(res, mode === "pc" ? 409 : 403, mode === "pc" ? "pc" : "danger-disabled");
        if (typeof b.nonce !== "string" || !core.consumeNonce(dev.id, permId, b.nonce, now)) return fail(res, 403, "nonce");
        const g = core.issueNonce(dev.id, permId, now);
        if (holds.size >= MAX_HOLDS) holds.delete(holds.keys().next().value as string);
        holds.set(`${dev.id}|${permId}`, now);
        return json(res, 200, { nonce: g.nonce, expiresAt: g.expiresAt, holdMs: limits.holdMinMs });
      }

      // /decide
      const decision = b.decision;
      if (decision !== "allow" && decision !== "deny") return fail(res, 400, "bad-request");
      if (mode === "pc") return fail(res, 409, "pc");
      if (decision === "allow" && perm.danger && mode !== "hold") return fail(res, 403, "danger-disabled");
      if (typeof b.nonce !== "string" || !core.consumeNonce(dev.id, permId, b.nonce, now)) return fail(res, 403, "nonce");
      if (decision === "allow" && perm.danger) {
        const key = `${dev.id}|${permId}`;
        const at = holds.get(key);
        holds.delete(key);
        if (b.hold !== true || at === undefined) return fail(res, 403, "hold-required");
        const held = now - at;
        if (held < limits.holdMinMs || held > limits.holdMaxMs) return fail(res, 403, "hold-short");
      }
      const ok = perms.decide(permId, decision, { by: "phone" });
      // Nhật ký chỉ ghi siêu dữ liệu (không ghi lệnh).
      log({ kind: "decide", remote, deviceId: dev.id, deviceName: dev.name, detail: `${decision} #${permId} ${perm.tool}${perm.danger ? " (nguy hiểm)" : ""}${ok ? "" : " (không còn)"}` });
      return ok ? json(res, 200, { ok: true }) : fail(res, 409, "gone");
    }

    bad.hit(remote, now, limits.badPerMinute);
    fail(res, path === "/" || path === "/pair" ? 405 : 404, "not-found");
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const now = clock();
    const remote = normalizeAddress(req.socket.remoteAddress ?? "");
    try {
      if (!sourceOk(remote)) { log({ kind: "reject", remote, detail: "nguồn ngoài mạng của giao diện đã chọn" }, `ext|${remote}`, 30_000); return fail(res, 403, "forbidden", {}, true); }
      if (!getSettings().enabled) return fail(res, 403, "disabled", {}, true);
      if (bad.over(remote, now, limits.badPerMinute)) { log({ kind: "lockout", remote, detail: "quá nhiều yêu cầu lỗi" }, `badlock|${remote}`, 60_000); return fail(res, 429, "rate", {}, true); }
      if (!general.hit(remote, now, limits.ratePerMinute)) return fail(res, 429, "rate", {}, true);
      // Host phải đúng IP:cổng đã chọn: chặn DNS rebinding và truy cập qua tên/địa chỉ khác.
      if (String(req.headers.host ?? "").toLowerCase() !== hostHeader().toLowerCase()) {
        bad.hit(remote, now, limits.badPerMinute);
        log({ kind: "reject", remote, detail: "Host header sai" }, `host|${remote}`, 30_000);
        return fail(res, 421, "host", {}, true);
      }
      // Không CORS: yêu cầu có Origin thì phải là CHÍNH trang này; OPTIONS (preflight) không được hỗ trợ.
      const origin = req.headers.origin;
      if (origin !== undefined && origin !== `https://${hostHeader()}`) {
        bad.hit(remote, now, limits.badPerMinute);
        log({ kind: "reject", remote, detail: "Origin lạ" }, `origin|${remote}`, 30_000);
        return fail(res, 403, "origin", {}, true);
      }
      if (req.headers["sec-fetch-site"] === "cross-site") return fail(res, 403, "origin", {}, true);
      if (req.method === "OPTIONS") return fail(res, 405, "method");
      let path = (req.url ?? "").split("?")[0]!;
      if (path.length > 64) path = "/\u0000";
      await route(req, res, path, remote, now);
    } catch {
      fail(res, 500, "internal", {}, true);
    }
  }

  // ---------------------------------------------------------------- vòng đời

  async function stop(): Promise<void> {
    clearInterval(sweeper);
    sweeper = undefined;
    const s = server;
    server = null;
    holds.clear();
    devSockets.clear();
    if (!s) return;
    s.closeAllConnections();
    for (const sock of [...sockets]) sock.destroy();
    await new Promise<void>((r) => s.close(() => r()));
  }

  return {
    get listening() { return !!server?.listening; },
    get port() { return boundPort; },
    get url() { return server?.listening ? `https://${hostHeader()}/` : undefined; },
    connectionCount: () => sockets.size,
    closeDevices,

    async start() {
      if (server) throw new PhoneServerError("listen-failed", "đã chạy");
      if (!opts.tls) throw new PhoneServerError("no-tls");
      try { assertListenable(address, ifaces()); } catch (e) { throw new PhoneServerError("wrong-address", e instanceof Error ? e.message : String(e)); }
      const srv = createHttpsServer({
        key: opts.tls.key, cert: opts.tls.cert, minVersion: "TLSv1.2", handshakeTimeout: limits.handshakeTimeoutMs,
        maxHeaderSize: 8192, connectionsCheckingInterval: limits.checkIntervalMs, keepAliveTimeout: 5000,
      }, (req, res) => { void handle(req, res); });
      srv.headersTimeout = limits.headersTimeoutMs;
      srv.requestTimeout = limits.requestTimeoutMs;
      srv.timeout = limits.idleSocketMs;
      srv.maxConnections = limits.maxConnections;
      srv.maxRequestsPerSocket = 100;
      srv.on("connection", (sock: Socket) => {
        const r = normalizeAddress(sock.remoteAddress ?? "");
        // Chặn TRƯỚC bắt tay TLS: máy ngoài mạng con của giao diện đã chọn không lấy được cả chứng chỉ.
        if (!sourceOk(r)) { log({ kind: "reject", remote: r, detail: "nguồn ngoài mạng của giao diện đã chọn (chặn trước bắt tay TLS)" }, `ext|${r}`, 30_000); sock.destroy(); return; }
        const n = (perRemote.get(r) ?? 0) + 1;
        if (n > limits.maxConnPerRemote) { log({ kind: "reject", remote: r, detail: "quá nhiều kết nối đồng thời từ một nguồn" }, `conn|${r}`, 30_000); sock.destroy(); return; }
        perRemote.set(r, n);
        sockets.add(sock);
        sock.once("close", () => {
          sockets.delete(sock);
          const left = (perRemote.get(r) ?? 1) - 1;
          if (left <= 0) perRemote.delete(r); else perRemote.set(r, left);
        });
      });
      srv.on("tlsClientError", (e, sock) => {
        // Bắt tay TLS hỏng: máy khách không dùng TLS (gửi HTTP trần), TLS quá cũ, hoặc bỏ giữa chừng vì không tin chứng chỉ.
        const code = String((e as NodeJS.ErrnoException)?.code ?? "").replace(/[^A-Z0-9_]/gi, "").slice(0, 40);
        const r = normalizeAddress(sock.remoteAddress ?? "");
        log({ kind: "reject", remote: r, detail: `bắt tay TLS thất bại${code ? ` (${code})` : ""}` }, `tls|${r}`, 30_000);
        sock.destroy();
      });
      srv.on("clientError", (_e, sock) => { sock.destroy(); });
      await new Promise<void>((resolve, reject) => {
        srv.once("error", reject);
        srv.listen({ port: opts.port ?? 0, host: address }, () => { srv.off("error", reject); resolve(); });
      }).catch((e: unknown) => { throw new PhoneServerError("listen-failed", e instanceof Error ? e.message : String(e)); });
      const a = srv.address() as AddressInfo;
      // Chốt chặn cuối: nếu hệ điều hành gắn vào địa chỉ khác (ví dụ đại diện), đóng ngay.
      if (normalizeAddress(a.address) !== address) { srv.close(); srv.closeAllConnections(); throw new PhoneServerError("wrong-address", a.address); }
      server = srv;
      boundPort = a.port;
      // Lỗi sau khi đã mở (hết socket, card mạng bị rút): không có người nghe thì thành lỗi chưa bắt. Đóng cổng, bộ điều khiển mở lại ở nhịp kế.
      srv.on("error", () => { if (server === srv) void stop(); });
      sweeper = setInterval(() => {
        const alive = new Set(core.listDevices().filter((d) => !d.revoked).map((d) => d.id));
        const dead = [...devSockets.keys()].filter((id) => !alive.has(id));
        if (dead.length) closeDevices(dead);
      }, limits.sweepMs);
      sweeper.unref();
      return { address, port: boundPort, url: `https://${hostHeader()}/` };
    },

    stop,
  };
}
