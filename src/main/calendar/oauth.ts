/**
 * OAuth 2.0 cho ứng dụng máy tính: Authorization Code + PKCE (S256), vòng lặp loopback 127.0.0.1, làm mới token
 * (một request tại một thời điểm), thu hồi. ELECTRON-FREE: mở trình duyệt, HTTP, đồng hồ đều được tiêm.
 * Client ID/secret do NGƯỜI DÙNG cung cấp; không có mặc định đóng gói sẵn. Không log token.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { formBody, parseRetryAfter } from "./http";
import { isObj, ProviderError, type HttpClient } from "./types";

export const DEFAULT_AUTH_TIMEOUT_MS = 3 * 60_000;
const EXPIRY_SKEW_MS = 60_000;

export interface OAuthConfig {
  provider: "google" | "microsoft";
  authUrl: string;
  tokenUrl: string;
  /** Microsoft v2 không có endpoint thu hồi cho client công khai. */
  revokeUrl?: string;
  readScopes: string[];
  writeScopes: string[];
  extraAuthParams: Record<string, string>;
}
export interface OAuthClient { clientId: string; clientSecret?: string }
export interface TokenSet { accessToken: string; refreshToken?: string; expiresAt: number; scope: string }

const G = "https://www.googleapis.com/auth/";
export const GOOGLE_READ_SCOPES = [G + "calendar.readonly", G + "tasks.readonly"];
/** Ghi: chỉ sự kiện (trả lời lời mời) và Tasks; kèm quyền đọc lịch để liệt kê. */
export const GOOGLE_WRITE_SCOPES = [G + "calendar.readonly", G + "calendar.events", G + "tasks"];
export const MS_READ_SCOPES = ["Calendars.Read", "Tasks.Read", "offline_access", "User.Read"];
export const MS_WRITE_SCOPES = ["Calendars.ReadWrite", "Tasks.ReadWrite", "offline_access", "User.Read"];

export function googleOAuth(o: { authOrigin?: string; tokenOrigin?: string } = {}): OAuthConfig {
  const a = o.authOrigin ?? "https://accounts.google.com", t = o.tokenOrigin ?? "https://oauth2.googleapis.com";
  return {
    provider: "google", authUrl: `${a}/o/oauth2/v2/auth`, tokenUrl: `${t}/token`, revokeUrl: `${t}/revoke`,
    readScopes: GOOGLE_READ_SCOPES, writeScopes: GOOGLE_WRITE_SCOPES,
    extraAuthParams: { access_type: "offline", prompt: "consent" },
  };
}
export function microsoftOAuth(o: { origin?: string } = {}): OAuthConfig {
  const b = `${o.origin ?? "https://login.microsoftonline.com"}/common/oauth2/v2.0`;
  return {
    provider: "microsoft", authUrl: `${b}/authorize`, tokenUrl: `${b}/token`,
    readScopes: MS_READ_SCOPES, writeScopes: MS_WRITE_SCOPES, extraAuthParams: { prompt: "select_account" },
  };
}
export const scopesFor = (cfg: OAuthConfig, kind: "read" | "write"): string[] => [...(kind === "write" ? cfg.writeScopes : cfg.readScopes)];

// ---------------------------------------------------------------- PKCE

export const base64url = (b: Buffer): string => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const createVerifier = (random: (n: number) => Buffer = randomBytes): string => base64url(random(32));
export const challengeS256 = (verifier: string): string => base64url(createHash("sha256").update(verifier, "ascii").digest());

export function buildAuthUrl(cfg: OAuthConfig, p: { clientId: string; redirectUri: string; scopes: string[]; state: string; challenge: string; loginHint?: string }): string {
  const u = new URL(cfg.authUrl);
  const q = u.searchParams;
  q.set("response_type", "code");
  q.set("client_id", p.clientId);
  q.set("redirect_uri", p.redirectUri);
  q.set("scope", p.scopes.join(" "));
  q.set("state", p.state);
  q.set("code_challenge", p.challenge);
  q.set("code_challenge_method", "S256");
  for (const [k, v] of Object.entries(cfg.extraAuthParams)) q.set(k, v);
  if (p.loginHint) q.set("login_hint", p.loginHint);
  return u.href;
}

// ---------------------------------------------------------------- Loopback

const PAGE_OK = "<!doctype html><meta charset=utf-8><title>Agent Island</title><body style=\"font:16px system-ui;margin:3em\"><p>Đã xong. Bạn có thể đóng tab này và quay lại Agent Island.</p></body>";
const PAGE_ERR = "<!doctype html><meta charset=utf-8><title>Agent Island</title><body style=\"font:16px system-ui;margin:3em\"><p>Không thể hoàn tất đăng nhập. Hãy quay lại Agent Island và thử lại.</p></body>";
const SEC_HEADERS = {
  "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", Connection: "close", "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "Referrer-Policy": "no-referrer",
};

export interface LoopbackOpts { state: string; timeoutMs?: number; signal?: AbortSignal }
export interface Loopback { redirectUri: string; result: Promise<{ code: string }>; close(): void }

const safeEq = (a: string, b: string): boolean => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function startLoopback(o: LoopbackOpts): Promise<Loopback> {
  let settled = false;
  let resolveR!: (v: { code: string }) => void, rejectR!: (e: ProviderError) => void;
  const result = new Promise<{ code: string }>((res, rej) => { resolveR = res; rejectR = rej; });
  result.catch(() => { /* người gọi tự xử lý; tránh unhandledrejection */ });
  const sockets = new Set<Socket>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  let port = 0;

  const finish = (fn: () => void) => { if (!settled) { settled = true; fn(); } };
  const server: Server = createServer((req, res) => {
    const send = (status: number, page: string) => { res.writeHead(status, SEC_HEADERS); res.end(page); };
    if (req.headers.host !== `127.0.0.1:${port}`) return send(400, PAGE_ERR);
    if (req.method !== "GET") return send(405, PAGE_ERR);
    let u: URL;
    try { u = new URL(req.url ?? "/", "http://127.0.0.1"); } catch { return send(400, PAGE_ERR); }
    if (u.pathname !== "/callback") return send(404, PAGE_ERR);
    if (settled) return send(410, PAGE_ERR);
    const state = u.searchParams.get("state") ?? "";
    const code = u.searchParams.get("code") ?? "";
    const error = u.searchParams.get("error");
    if (!safeEq(state, o.state)) { send(400, PAGE_ERR); return finish(() => rejectR(new ProviderError("auth", "state-mismatch"))); }
    if (error) { send(400, PAGE_ERR); return finish(() => rejectR(new ProviderError("cancelled", error === "access_denied" ? "access_denied" : "denied"))); }
    if (!code || code.length > 4096) { send(400, PAGE_ERR); return finish(() => rejectR(new ProviderError("auth", "no-code"))); }
    send(200, PAGE_OK);
    finish(() => resolveR({ code }));
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  port = (server.address() as AddressInfo).port;

  const close = () => {
    finish(() => rejectR(new ProviderError("cancelled", "closed")));
    if (timer) clearTimeout(timer);
    if (onAbort) o.signal?.removeEventListener("abort", onAbort);
    server.close();
    for (const s of sockets) s.destroy();
  };
  timer = setTimeout(() => { finish(() => rejectR(new ProviderError("cancelled", "timeout"))); }, o.timeoutMs ?? DEFAULT_AUTH_TIMEOUT_MS);
  if (o.signal) {
    onAbort = () => finish(() => rejectR(new ProviderError("cancelled", "aborted")));
    if (o.signal.aborted) onAbort(); else o.signal.addEventListener("abort", onAbort, { once: true });
  }
  return { redirectUri: `http://127.0.0.1:${port}/callback`, result, close };
}

// ---------------------------------------------------------------- Token endpoint

type Mode = "exchange" | "refresh";

function parseTokenResponse(status: number, headers: Record<string, string>, body: string, now: number, mode: Mode, prev?: { refreshToken?: string; scope?: string }): TokenSet {
  if (status === 429) throw new ProviderError("rate-limit", "429", { status, retryAfterMs: parseRetryAfter(headers["retry-after"], now) ?? 60_000 });
  if (status >= 500) throw new ProviderError("http", String(status), { status });
  let j: unknown;
  try { j = JSON.parse(body); } catch { j = undefined; }
  if (status < 200 || status >= 300) {
    const err = isObj(j) && typeof j.error === "string" ? j.error : "";
    if (err === "invalid_grant") throw new ProviderError(mode === "refresh" ? "revoked" : "auth", "invalid_grant", { status });
    if (/^(invalid_client|unauthorized_client|invalid_request|interaction_required|consent_required|login_required|invalid_scope|access_denied)$/.test(err)) throw new ProviderError("auth", err, { status });
    throw new ProviderError("http", String(status), { status });
  }
  if (!isObj(j) || typeof j.access_token !== "string" || !j.access_token) throw new ProviderError("invalid-response", "no-access-token");
  const exp = typeof j.expires_in === "number" && j.expires_in > 0 ? j.expires_in : 3600;
  const t: TokenSet = { accessToken: j.access_token, expiresAt: now + exp * 1000, scope: typeof j.scope === "string" ? j.scope : (prev?.scope ?? "") };
  const rt = typeof j.refresh_token === "string" && j.refresh_token ? j.refresh_token : prev?.refreshToken;
  if (rt) t.refreshToken = rt;
  return t;
}

async function postForm(http: HttpClient, url: string, params: Record<string, string | undefined>) {
  return http({ url, method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: formBody(params) });
}

export async function exchangeCode(p: { cfg: OAuthConfig; client: OAuthClient; code: string; verifier: string; redirectUri: string; http: HttpClient; now: () => number; fallbackScope?: string }): Promise<TokenSet> {
  const r = await postForm(p.http, p.cfg.tokenUrl, {
    grant_type: "authorization_code", code: p.code, redirect_uri: p.redirectUri, client_id: p.client.clientId,
    code_verifier: p.verifier, client_secret: p.client.clientSecret || undefined,
  });
  return parseTokenResponse(r.status, r.headers, r.body, p.now(), "exchange", { scope: p.fallbackScope });
}

export async function refreshAccessToken(p: { cfg: OAuthConfig; client: OAuthClient; refreshToken: string; http: HttpClient; now: () => number; scope?: string }): Promise<TokenSet> {
  const r = await postForm(p.http, p.cfg.tokenUrl, {
    grant_type: "refresh_token", refresh_token: p.refreshToken, client_id: p.client.clientId, client_secret: p.client.clientSecret || undefined,
    scope: undefined,
  });
  return parseTokenResponse(r.status, r.headers, r.body, p.now(), "refresh", { refreshToken: p.refreshToken, scope: p.scope });
}

/** Thu hồi (cố gắng hết sức): true nếu máy chủ xác nhận; không bao giờ ném. */
export async function revokeToken(p: { cfg: OAuthConfig; token: string; http: HttpClient }): Promise<boolean> {
  if (!p.cfg.revokeUrl) return false;
  try {
    const r = await postForm(p.http, p.cfg.revokeUrl, { token: p.token });
    return r.status >= 200 && r.status < 300;
  } catch { return false; }
}

// ---------------------------------------------------------------- Toàn bộ luồng

export interface AuthorizeParams {
  cfg: OAuthConfig;
  client: OAuthClient;
  scopes: "read" | "write";
  http: HttpClient;
  openExternal(url: string): void;
  now: () => number;
  timeoutMs?: number;
  signal?: AbortSignal;
  loginHint?: string;
  random?: (n: number) => Buffer;
}

export async function authorize(p: AuthorizeParams): Promise<TokenSet> {
  if (!p.client.clientId) throw new ProviderError("auth", "no-client-id");
  const random = p.random ?? randomBytes;
  const verifier = createVerifier(random);
  const state = base64url(random(16));
  const scopes = scopesFor(p.cfg, p.scopes);
  const lb = await startLoopback({ state, timeoutMs: p.timeoutMs, signal: p.signal });
  try {
    const url = buildAuthUrl(p.cfg, { clientId: p.client.clientId, redirectUri: lb.redirectUri, scopes, state, challenge: challengeS256(verifier), loginHint: p.loginHint });
    try { p.openExternal(url); } catch { throw new ProviderError("cancelled", "open-failed"); }
    const { code } = await lb.result;
    return await exchangeCode({ cfg: p.cfg, client: p.client, code, verifier, redirectUri: lb.redirectUri, http: p.http, now: p.now, fallbackScope: scopes.join(" ") });
  } finally { lb.close(); }
}

// ---------------------------------------------------------------- Quản lý token (làm mới an toàn đồng thời)

export interface TokenManager {
  /** Access token còn hiệu lực (làm mới nếu sắp hết hạn). */
  access(id: string): Promise<string>;
  /** Làm mới sau 401. `stale` = access token vừa bị từ chối: nếu kho đã có token khác thì dùng luôn, không gửi thêm. */
  refresh(id: string, stale?: string): Promise<string>;
}

export function createTokenManager(d: {
  cfg: OAuthConfig;
  client(): OAuthClient;
  http: HttpClient;
  now: () => number;
  load(id: string): TokenSet | undefined;
  save(id: string, t: TokenSet): void;
}): TokenManager {
  const inflight = new Map<string, Promise<string>>();
  const doRefresh = async (id: string): Promise<string> => {
    const cur = d.load(id);
    if (!cur) throw new ProviderError("auth", "no-token");
    if (!cur.refreshToken) throw new ProviderError("auth", "no-refresh-token");
    const t = await refreshAccessToken({ cfg: d.cfg, client: d.client(), refreshToken: cur.refreshToken, http: d.http, now: d.now, scope: cur.scope });
    d.save(id, t);
    return t.accessToken;
  };
  const single = (id: string): Promise<string> => {
    let p = inflight.get(id);
    if (!p) { p = doRefresh(id).finally(() => { inflight.delete(id); }); inflight.set(id, p); }
    return p;
  };
  return {
    async access(id) {
      const cur = d.load(id);
      if (!cur) throw new ProviderError("auth", "no-token");
      if (cur.expiresAt - EXPIRY_SKEW_MS > d.now()) return cur.accessToken;
      return single(id);
    },
    async refresh(id, stale) {
      const pending = inflight.get(id);
      if (pending) return pending;
      const cur = d.load(id);
      if (stale && cur && cur.accessToken !== stale) return cur.accessToken;
      return single(id);
    },
  };
}
