/**
 * Bộ điều phối tài khoản lịch (Google, Microsoft Graph, CalDAV). ELECTRON-FREE: HTTP, kho khóa, mở trình duyệt,
 * đồng hồ, ngẫu nhiên, log đều được tiêm. Không bao giờ log nội dung sự kiện, nhãn tài khoản hay token (chỉ mã lỗi).
 *
 * - connect: OAuth PKCE loopback (Google/Microsoft) hoặc mật khẩu ứng dụng (CalDAV). Từ chối trước khi mở trình duyệt nếu
 *   kho khóa không dùng được hoặc chưa có client ID của người dùng.
 * - syncAccount: một lần đồng bộ tại một thời điểm cho mỗi tài khoản; lưu cursor mỗi lịch; backoff mũ có jitter;
 *   revoked/auth → needs-auth (không thử lại tới khi kết nối lại); mất mạng → đọc cache mã hóa (offline-cache).
 * - Chỉ https tới host của nhà cung cấp (loopback http chỉ khi cờ test), từ chối chuyển hướng sang host lạ.
 */
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import type { CalItem } from "../../core/calendar-model";
import type { AccountStatus, CalendarAccountSummary, ProviderErrorCode, ProviderSyncResult, TaskItem } from "../../core/calendar-types";
import { readJsonSafe, writeJsonAtomic, type SafeFsOps } from "../safe-fs";
import { createSerialQueue } from "../secure/queue";
import { createAuthedFetch } from "./authed";
import { basicAuthSource, discoverCalDav, syncCalDavCalendar } from "./caldav";
import { completeGoogleTask, GOOGLE_ENV, GOOGLE_HOSTS, listGoogleCalendars, listGoogleTasks, syncGoogleCalendar, type GoogleEnv } from "./google";
import { completeGraphTask, fetchGraphProfile, GRAPH_ENV, GRAPH_HOSTS, listGraphCalendars, listGraphTasks, syncGraphCalendar, type GraphEnv } from "./graph";
import { createHostPolicy, createNodeHttp, DEFAULT_MAX_BYTES, DEFAULT_TIMEOUT_MS, withPolicy } from "./http";
import { authorize, createTokenManager, googleOAuth, microsoftOAuth, revokeToken, type OAuthClient, type OAuthConfig, type TokenManager } from "./oauth";
import { createTokenStore, TokenStoreError, type AccountProvider, type AccountRecord, type Secret, type StoredCalendar, type TokenStore } from "./tokens";
import { DAY_MS, isProviderError, ProviderError, type AuthedFetch, type CalendarInfo, type DeltaResult, type HttpClient, type SecretBox, type Sleep } from "./types";

export interface EngineEndpoints {
  googleAuthOrigin?: string;
  googleTokenOrigin?: string;
  google?: GoogleEnv;
  msOrigin?: string;
  graph?: GraphEnv;
}

export interface EngineDeps {
  dataDir: string;
  box: SecretBox;
  openExternal(url: string): void;
  now(): number;
  /** Client ID/secret DO NGƯỜI DÙNG cung cấp (settings M3). Không có mặc định đóng gói sẵn. */
  clients(): { googleClientId: string; googleClientSecret: string; msClientId: string };
  /** Máy khách HTTP tiêm vào (mặc định: node:https có chính sách host). Luôn được bọc chính sách host. */
  http?: HttpClient;
  sleep?: Sleep;
  /** Nguồn ngẫu nhiên [0,1) cho jitter. */
  random?: () => number;
  log?(m: string): void;
  endpoints?: EngineEndpoints;
  /** CHỈ cho test: cho phép http tới 127.0.0.1/localhost. */
  allowLoopbackForTests?: boolean;
  requestTimeoutMs?: number;
  maxResponseBytes?: number;
  authTimeoutMs?: number;
  /** Múi giờ dùng khi mở rộng sự kiện lặp của CalDAV (mặc định: múi giờ hệ thống). */
  localZone?: string;
  /** CHỈ cho test: tầng fs của tệp cache (chèn lỗi/mất điện). */
  fs?: SafeFsOps;
}

export interface ConnectOpts {
  /** "read" (mặc định) hoặc "write" (trả lời lời mời, đánh dấu xong việc). */
  scopes?: "read" | "write";
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Kết nối lại một tài khoản có sẵn (giữ id, danh sách lịch). */
  accountId?: string;
  caldav?: { server: string; username: string; password: string; label?: string };
}
export type ConnectResult = { ok: true; accountId: string } | { ok: false; error: ProviderErrorCode | "not-configured" | "encryption" | "bad-input" };

export interface SyncOutput {
  /** calendarId nội bộ → kết quả. `items` LUÔN là bản đã ghép đầy đủ và `full: true`: người tích hợp chỉ cần thay thế. */
  calendars: Record<string, ProviderSyncResult>;
  tasks: TaskItem[];
  summary: CalendarAccountSummary;
  /** Mã lỗi của lần đồng bộ này (nếu có); dữ liệu trả về khi đó là cache. */
  error?: ProviderErrorCode;
}

export interface AccountEngine {
  /** Giải mã tài khoản + cache đã lưu vào bộ nhớ (safeStorage Async, một lần). Các hàm async tự chờ; `accounts()`/`tasks()` đồng bộ chỉ đầy đủ sau khi xong. */
  ready(): Promise<void>;
  /** Chờ mọi lần ghi (token + cache) đang xếp hàng; dùng khi thoát app để không mất token vừa làm mới. */
  flushed(): Promise<void>;
  connect(provider: AccountProvider, opts?: ConnectOpts): Promise<ConnectResult>;
  disconnect(accountId: string): Promise<boolean>;
  syncAccount(accountId: string, o?: { force?: boolean }): Promise<SyncOutput>;
  accounts(): CalendarAccountSummary[];
  toggleCalendar(accountId: string, calendarId: string, enabled: boolean): boolean;
  completeTask(accountId: string, taskId: string): Promise<boolean>;
  /** Việc của mọi tài khoản (từ cache). */
  tasks(): TaskItem[];
  /** Access token còn hạn của tài khoản đầu tiên có quyền Tasks/To Do (cho đồng bộ "Việc cần làm"); null nếu chưa đăng nhập. Không log. */
  taskToken(provider: "google" | "graph"): Promise<string | null>;
}

/** Chờ trước lần thử kế tiếp: 30 s × 2^(n−1), tối đa 1 giờ, "jitter đều" trong [base/2, base]. */
export function backoffMs(failures: number, rnd: number): number {
  const base = Math.min(3_600_000, 30_000 * 2 ** Math.min(20, Math.max(0, failures - 1)));
  return Math.round(base * (0.5 + 0.5 * rnd));
}

interface AccountCache {
  cursors: Record<string, string>;
  events: Record<string, Record<string, CalItem>>;
  tasks: TaskItem[];
  lastSyncAt?: number;
  /** calId → thời điểm lần đồng bộ TOÀN BỘ gần nhất (delta đóng băng cửa sổ nên phải lấy lại định kỳ). Thiếu = coi là cũ. */
  fullAt?: Record<string, number>;
}
interface Runtime {
  rec: AccountRecord;
  cache: AccountCache;
  status: AccountStatus;
  lastSyncAt?: number;
  failures: number;
  nextAt: number;
  listAt: number;
  flight?: Promise<SyncOutput>;
}

const LIST_TTL_MS = 6 * 3_600_000;
const KEEP_PAST_MS = DAY_MS;
/** Delta (syncToken/deltaLink) giữ nguyên cửa sổ −7/+14 ngày của lần đầu; lấy lại toàn bộ mỗi ≥ 24 giờ để cửa sổ trượt theo thời gian và bắt các thay đổi delta bỏ sót (E-C2). */
export const FULL_RESYNC_MS = DAY_MS;
const emptyCache = (): AccountCache => ({ cursors: {}, events: {}, tasks: [], fullAt: {} });
const hash12 = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);
const isLoopbackHost = (h: string) => h === "127.0.0.1" || h === "localhost" || h === "[::1]";

/** Scope đã được cấp (suy từ chuỗi scope máy chủ trả về): "read" luôn có; "write" khi có quyền ghi; "tasks" khi có Tasks/To Do. */
export function scopesOf(provider: AccountProvider, secret: Secret): CalendarAccountSummary["scopes"] {
  if (secret.kind !== "oauth") return ["read"];
  const s = secret.scope;
  const write = provider === "google" ? /calendar\.events|auth\/tasks(\s|$)/.test(s) : /ReadWrite/.test(s);
  const tasks = provider === "google" ? /auth\/tasks(\.readonly)?(\s|$)/.test(s) : /Tasks\./.test(s);
  return ["read", ...(write ? ["write" as const] : []), ...(tasks ? ["tasks" as const] : [])];
}

export function createAccountEngine(d: EngineDeps): AccountEngine {
  const now = d.now, rnd = d.random ?? Math.random;
  const sleep: Sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const log = (m: string) => { try { d.log?.(m); } catch { /* người nghe lỗi không ảnh hưởng */ } };
  const ep = d.endpoints ?? {};
  const genv = ep.google ?? GOOGLE_ENV, menv = ep.graph ?? GRAPH_ENV;
  const gcfg: OAuthConfig = googleOAuth({ authOrigin: ep.googleAuthOrigin, tokenOrigin: ep.googleTokenOrigin });
  const mcfg: OAuthConfig = microsoftOAuth({ origin: ep.msOrigin });

  // ---- HTTP có chính sách
  const policy = createHostPolicy({ hosts: [...GOOGLE_HOSTS, ...GRAPH_HOSTS], allowLoopbackHttp: d.allowLoopbackForTests });
  const timeoutMs = d.requestTimeoutMs ?? DEFAULT_TIMEOUT_MS, maxBytes = d.maxResponseBytes ?? DEFAULT_MAX_BYTES;
  const inner = d.http ?? createNodeHttp({ policy, timeoutMs, maxBytes });
  const guarded = withPolicy(inner, policy);
  const http: HttpClient = (req) => guarded({ ...req, timeoutMs: req.timeoutMs ?? timeoutMs, maxBytes: req.maxBytes ?? maxBytes });

  // ---- Lưu trữ
  const store: TokenStore = createTokenStore({ file: join(d.dataDir, "calendar-accounts.json"), box: d.box });
  const cacheFile = join(d.dataDir, "calendar-accounts-cache.json");
  const cacheEnc: Record<string, string> = {};
  // Cache dựng lại được từ máy chủ lịch → ghi nguyên tử (tmp → fsync → rename) nhưng KHÔNG `.bak`/`.corrupt`: gỡ tài khoản rồi thì không để bản cũ nằm lại.
  {
    const r = readJsonSafe<{ accounts?: Record<string, unknown> }>(cacheFile, { label: "calendar-cache", quarantine: false, ...(d.fs ? { fs: d.fs } : {}), shape: (v) => (v && typeof v === "object" && !Array.isArray(v) ? (v as { accounts?: Record<string, unknown> }) : undefined) });
    for (const [k, v] of Object.entries(r.value?.accounts ?? {})) if (typeof v === "string") cacheEnc[k] = v;
  }
  const writeCacheFile = () => {
    try { writeJsonAtomic(cacheFile, { v: 1, accounts: cacheEnc }, { mode: 0o600, backup: false, ...(d.fs ? { fs: d.fs } : {}) }); } catch { log("cache-write-failed"); }
  };
  const loadCache = async (id: string): Promise<AccountCache> => {
    const e = cacheEnc[id];
    if (!e || !d.box.available()) return emptyCache();
    try {
      const c = JSON.parse(await d.box.decrypt(e)) as AccountCache;
      return { cursors: c.cursors ?? {}, events: c.events ?? {}, tasks: Array.isArray(c.tasks) ? c.tasks : [], lastSyncAt: c.lastSyncAt, fullAt: c.fullAt && typeof c.fullAt === "object" ? c.fullAt : {} };
    } catch { return emptyCache(); }
  };
  const saveCache = (rt: Runtime) => {
    if (!d.box.available()) return;
    const cut = now() - KEEP_PAST_MS;
    for (const m of Object.values(rt.cache.events)) for (const [k, it] of Object.entries(m)) if (it.end < cut) delete m[k];
    // Chụp ngay nội dung (rt.cache còn đổi tiếp), mã hóa Async + ghi nối đuôi hàng đợi: thứ tự ghi giữ đúng thứ tự gọi.
    const id = rt.rec.id, json = JSON.stringify(rt.cache);
    void cacheQueue.run(async () => {
      try {
        const enc = await d.box.encrypt(json);
        if (!runtimes.has(id)) return; // tài khoản đã gỡ trong lúc chờ: không ghi lại cache của nó
        cacheEnc[id] = enc;
        writeCacheFile();
      } catch { log("cache-write-failed"); }
    });
  };
  const cacheQueue = createSerialQueue();
  const persistRec = (rt: Runtime): boolean => {
    try { store.put(rt.rec); return true; } catch (e) { log(e instanceof TokenStoreError ? `store:${e.code}` : "store:error"); return false; }
  };

  const runtimes = new Map<string, Runtime>();
  const mkRuntime = (rec: AccountRecord, cache = emptyCache()): Runtime => ({
    rec, cache, status: rec.needsAuth ? "needs-auth" : "ok", lastSyncAt: cache.lastSyncAt, failures: 0, nextAt: 0, listAt: 0,
  });
  const addCaldavHost = (server: string) => { try { policy.addHost(new URL(server).hostname, { site: true }); } catch { /* bỏ */ } };
  const ready: Promise<void> = (async () => {
    await store.ready();
    for (const id of store.ids()) {
      const rec = store.get(id);
      if (!rec) continue;
      if (rec.secret.kind === "basic") addCaldavHost(rec.secret.server);
      runtimes.set(id, mkRuntime(rec, await loadCache(id)));
    }
  })().catch(() => { log("ready-failed"); });

  // ---- Xác thực
  const clientFor = (p: AccountProvider): OAuthClient => {
    const c = d.clients();
    return p === "google" ? { clientId: c.googleClientId, clientSecret: c.googleClientSecret || undefined } : { clientId: c.msClientId };
  };
  const mkTm = (cfg: OAuthConfig, p: AccountProvider): TokenManager => createTokenManager({
    cfg, client: () => clientFor(p), http, now,
    load: (id) => { const s = runtimes.get(id)?.rec.secret; return s?.kind === "oauth" ? { accessToken: s.accessToken, refreshToken: s.refreshToken, expiresAt: s.expiresAt, scope: s.scope } : undefined; },
    save: (id, t) => { const rt = runtimes.get(id); if (!rt) return; rt.rec = { ...rt.rec, secret: { kind: "oauth", ...t } }; persistRec(rt); },
  });
  const tms: Record<"google" | "graph", TokenManager> = { google: mkTm(gcfg, "google"), graph: mkTm(mcfg, "graph") };

  const makeApi = (rt: Runtime): AuthedFetch => {
    const s = rt.rec.secret, id = rt.rec.id;
    if (s.kind === "basic") return createAuthedFetch({ http, auth: basicAuthSource(s.username, s.password), sleep, now });
    const tm = tms[rt.rec.provider as "google" | "graph"];
    return createAuthedFetch({
      http, sleep, now,
      auth: { header: async () => `Bearer ${await tm.access(id)}`, refresh: async (stale) => `Bearer ${await tm.refresh(id, stale.replace(/^Bearer /, ""))}` },
    });
  };

  // ---- Lịch và đồng bộ
  const listRemote = async (rt: Runtime, api: AuthedFetch): Promise<CalendarInfo[]> => {
    const p = rt.rec.provider;
    if (p === "google") return listGoogleCalendars(api, genv);
    if (p === "graph") return listGraphCalendars(api, menv);
    const s = rt.rec.secret;
    if (s.kind !== "basic") throw new ProviderError("auth", "no-secret");
    return (await discoverCalDav(api, s.server)).calendars;
  };
  const mergeCalendars = (rt: Runtime, infos: CalendarInfo[]) => {
    const old = new Map(rt.rec.calendars.map((c) => [c.remoteId, c]));
    const next: StoredCalendar[] = infos.map((i) => {
      const prev = old.get(i.id);
      const c: StoredCalendar = { id: prev?.id ?? `${rt.rec.id}:${hash12(i.id)}`, remoteId: i.id, name: i.name, color: i.color, enabled: prev ? prev.enabled : i.selected };
      if (i.defaultAlarms) c.defaultAlarms = i.defaultAlarms;
      if (i.canWrite !== undefined) c.canWrite = i.canWrite;
      return c;
    });
    const keep = new Set(next.map((c) => c.id));
    for (const k of Object.keys(rt.cache.events)) if (!keep.has(k)) { delete rt.cache.events[k]; delete rt.cache.cursors[k]; delete rt.cache.fullAt?.[k]; }
    rt.rec = { ...rt.rec, calendars: next };
    rt.listAt = now();
    persistRec(rt);
  };

  const syncOne = (rt: Runtime, api: AuthedFetch, c: StoredCalendar): Promise<DeltaResult> => {
    const p = rt.rec.provider, t = now();
    const fullAt = rt.cache.fullAt?.[c.id];
    const cursor = fullAt !== undefined && t - fullAt < FULL_RESYNC_MS && t >= fullAt ? rt.cache.cursors[c.id] : undefined; // quá hạn → bỏ cursor = đồng bộ toàn bộ
    if (p === "google") return syncGoogleCalendar(api, { calendarId: c.remoteId, calId: c.id, color: c.color, cursor, now: t, defaultAlarms: c.defaultAlarms }, genv);
    if (p === "graph") return syncGraphCalendar(api, { calendarId: c.remoteId, calId: c.id, color: c.color, cursor, now: t, selfAddress: rt.rec.label }, menv);
    return syncCalDavCalendar(api, { href: c.remoteId, calId: c.id, color: c.color, now: t, localZone: d.localZone });
  };
  const applyDelta = (rt: Runtime, calId: string, r: DeltaResult) => {
    const cur = r.full ? {} : { ...(rt.cache.events[calId] ?? {}) };
    for (const id of r.removed) delete cur[id];
    for (const u of r.upserts) cur[u.id] = u.item;
    rt.cache.events[calId] = cur;
    if (r.cursor) rt.cache.cursors[calId] = r.cursor; else delete rt.cache.cursors[calId];
    if (r.full) (rt.cache.fullAt ??= {})[calId] = now();
  };

  const summaryOf = (rt: Runtime): CalendarAccountSummary => {
    const s: CalendarAccountSummary = {
      id: rt.rec.id, provider: rt.rec.provider, label: rt.rec.label, status: rt.rec.needsAuth ? "needs-auth" : rt.status,
      scopes: scopesOf(rt.rec.provider, rt.rec.secret), calendars: rt.rec.calendars.map((c) => ({ id: c.id, name: c.name, color: c.color, enabled: c.enabled })),
    };
    if (rt.lastSyncAt !== undefined) s.lastSyncAt = rt.lastSyncAt;
    return s;
  };
  const outputOf = (rt: Runtime, error?: ProviderErrorCode): SyncOutput => {
    const calendars: Record<string, ProviderSyncResult> = {};
    for (const c of rt.rec.calendars) {
      if (!c.enabled) continue;
      const items = Object.values(rt.cache.events[c.id] ?? {}).sort((a, b) => a.start - b.start || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      const r: ProviderSyncResult = { items, full: true };
      const cur = rt.cache.cursors[c.id];
      if (cur) r.cursor = cur;
      calendars[c.id] = r;
    }
    const out: SyncOutput = { calendars, tasks: [...rt.cache.tasks], summary: summaryOf(rt) };
    if (error) out.error = error;
    return out;
  };

  const fail = (rt: Runtime, e: unknown): ProviderErrorCode => {
    const pe = isProviderError(e) ? e : new ProviderError("invalid-response", "internal");
    log(`error ${rt.rec.provider} ${pe.code}${pe.detail ? ":" + pe.detail : ""}`);
    if (pe.code === "auth" || pe.code === "revoked") {
      rt.rec = { ...rt.rec, needsAuth: true };
      rt.status = "needs-auth";
      persistRec(rt);
      return pe.code;
    }
    rt.failures++;
    const wait = backoffMs(rt.failures, rnd());
    rt.nextAt = now() + (pe.code === "rate-limit" ? Math.max(pe.retryAfterMs ?? 0, wait) : wait);
    rt.status = pe.code === "network" && rt.lastSyncAt !== undefined ? "offline-cache" : "error";
    return pe.code;
  };

  const doSync = async (rt: Runtime, force: boolean): Promise<SyncOutput> => {
    if (rt.rec.needsAuth) return outputOf(rt, "auth");
    if (!force && now() < rt.nextAt) return outputOf(rt);
    rt.status = "syncing";
    try {
      const api = makeApi(rt);
      if (!rt.rec.calendars.length || now() - rt.listAt > LIST_TTL_MS) mergeCalendars(rt, await listRemote(rt, api));
      let firstError: unknown, ok = 0, tried = 0;
      for (const c of rt.rec.calendars.filter((x) => x.enabled)) {
        tried++;
        try { applyDelta(rt, c.id, await syncOne(rt, api, c)); ok++; }
        catch (e) {
          const code = isProviderError(e) ? e.code : "invalid-response";
          // 403 của MỘT lịch (lịch chung không đủ quyền) không phải lỗi của token: giữ cache lịch đó, đi tiếp.
          // Nếu mọi lịch đều lỗi thì ném lỗi đầu tiên ở dưới (thiếu scope → needs-auth).
          const tokenLevel = code === "revoked" || (code === "auth" && (e as ProviderError).status !== 403);
          if (tokenLevel || code === "rate-limit" || code === "network") throw e;
          firstError ??= e;
        }
      }
      if (tried > 0 && ok === 0 && firstError) throw firstError;
      if (rt.rec.provider !== "caldav" && scopesOf(rt.rec.provider, rt.rec.secret).includes("tasks")) {
        try { rt.cache.tasks = rt.rec.provider === "google" ? await listGoogleTasks(api, { accountId: rt.rec.id }, genv) : await listGraphTasks(api, { accountId: rt.rec.id }, menv); }
        catch (e) { log(`tasks-error ${isProviderError(e) ? e.code : "internal"}`); }
      }
      rt.failures = 0; rt.nextAt = 0; rt.status = "ok";
      rt.lastSyncAt = now(); rt.cache.lastSyncAt = rt.lastSyncAt;
      saveCache(rt);
      log(`sync ${rt.rec.provider} ok`);
      return outputOf(rt);
    } catch (e) {
      const code = fail(rt, e);
      return outputOf(rt, code);
    }
  };

  // ---- Giao diện công khai
  const newId = () => randomBytes(8).toString("hex");

  async function connect(provider: AccountProvider, opts: ConnectOpts = {}): Promise<ConnectResult> {
    if (!d.box.available()) return { ok: false, error: "encryption" };
    await ready;
    const t0 = now();
    let secret: Secret;
    let label = "";
    if (provider === "caldav") {
      const c = opts.caldav;
      if (!c || !c.username || !c.password || !c.server) return { ok: false, error: "bad-input" };
      let u: URL;
      try { u = new URL(c.server); } catch { return { ok: false, error: "bad-input" }; }
      const okScheme = u.protocol === "https:" || (!!d.allowLoopbackForTests && u.protocol === "http:" && isLoopbackHost(u.hostname));
      if (!okScheme || u.username || u.password) return { ok: false, error: "bad-input" };
      addCaldavHost(c.server);
      secret = { kind: "basic", server: u.href, username: c.username.slice(0, 200), password: c.password.slice(0, 500) };
      label = (c.label ?? `${c.username}@${u.hostname}`).slice(0, 120);
    } else {
      const cfg = provider === "google" ? gcfg : mcfg;
      const client = clientFor(provider);
      if (!client.clientId) return { ok: false, error: "not-configured" };
      try {
        const tok = await authorize({ cfg, client, scopes: opts.scopes ?? "read", http, openExternal: d.openExternal, now, timeoutMs: opts.timeoutMs ?? d.authTimeoutMs, signal: opts.signal });
        secret = { kind: "oauth", ...tok };
      } catch (e) {
        const code = isProviderError(e) ? e.code : "invalid-response";
        log(`connect-failed ${provider} ${code}`);
        return { ok: false, error: code };
      }
    }

    const existing = opts.accountId ? runtimes.get(opts.accountId) : undefined;
    const tmpId = existing ? existing.rec.id : newId();
    const rt: Runtime = existing ?? mkRuntime({ id: tmpId, provider, label, secret, calendars: [], createdAt: t0 });
    if (existing) { rt.rec = { ...rt.rec, secret }; delete rt.rec.needsAuth; } else runtimes.set(tmpId, rt);
    const rollback = async () => {
      if (!existing) runtimes.delete(tmpId);
      if (provider === "google" && secret.kind === "oauth") await revokeToken({ cfg: gcfg, token: secret.refreshToken ?? secret.accessToken, http });
    };
    try {
      const api = makeApi(rt);
      const infos = await listRemote(rt, api);
      if (provider === "google") label = infos.find((i) => i.primary)?.id ?? infos[0]?.id ?? "google";
      else if (provider === "graph") label = (await fetchGraphProfile(api, menv)) || "microsoft";
      const dup = [...runtimes.values()].find((x) => x !== rt && x.rec.provider === provider && x.rec.label === label);
      let target = rt;
      if (dup) { dup.rec = { ...dup.rec, secret }; delete dup.rec.needsAuth; if (!existing) runtimes.delete(tmpId); target = dup; }
      else target.rec = { ...target.rec, label };
      mergeCalendars(target, infos);
      target.status = "ok"; target.failures = 0; target.nextAt = 0;
      if (!persistRec(target) || !(await store.flushed())) { await rollback(); return { ok: false, error: "encryption" }; }
      log(`connect ${provider} ok`);
      return { ok: true, accountId: target.rec.id };
    } catch (e) {
      await rollback();
      const code = isProviderError(e) ? e.code : "invalid-response";
      log(`connect-failed ${provider} ${code}`);
      return { ok: false, error: code };
    }
  }

  async function disconnect(id: string): Promise<boolean> {
    await ready;
    const rt = runtimes.get(id);
    if (!rt) return false;
    const s = rt.rec.secret;
    if (rt.rec.provider === "google" && s.kind === "oauth") await revokeToken({ cfg: gcfg, token: s.refreshToken ?? s.accessToken, http });
    runtimes.delete(id);
    try { store.remove(id); } catch { log("store:remove-failed"); }
    delete cacheEnc[id];
    writeCacheFile();
    log(`disconnect ${rt.rec.provider}`);
    return true;
  }

  async function syncAccount(id: string, o: { force?: boolean } = {}): Promise<SyncOutput> {
    await ready;
    const rt = runtimes.get(id);
    if (!rt) throw new ProviderError("auth", "unknown-account");
    if (!rt.flight) rt.flight = doSync(rt, !!o.force).finally(() => { rt.flight = undefined; });
    return rt.flight;
  }

  return {
    ready: () => ready, flushed: async () => { await store.flushed(); await cacheQueue.idle(); }, connect, disconnect, syncAccount,
    accounts: () => [...runtimes.values()].map(summaryOf),
    toggleCalendar(id, calId, enabled) {
      const rt = runtimes.get(id);
      const c = rt?.rec.calendars.find((x) => x.id === calId);
      if (!rt || !c) return false;
      rt.rec = { ...rt.rec, calendars: rt.rec.calendars.map((x) => (x.id === calId ? { ...x, enabled } : x)) };
      persistRec(rt);
      return true;
    },
    async completeTask(id, taskId) {
      await ready;
      const rt = runtimes.get(id);
      if (!rt || rt.rec.provider === "caldav") return false;
      const sc = scopesOf(rt.rec.provider, rt.rec.secret);
      if (!sc.includes("write") || !sc.includes("tasks")) return false;
      try {
        const api = makeApi(rt);
        if (rt.rec.provider === "google") await completeGoogleTask(api, taskId, genv); else await completeGraphTask(api, taskId, menv);
      } catch (e) { log(`complete-task-failed ${isProviderError(e) ? e.code : "internal"}`); return false; }
      rt.cache.tasks = rt.cache.tasks.map((t) => (t.id === taskId ? { ...t, done: true } : t));
      saveCache(rt);
      return true;
    },
    tasks: () => [...runtimes.values()].flatMap((rt) => rt.cache.tasks),
    async taskToken(provider) {
      await ready;
      for (const [id, rt] of runtimes) {
        if (rt.rec.provider !== provider || !scopesOf(provider, rt.rec.secret).includes("tasks")) continue;
        try { return await tms[provider].access(id); } catch (e) { log(`task-token ${isProviderError(e) ? e.code : "internal"}`); }
      }
      return null;
    },
  };
}
