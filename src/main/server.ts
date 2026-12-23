import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { timingSafeEqual } from "node:crypto";
import type { HookEnvelope } from "../adapters/hooks";
import { ENV_TOKEN_HEADER, type RemoteEnv } from "../core/agent-types";
import { redactHookIdentity } from "../core/hook-redact";
import { ipInCidr, isLoopbackAddr, isPrivateAddr, normalizeRemoteAddress } from "../core/remote-env";

export interface ServerHandlers {
  /** `remote`: môi trường từ xa đã được xác thực (token riêng). Vắng = sự kiện cục bộ (token chính). Nhãn LUÔN lấy từ `remote.label`, không từ phong bì. */
  onEvent(env: HookEnvelope, remote?: RemoteEnv): void;
  onPermission(env: HookEnvelope, res: import("node:http").ServerResponse, remote?: RemoteEnv): void;
  /** Không bao giờ được gọi cho môi trường từ xa (số liệu hạn mức của máy khác không được trộn vào máy này). */
  onStatus(payload: Record<string, unknown>): void;
}

export interface ServerOptions {
  /** Kích thước body tối đa (byte). */
  maxBody?: number;
  /** Số yêu cầu đã xác thực tối đa trong một cửa sổ (chống vòng lặp hook / tiến trình cục bộ spam). Chỉ tính yêu cầu bằng token chính. */
  rateMax?: number;
  rateWindowMs?: number;
  /** Số yêu cầu quyền được treo cùng lúc (mỗi cái giữ một kết nối tới 10 phút). */
  maxPending?: number;
  /** Thời gian tối đa để nhận xong request (không tính lúc chờ trả lời quyền). */
  requestTimeoutMs?: number;
  /** Kiểm token riêng của môi trường từ xa. Vắng => mọi yêu cầu mang header env-token bị 401. Phải KHÔNG ném lỗi (ném lỗi = 401). */
  verifyEnv?: (envId: string, token: string) => RemoteEnv | null;
  /** Hạn mức RIÊNG cho mỗi môi trường trong một cửa sổ: một môi trường spam không làm hết quota của môi trường khác hay của máy chủ cục bộ. */
  rateMaxPerEnv?: number;
  /** Hạn mức theo IP nguồn cho kết nối ngoài loopback. */
  rateMaxPerIp?: number;
  /** Số yêu cầu quyền treo tối đa của MỘT môi trường (phần còn lại của maxPending dành cho nơi khác). */
  maxPendingPerEnv?: number;
  /** Số lần xác thực hỏng tối đa của một IP ngoài loopback trong cửa sổ, quá thì 429 (chống dò token). */
  authFailMax?: number;
  /** Trần số kết nối đồng thời (mặc định 512). */
  maxConnections?: number;
}

type Limits = Required<Omit<ServerOptions, "verifyEnv">>;
const DEFAULTS: Limits = {
  maxBody: 1_000_000, rateMax: 3000, rateWindowMs: 10_000, maxPending: 64, requestTimeoutMs: 30_000,
  rateMaxPerEnv: 1000, rateMaxPerIp: 1500, maxPendingPerEnv: 16, authFailMax: 20, maxConnections: 512,
};

export interface ServerStats { pending: number; pendingByEnv: Record<string, number> }
const STATS = new WeakMap<Server, () => ServerStats>();
/** Số liệu nội bộ để test/chẩn đoán: bộ đếm `pending` (không được rò sau khi kết nối đóng). */
export function serverStats(server: Server): ServerStats { return STATS.get(server)?.() ?? { pending: 0, pendingByEnv: {} }; }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const ENV_ID_HEADER = "x-agent-island-env-id";
const ENV_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** Nguồn kết nối ở listener từ xa: chỉ địa chỉ riêng (và, nếu có, thuộc mạng của giao diện đã chọn). */
export function sourceAllowed(addr: string | undefined, cidr?: string): boolean {
  const a = normalizeRemoteAddress(addr);
  if (!isPrivateAddr(a, { loopback: true })) return false;
  return !cidr || ipInCidr(a, cidr);
}

interface Bucket { start: number; count: number }
/** Đếm theo cửa sổ cố định; Map có trần để không phình vì IP lạ. */
function counter(windowMs: number, cap = 2048) {
  const m = new Map<string, Bucket>();
  return {
    hit(key: string, now: number): number {
      let b = m.get(key);
      if (!b || now - b.start >= windowMs) {
        if (!b && m.size >= cap) { for (const [k, v] of m) if (now - v.start >= windowMs) m.delete(k); if (m.size >= cap) m.delete(m.keys().next().value as string); }
        b = { start: now, count: 0 };
        m.set(key, b);
      }
      return ++b.count;
    },
    peek(key: string, now: number): number { const b = m.get(key); return b && now - b.start < windowMs ? b.count : 0; },
  };
}

interface CoreCfg {
  mode: "local" | "remote";
  /** Port thật (lấy lúc listen, hỗ trợ cổng 0 cho test). */
  port: () => number;
  /** Chỉ listener cục bộ có token chính. */
  mainToken?: Buffer;
  /** Host header hợp lệ cho yêu cầu dùng token chính / token môi trường. */
  hostsMain: (port: number) => string[];
  hostsEnv: (port: number) => string[];
  cidr?: string;
}

function build(cfg: CoreCfg, h: ServerHandlers, options: ServerOptions): Server {
  const o: Limits = { ...DEFAULTS, ...options };
  const verifyEnv = options.verifyEnv;
  let pending = 0;
  const pendingByEnv = new Map<string, number>();
  const localRate = counter(o.rateWindowMs, 1);
  const envRate = counter(o.rateWindowMs, 256);
  const ipRate = counter(o.rateWindowMs);
  const ipFail = counter(o.rateWindowMs);

  // Node chỉ kiểm hạn header/request mỗi `connectionsCheckingInterval` (mặc định 30 s): kết nối chậm (slowloris) sống thêm tới 30 s sau hạn. Siết lại.
  const server = createServer({ connectionsCheckingInterval: Math.max(200, Math.min(5000, Math.floor(o.requestTimeoutMs / 2))) }, (req, res) => {
    const fail = (code: number) => {
      if (res.headersSent) return;
      res.writeHead(code, { connection: "close" });
      res.end();
    };
    const port = cfg.port();
    const src = normalizeRemoteAddress(req.socket.remoteAddress);
    const loop = isLoopbackAddr(src);
    const nowMs = () => Date.now();
    const badAuth = () => { if (!loop) ipFail.hit(src, nowMs()); return fail(401); };

    // Chống trang web bất kỳ (CORS/DNS rebinding). `!== undefined`, không phải truthy: "Origin:" rỗng hay "Origin: null" (iframe sandbox, file://) cũng là trình duyệt.
    // Trình duyệt luôn gắn Sec-Fetch-* (hook thật là Node http, không bao giờ gắn): có là từ trang web/kết nối do trình duyệt khởi tạo.
    if (req.headers.origin !== undefined) return fail(403);
    if (req.headers["sec-fetch-site"] !== undefined || req.headers["sec-fetch-mode"] !== undefined || req.headers["sec-fetch-dest"] !== undefined) return fail(403);
    if (cfg.mode === "remote" && !sourceAllowed(src, cfg.cidr)) return fail(403);
    if (!loop && ipFail.peek(src, nowMs()) >= o.authFailMax) return fail(429);

    const host = (req.headers.host ?? "").toLowerCase();
    const envTokHeader = req.headers[ENV_TOKEN_HEADER];
    const wantsEnv = envTokHeader !== undefined;
    if (wantsEnv) {
      if (!cfg.hostsEnv(port).includes(host)) return fail(403);
    } else {
      if (!cfg.hostsMain(port).includes(host)) return fail(403);
    }

    // ---- xác thực
    let remote: RemoteEnv | undefined;
    let deferredEnvToken: string | undefined; // header có token nhưng envId chỉ có trong phong bì: kiểm sau khi đọc body
    if (wantsEnv) {
      const tok = typeof envTokHeader === "string" ? envTokHeader : "";
      const idH = req.headers[ENV_ID_HEADER];
      if (typeof idH === "string") {
        if (!ENV_ID_RE.test(idH) || !tok) return badAuth();
        remote = safeVerify(verifyEnv, idH, tok) ?? undefined;
        if (!remote) return badAuth();
      } else if (tok && tok.length <= 512) deferredEnvToken = tok;
      else return badAuth();
    } else {
      // Listener từ xa KHÔNG bao giờ nhận token chính của máy.
      const mt = cfg.mainToken;
      const got = Buffer.from(String(req.headers["x-agent-island-token"] ?? ""));
      if (!mt || mt.length === 0 || got.length !== mt.length || !timingSafeEqual(got, mt)) return badAuth();
    }

    if (req.method !== "POST" || (req.url !== "/event" && req.url !== "/permission" && req.url !== "/status")) return fail(404);
    // Số liệu hạn mức (/status) của máy khác không được trộn vào máy này.
    if ((remote || deferredEnvToken) && req.url === "/status") return fail(404);

    const now = nowMs();
    if (!loop && ipRate.hit(src, now) > o.rateMaxPerIp) return fail(429);
    if (remote) { if (envRate.hit(remote.id, now) > o.rateMaxPerEnv) return fail(429); }
    else if (!deferredEnvToken && localRate.hit("local", now) > o.rateMax) return fail(429);

    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > o.maxBody) return fail(413);
    if (req.url === "/permission" && pending >= o.maxPending) return fail(503);
    if (req.url === "/permission" && remote && (pendingByEnv.get(remote.id) ?? 0) >= o.maxPendingPerEnv) return fail(503);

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
        sanitizeEnvelope(v);
        if (isObj(v.payload)) redactHookIdentity(v.payload); // che bí mật trong cwd/transcript_path/agent_id trước khi vào trạng thái/nhật ký/chẩn đoán
      } catch {
        return fail(400);
      }
      if (deferredEnvToken) {
        const id = typeof env.envId === "string" ? env.envId : "";
        if (!ENV_ID_RE.test(id)) return badAuth();
        remote = safeVerify(verifyEnv, id, deferredEnvToken) ?? undefined;
        if (!remote) return badAuth();
        if (envRate.hit(remote.id, nowMs()) > o.rateMaxPerEnv) return fail(429);
        if (req.url === "/permission" && (pendingByEnv.get(remote.id) ?? 0) >= o.maxPendingPerEnv) return fail(503);
      }
      // Nhãn/định danh không bao giờ tin phong bì: phong bì cục bộ không được mang envId; phong bì từ xa bị ghi đè bằng id đã xác thực.
      if (remote) env.envId = remote.id; else delete env.envId;
      const authed = remote;
      try {
        if (req.url === "/permission") {
          // Client đã bỏ đi trước khi ta xử lý: 'close' sẽ không phát nữa, đừng đếm/giữ một yêu cầu không ai nghe.
          if (res.destroyed || res.socket?.destroyed) return;
          if (pending >= o.maxPending) return fail(503);
          pending++;
          if (authed) pendingByEnv.set(authed.id, (pendingByEnv.get(authed.id) ?? 0) + 1);
          res.once("close", () => {
            pending--;
            if (authed) { const n = (pendingByEnv.get(authed.id) ?? 1) - 1; if (n <= 0) pendingByEnv.delete(authed.id); else pendingByEnv.set(authed.id, n); }
          });
          return h.onPermission(env, res, authed);
        }
        if (req.url === "/status") { h.onStatus((env.payload ?? {}) as Record<string, unknown>); res.writeHead(200); return void res.end("{}"); }
        h.onEvent(env, authed);
        res.writeHead(200);
        res.end("{}");
      } catch {
        fail(500);
      }
    });
  });
  server.maxConnections = o.maxConnections; // trần số kết nối cùng lúc: kết nối thừa bị đóng ngay (hook rơi về spool/terminal)
  server.requestTimeout = o.requestTimeoutMs;
  server.headersTimeout = Math.min(10_000, o.requestTimeoutMs);
  STATS.set(server, () => ({ pending, pendingByEnv: Object.fromEntries(pendingByEnv) }));
  return server;
}

/**
 * Chỉ nhận kết quả đúng hợp đồng: object thuần (không phải Promise/mảng/giá trị nguyên thủy), có `id` hợp lệ KHỚP với id đã khai và `label` là chuỗi.
 * Bất kỳ thứ gì khác (kể cả `true`, Promise của verify bất đồng bộ) là KHÔNG xác thực: trước đây mọi giá trị truthy đều được coi là đã xác thực.
 */
function safeVerify(fn: ServerOptions["verifyEnv"], id: string, token: string): RemoteEnv | null {
  if (!fn) return null;
  try {
    const r: unknown = fn(id, token);
    if (!isObj(r) || typeof (r as { then?: unknown }).then === "function") return null;
    if (typeof r.id !== "string" || r.id !== id || !ENV_ID_RE.test(r.id) || typeof r.label !== "string") return null;
    return r as unknown as RemoteEnv;
  } catch { return null; }
}

/**
 * Trường phụ của phong bì do hook tự khai (có thể sai kiểu): bỏ trường sai kiểu thay vì để adapter ném lỗi và làm MẤT sự kiện hợp lệ
 * (ví dụ `env.entrypoint` là số làm `detectSource` ném TypeError → sự kiện bị bỏ lặng lẽ). Không từ chối yêu cầu: `payload` mới là thứ bắt buộc.
 */
function sanitizeEnvelope(e: Record<string, unknown>): void {
  const num = (v: unknown): boolean => typeof v === "number" && Number.isFinite(v);
  for (const k of ["ts", "claudePid", "ppid"]) if (e[k] !== undefined && !num(e[k])) delete e[k];
  const host = e.env;
  if (host === undefined) return;
  if (!isObj(host)) { delete e.env; return; }
  for (const k of ["entrypoint", "termProgram"]) if (host[k] !== undefined && typeof host[k] !== "string") delete host[k];
  for (const k of ["wtSession", "vscode", "attended"]) if (host[k] !== undefined && typeof host[k] !== "boolean") delete host[k];
}

function listen(server: Server, port: number, host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => { server.off("error", reject); server.on("error", () => { /* lỗi nhận một kết nối (hết socket): cổng vẫn nghe, đừng thành lỗi chưa bắt */ }); resolve(server); });
  });
}

/**
 * Server cục bộ: chỉ 127.0.0.1, bắt buộc token (so sánh hằng-thời-gian), từ chối Origin/Host lạ, giới hạn body + tốc độ.
 * Ngoài token chính còn nhận token RIÊNG của môi trường từ xa (header `x-agent-island-env-token` + id môi trường) qua `options.verifyEnv`
 * — dùng cho `ssh -R`, WSL mirrored (127.0.0.1 dùng chung) và container (host.docker.internal).
 */
export function startServer(port: number, token: string, h: ServerHandlers, options: ServerOptions = {}): Promise<Server> {
  const cfg: CoreCfg = {
    mode: "local",
    port: () => (server.address() as AddressInfo | null)?.port ?? port,
    mainToken: Buffer.from(token),
    hostsMain: (p) => [`127.0.0.1:${p}`, `localhost:${p}`],
    // host.docker.internal chỉ chấp nhận khi có token môi trường (Origin vẫn bị chặn nên trình duyệt không dùng được).
    hostsEnv: (p) => [`127.0.0.1:${p}`, `localhost:${p}`, `host.docker.internal:${p}`],
  };
  const server = build(cfg, h, options);
  return listen(server, port, "127.0.0.1"); // không bao giờ 0.0.0.0
}

export interface RemoteServerOptions extends ServerOptions {
  /** Địa chỉ IPv4 RIÊNG đã chọn (vEthernet của WSL/Hyper-V/Docker). Không bao giờ 0.0.0.0/công cộng: ném lỗi. */
  host: string;
  port: number;
  verifyEnv: (envId: string, token: string) => RemoteEnv | null;
  /** Mạng của giao diện đã chọn ("172.29.240.0/20"): nguồn ngoài mạng này bị từ chối. */
  cidr?: string;
}

/**
 * Listener THỨ HAI cho chế độ WSL NAT: bind ĐÚNG địa chỉ riêng đã chọn, CHỈ nhận token môi trường (token chính của máy vô hiệu ở đây),
 * từ chối nguồn không thuộc dải riêng/mạng đã chọn, kiểm lại Origin và Host (phải đúng `host:port`). Chỉ gọi khi người dùng bật remote.
 */
export function startRemoteServer(opts: RemoteServerOptions, h: ServerHandlers): Promise<Server> {
  if (!isPrivateAddr(opts.host, { loopback: true })) return Promise.reject(new RangeError("remote: chỉ bind địa chỉ IPv4 riêng (không 0.0.0.0, không công cộng)"));
  if (!Number.isInteger(opts.port) || opts.port < 0 || opts.port > 65535) return Promise.reject(new RangeError("remote: cổng không hợp lệ"));
  const { host, port, cidr, ...rest } = opts;
  const cfg: CoreCfg = {
    mode: "remote",
    port: () => (server.address() as AddressInfo | null)?.port ?? port,
    hostsMain: (p) => [`${host}:${p}`], // token chính không hợp lệ ở đây: sẽ bị 401
    hostsEnv: (p) => [`${host}:${p}`],
    cidr,
  };
  const server = build(cfg, h, rest);
  return listen(server, port, host);
}

