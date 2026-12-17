import { describe, expect, it, vi } from "vitest";
import {
  authorize, buildAuthUrl, challengeS256, createTokenManager, createVerifier, exchangeCode, googleOAuth, microsoftOAuth, refreshAccessToken,
  revokeToken, scopesFor, startLoopback, type TokenSet,
} from "../../src/main/calendar/oauth";
import { ProviderError } from "../../src/main/calendar/types";
import { loopbackHttp, rawRequest, sendJson, startServer, T0 } from "./helpers";

const CLIENT = { clientId: "test-client-id.example", clientSecret: "test-client-secret" };

describe("PKCE (RFC 7636)", () => {
  it("vectơ mẫu của RFC 7636 phụ lục B", () => {
    expect(challengeS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });
  it("verifier 43 ký tự base64url, mỗi lần một khác", () => {
    const a = createVerifier(), b = createVerifier();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });
  it("verifier dùng nguồn ngẫu nhiên tiêm vào", () => {
    expect(createVerifier(() => Buffer.alloc(32, 1))).toBe(createVerifier(() => Buffer.alloc(32, 1)));
  });
});

describe("cấu hình và scope", () => {
  it("scope mặc định của Google chỉ đọc", () => {
    const s = scopesFor(googleOAuth(), "read");
    expect(s).toEqual(["https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/tasks.readonly"]);
  });
  it("scope mặc định của Microsoft chỉ đọc, có offline_access", () => {
    const s = scopesFor(microsoftOAuth(), "read");
    expect(s.sort()).toEqual(["Calendars.Read", "Tasks.Read", "User.Read", "offline_access"]);
    expect(s.join(" ")).not.toMatch(/ReadWrite/);
  });
  it("scope ghi là bộ riêng, chỉ khi yêu cầu", () => {
    expect(scopesFor(googleOAuth(), "write").join(" ")).toContain("calendar.events");
    expect(scopesFor(googleOAuth(), "write").join(" ")).toContain("auth/tasks");
    expect(scopesFor(googleOAuth(), "read").join(" ")).not.toContain("calendar.events");
    expect(scopesFor(microsoftOAuth(), "write")).toEqual(expect.arrayContaining(["Calendars.ReadWrite", "Tasks.ReadWrite", "offline_access"]));
  });
  it("URL mặc định đúng nhà cung cấp, ghi đè được cho test", () => {
    const g = googleOAuth();
    expect(g.authUrl).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(g.tokenUrl).toBe("https://oauth2.googleapis.com/token");
    expect(g.revokeUrl).toBe("https://oauth2.googleapis.com/revoke");
    const m = microsoftOAuth();
    expect(m.authUrl).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
    expect(m.tokenUrl).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/token");
    expect(googleOAuth({ authOrigin: "http://127.0.0.1:5", tokenOrigin: "http://127.0.0.1:6" }).tokenUrl).toBe("http://127.0.0.1:6/token");
  });
  it("URL xác thực có đủ tham số PKCE S256 và state", () => {
    const u = new URL(buildAuthUrl(googleOAuth(), { clientId: "cid", redirectUri: "http://127.0.0.1:1234/callback", scopes: ["a", "b"], state: "ST", challenge: "CH" }));
    const q = u.searchParams;
    expect(q.get("response_type")).toBe("code");
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toBe("CH");
    expect(q.get("state")).toBe("ST");
    expect(q.get("scope")).toBe("a b");
    expect(q.get("redirect_uri")).toBe("http://127.0.0.1:1234/callback");
    expect(q.get("access_type")).toBe("offline");
  });
  it("không có client ID mặc định: authorize từ chối khi thiếu", async () => {
    await expect(authorize({ cfg: googleOAuth(), client: { clientId: "" }, scopes: "read", http: loopbackHttp(), openExternal: () => {}, now: () => T0 }))
      .rejects.toMatchObject({ code: "auth", detail: "no-client-id" });
  });
});

describe("vòng lặp loopback", () => {
  const cb = (redirectUri: string, qs: string, headers?: Record<string, string>) => rawRequest(`${redirectUri}?${qs}`, { headers });

  it("cổng ngẫu nhiên trên 127.0.0.1, đường dẫn /callback", async () => {
    const a = await startLoopback({ state: "S" }), b = await startLoopback({ state: "S" });
    expect(a.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/);
    expect(a.redirectUri).not.toBe(b.redirectUri);
    a.close(); b.close();
    a.result.catch(() => {}); b.result.catch(() => {});
  });
  it("nhận code khi state đúng; trang phản hồi tĩnh, không phản chiếu tham số", async () => {
    const lb = await startLoopback({ state: "STATE123" });
    const r = await cb(lb.redirectUri, "code=CODE%3Cscript%3Ealert(1)%3C%2Fscript%3E&state=STATE123");
    await expect(lb.result).resolves.toEqual({ code: "CODE<script>alert(1)</script>" });
    expect(r.status).toBe(200);
    expect(r.body).not.toContain("CODE");
    expect(r.body).not.toContain("script>alert");
    expect(String(r.headers["content-security-policy"])).toContain("default-src 'none'");
    expect(String(r.headers["cache-control"])).toContain("no-store");
    lb.close();
  });
  it("state sai bị từ chối", async () => {
    const lb = await startLoopback({ state: "GOOD" });
    lb.result.catch(() => {});
    const r = await cb(lb.redirectUri, "code=X&state=EVIL");
    await expect(lb.result).rejects.toMatchObject({ code: "auth", detail: "state-mismatch" });
    expect(r.status).toBe(400);
    expect(r.body).not.toContain("EVIL");
    lb.close();
  });
  it("thiếu state cũng bị từ chối", async () => {
    const lb = await startLoopback({ state: "GOOD" });
    lb.result.catch(() => {});
    await cb(lb.redirectUri, "code=X");
    await expect(lb.result).rejects.toMatchObject({ detail: "state-mismatch" });
    lb.close();
  });
  it("chỉ nhận đúng một lần gọi lại: lần hai không đổi kết quả", async () => {
    const lb = await startLoopback({ state: "S" });
    const first = await cb(lb.redirectUri, "code=FIRST&state=S");
    const second = await cb(lb.redirectUri, "code=SECOND&state=S");
    expect(first.status).toBe(200);
    expect(second.status).toBe(410);
    await expect(lb.result).resolves.toEqual({ code: "FIRST" });
    lb.close();
  });
  it("hết giờ → cancelled/timeout", async () => {
    const lb = await startLoopback({ state: "S", timeoutMs: 60 });
    await expect(lb.result).rejects.toMatchObject({ code: "cancelled", detail: "timeout" });
    lb.close();
  });
  it("hủy bằng AbortSignal → cancelled", async () => {
    const ac = new AbortController();
    const lb = await startLoopback({ state: "S", signal: ac.signal });
    setTimeout(() => ac.abort(), 20);
    await expect(lb.result).rejects.toMatchObject({ code: "cancelled", detail: "aborted" });
    lb.close();
  });
  it("người dùng từ chối (error=access_denied) → cancelled", async () => {
    const lb = await startLoopback({ state: "S" });
    lb.result.catch(() => {});
    await cb(lb.redirectUri, "error=access_denied&state=S");
    await expect(lb.result).rejects.toMatchObject({ code: "cancelled", detail: "access_denied" });
    lb.close();
  });
  it("sai đường dẫn 404, sai phương thức 405, sai Host 400; không ảnh hưởng kết quả", async () => {
    const lb = await startLoopback({ state: "S" });
    const base = lb.redirectUri.replace("/callback", "");
    expect((await rawRequest(base + "/other?code=a&state=S")).status).toBe(404);
    expect((await rawRequest(lb.redirectUri + "?code=a&state=S", { method: "POST" })).status).toBe(405);
    expect((await rawRequest(lb.redirectUri + "?code=a&state=S", { headers: { Host: "evil.example" } })).status).toBe(400);
    await cb(lb.redirectUri, "code=REAL&state=S");
    await expect(lb.result).resolves.toEqual({ code: "REAL" });
    lb.close();
  });
  it("close() giải phóng cổng", async () => {
    const lb = await startLoopback({ state: "S" });
    lb.result.catch(() => {});
    lb.close();
    await expect(rawRequest(lb.redirectUri + "?code=a&state=S")).rejects.toThrow();
  });
});

describe("đổi code, làm mới, thu hồi", () => {
  it("authorize toàn bộ: verifier khớp challenge, secret gửi đi, token có hạn", async () => {
    let authUrl: URL | undefined;
    const s = await startServer((r, res) => sendJson(res, 200, { access_token: "AT1", refresh_token: "RT1", expires_in: 3600, scope: "s1 s2", token_type: "Bearer" }));
    const cfg = googleOAuth({ authOrigin: s.origin, tokenOrigin: s.origin });
    const tok = await authorize({
      cfg, client: CLIENT, scopes: "read", http: loopbackHttp(), now: () => T0,
      openExternal: (url) => { authUrl = new URL(url); const q = authUrl.searchParams; setTimeout(() => void rawRequest(`${q.get("redirect_uri")}?code=THE-CODE&state=${q.get("state")}`), 10); },
    });
    expect(tok).toEqual({ accessToken: "AT1", refreshToken: "RT1", expiresAt: T0 + 3600_000, scope: "s1 s2" });
    const form = new URLSearchParams(s.seen[0]!.body);
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("THE-CODE");
    expect(form.get("client_secret")).toBe("test-client-secret");
    expect(form.get("redirect_uri")).toBe(authUrl!.searchParams.get("redirect_uri"));
    expect(challengeS256(form.get("code_verifier")!)).toBe(authUrl!.searchParams.get("code_challenge"));
    expect(authUrl!.pathname).toBe("/o/oauth2/v2/auth");
    // cổng loopback đã đóng
    await expect(rawRequest(authUrl!.searchParams.get("redirect_uri")! + "?code=x&state=y")).rejects.toThrow();
  });
  it("authorize: state sai từ máy lạ → từ chối và KHÔNG gọi endpoint token", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, {}));
    const cfg = googleOAuth({ authOrigin: s.origin, tokenOrigin: s.origin });
    await expect(authorize({
      cfg, client: CLIENT, scopes: "read", http: loopbackHttp(), now: () => T0,
      openExternal: (url) => { const q = new URL(url).searchParams; setTimeout(() => void rawRequest(`${q.get("redirect_uri")}?code=C&state=WRONG`), 10); },
    })).rejects.toMatchObject({ detail: "state-mismatch" });
    expect(s.seen).toHaveLength(0);
  });
  it("authorize: hết giờ khi người dùng không làm gì", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, {}));
    await expect(authorize({ cfg: googleOAuth({ authOrigin: s.origin, tokenOrigin: s.origin }), client: CLIENT, scopes: "read", http: loopbackHttp(), now: () => T0, openExternal: () => {}, timeoutMs: 50 }))
      .rejects.toMatchObject({ code: "cancelled", detail: "timeout" });
  });
  it("Microsoft: client công khai không gửi client_secret khi không có", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { access_token: "A", refresh_token: "R", expires_in: 60, scope: "x" }));
    await exchangeCode({ cfg: microsoftOAuth({ origin: s.origin }), client: { clientId: "ms-id" }, code: "c", verifier: "v", redirectUri: "http://127.0.0.1:1/callback", http: loopbackHttp(), now: () => T0 });
    expect(new URLSearchParams(s.seen[0]!.body).has("client_secret")).toBe(false);
    expect(s.seen[0]!.path).toBe("/common/oauth2/v2.0/token");
  });
  it("exchange: lỗi invalid_grant → auth; thiếu access_token → invalid-response", async () => {
    let mode = 0;
    const s = await startServer((_r, res) => (mode++ === 0 ? sendJson(res, 400, { error: "invalid_grant", error_description: "SECRET-DETAIL" }) : sendJson(res, 200, { nope: 1 })));
    const p = { cfg: googleOAuth({ tokenOrigin: s.origin }), client: CLIENT, code: "c", verifier: "v", redirectUri: "x", http: loopbackHttp(), now: () => T0 };
    const e1 = await exchangeCode(p).catch((e) => e as ProviderError);
    expect(e1).toMatchObject({ code: "auth" });
    expect(String((e1 as Error).message)).not.toContain("SECRET-DETAIL");
    await expect(exchangeCode(p)).rejects.toMatchObject({ code: "invalid-response" });
  });
  it("refresh: giữ refresh token cũ nếu máy chủ không trả mới (Google)", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { access_token: "NEW", expires_in: 100, scope: "s" }));
    const t = await refreshAccessToken({ cfg: googleOAuth({ tokenOrigin: s.origin }), client: CLIENT, refreshToken: "OLD-RT", http: loopbackHttp(), now: () => T0 });
    expect(t).toMatchObject({ accessToken: "NEW", refreshToken: "OLD-RT", expiresAt: T0 + 100_000 });
    expect(new URLSearchParams(s.seen[0]!.body).get("grant_type")).toBe("refresh_token");
  });
  it("refresh: nhận refresh token xoay vòng (Microsoft)", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, { access_token: "NEW", refresh_token: "ROTATED", expires_in: 100 }));
    const t = await refreshAccessToken({ cfg: microsoftOAuth({ origin: s.origin }), client: { clientId: "i" }, refreshToken: "OLD", http: loopbackHttp(), now: () => T0 });
    expect(t.refreshToken).toBe("ROTATED");
  });
  it("refresh: invalid_grant → revoked; 429 → rate-limit; 500 → http", async () => {
    const codes = [[400, { error: "invalid_grant" }], [429, {}], [500, {}]] as const;
    let i = 0;
    const s = await startServer((_r, res) => { const [st, b] = codes[i++]!; sendJson(res, st, b, st === 429 ? { "Retry-After": "9" } : {}); });
    const p = { cfg: googleOAuth({ tokenOrigin: s.origin }), client: CLIENT, refreshToken: "R", http: loopbackHttp(), now: () => T0 };
    await expect(refreshAccessToken(p)).rejects.toMatchObject({ code: "revoked" });
    await expect(refreshAccessToken(p)).rejects.toMatchObject({ code: "rate-limit", retryAfterMs: 9000 });
    await expect(refreshAccessToken(p)).rejects.toMatchObject({ code: "http" });
  });
  it("thu hồi Google gửi token tới endpoint revoke; Microsoft không có endpoint", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, {}));
    const http = loopbackHttp();
    expect(await revokeToken({ cfg: googleOAuth({ tokenOrigin: s.origin }), token: "TOK", http })).toBe(true);
    expect(s.seen[0]!.path).toBe("/revoke");
    expect(new URLSearchParams(s.seen[0]!.body).get("token")).toBe("TOK");
    expect(await revokeToken({ cfg: microsoftOAuth({ origin: s.origin }), token: "TOK", http })).toBe(false);
    expect(s.seen).toHaveLength(1);
  });
  it("thu hồi lỗi mạng không ném (cố gắng hết sức)", async () => {
    const s = await startServer((_r, res) => sendJson(res, 200, {}));
    const cfg = googleOAuth({ tokenOrigin: s.origin });
    await s.close();
    expect(await revokeToken({ cfg, token: "T", http: loopbackHttp() })).toBe(false);
  });
});

describe("quản lý token (làm mới an toàn đồng thời)", () => {
  const mk = async (stored: TokenSet, tokenBody: unknown = { access_token: "FRESH", expires_in: 3600 }) => {
    let calls = 0;
    const s = await startServer(async (_r, res) => { calls++; await new Promise((r) => setTimeout(r, 40)); sendJson(res, 200, tokenBody); });
    let cur = stored;
    const saves: TokenSet[] = [];
    const tm = createTokenManager({
      cfg: googleOAuth({ tokenOrigin: s.origin }), client: () => CLIENT, http: loopbackHttp(), now: () => T0,
      load: () => cur, save: (_id, t) => { cur = t; saves.push(t); },
    });
    return { tm, s, saves, calls: () => calls, cur: () => cur };
  };
  it("5 lời gọi đồng thời khi token hết hạn chỉ gửi MỘT request làm mới", async () => {
    const m = await mk({ accessToken: "OLD", refreshToken: "RT", expiresAt: T0 - 1, scope: "s" });
    const r = await Promise.all([1, 2, 3, 4, 5].map(() => m.tm.access("a1")));
    expect(r).toEqual(Array(5).fill("FRESH"));
    expect(m.calls()).toBe(1);
    expect(m.saves).toHaveLength(1);
  });
  it("token còn hạn: không gọi mạng", async () => {
    const m = await mk({ accessToken: "OK", refreshToken: "RT", expiresAt: T0 + 3600_000, scope: "s" });
    expect(await m.tm.access("a1")).toBe("OK");
    expect(m.calls()).toBe(0);
  });
  it("refresh(stale) khi token đã được làm mới bởi bên khác: không gửi thêm", async () => {
    const m = await mk({ accessToken: "ALREADY-NEW", refreshToken: "RT", expiresAt: T0 + 3600_000, scope: "s" });
    expect(await m.tm.refresh("a1", "STALE")).toBe("ALREADY-NEW");
    expect(m.calls()).toBe(0);
  });
  it("không có refresh token → auth", async () => {
    const m = await mk({ accessToken: "OLD", expiresAt: T0 - 1, scope: "s" });
    await expect(m.tm.access("a1")).rejects.toMatchObject({ code: "auth", detail: "no-refresh-token" });
  });
  it("sau lỗi, lần làm mới sau không bị kẹt promise cũ", async () => {
    let n = 0;
    const s = await startServer((_r, res) => (n++ === 0 ? sendJson(res, 500, {}) : sendJson(res, 200, { access_token: "OKAY", expires_in: 60 })));
    const tm = createTokenManager({ cfg: googleOAuth({ tokenOrigin: s.origin }), client: () => CLIENT, http: loopbackHttp(), now: () => T0, load: () => ({ accessToken: "o", refreshToken: "r", expiresAt: 0, scope: "" }), save: vi.fn() });
    await expect(tm.access("a")).rejects.toMatchObject({ code: "http" });
    expect(await tm.access("a")).toBe("OKAY");
  });
});
