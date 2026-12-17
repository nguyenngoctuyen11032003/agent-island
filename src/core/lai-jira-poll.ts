/**
 * Lõi poll dùng chung cho connector Jira và Linear (13.4). Thuần: không import electron; `fetch`, đồng hồ, bí mật đến từ `LaConnectorDeps`.
 * Đảm bảo: MỘT timer (chuỗi setTimeout, không setInterval) và không bao giờ hai yêu cầu cùng lúc; poll đầu ngay khi start();
 * timeout yêu cầu 15 s (AbortController, có đua với tín hiệu hủy để fetch không nghe tín hiệu vẫn bị cắt); thân phản hồi ≤ 1 MB;
 * 401/403 → deps.fail + NGỪNG; 429 → theo Retry-After; 5xx/lỗi mạng/JSON hỏng → lùi dần. Log chỉ chứa câu cố định + mã HTTP:
 * không bao giờ có URL, header xác thực, nội dung phản hồi hay thông báo lỗi gốc.
 */
import { LA_LIMITS, LA_POLL_MAX, LA_POLL_MIN, type LaConnector, type LaConnectorDeps, type LaConnectorId, type LiveActivityInput } from "./m9-types";
import { clampExpires } from "./lai-jira-work";
import { localTzOffsetMin } from "./lai-jira-text";

export const POLL_TIMEOUT_MS = 15_000;
export const POLL_MAX_BYTES = 1_048_576;
export const POLL_BACKOFF_BASE_MS = 15_000;
export const POLL_BACKOFF_CAP_MS = 5 * 60_000;
export const POLL_RETRY_AFTER_MAX_MS = 60 * 60_000;
export const POLL_DEFAULT_MIN = 5;

export interface PollRequest { url: string; init?: RequestInit }
export type PollPrepare = { ok: true; request: PollRequest } | { ok: false; reason: string };
export type PollInspect = "ok" | "auth" | "ratelimit" | "fatal";

export interface PollSpec {
  id: LaConnectorId;
  /** Tên hiển thị trong thông báo lỗi: "Jira". */
  label: string;
  /** Mọi id activity connector này quản lý (để gỡ sạch). */
  ids: readonly string[];
  getPollMin(): number;
  /** Dựng yêu cầu từ cấu hình + bí mật. `ok:false` → deps.fail(reason) rồi ngừng. KHÔNG đưa bí mật vào `reason`. */
  prepare(deps: LaConnectorDeps): PollPrepare;
  /** JSON đã parse → activity theo id (null = gỡ). */
  map(json: unknown, now: number, tzOffsetMin: number, expiresInSec: number): Record<string, LiveActivityInput | null>;
  /** Kiểm lỗi nằm trong thân phản hồi (GraphQL). Mặc định: "ok". */
  inspect?(json: unknown): PollInspect;
  timeoutMs?: number;
  maxBytes?: number;
}

/** Chu kỳ poll (ms) từ cấu hình, kẹp LA_POLL_MIN..LA_POLL_MAX; giá trị rác → mặc định. */
export function pollPeriodMs(pollMin: unknown): number {
  const n = typeof pollMin === "number" && Number.isFinite(pollMin) ? Math.round(pollMin) : POLL_DEFAULT_MIN;
  return Math.max(LA_POLL_MIN, Math.min(LA_POLL_MAX, n)) * 60_000;
}

/** Lùi dần theo số lần thất bại liên tiếp (1 → 15 s, 2 → 30 s, …), trần = max(5 phút, chu kỳ poll). */
export function backoffMs(failures: number, periodMs: number): number {
  const n = Math.max(1, Math.floor(failures));
  return Math.min(POLL_BACKOFF_BASE_MS * 2 ** Math.min(n - 1, 16), Math.max(POLL_BACKOFF_CAP_MS, periodMs));
}

/** Retry-After: số giây hoặc ngày HTTP. Kẹp 1 s..1 giờ; không hiểu → undefined. */
export function parseRetryAfter(v: string | null | undefined, now: number): number | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s) return undefined;
  let ms: number;
  if (/^\d{1,9}$/.test(s)) ms = Number(s) * 1000;
  else { const t = Date.parse(s); if (!Number.isFinite(t)) return undefined; ms = t - now; }
  return Math.max(1000, Math.min(POLL_RETRY_AFTER_MAX_MS, ms));
}

/** Đọc thân tối đa `max` byte; vượt → hủy luồng và trả null. */
export async function readLimited(res: Response, max: number): Promise<string | null> {
  const cl = Number(res.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > max) { try { await res.body?.cancel(); } catch { /* bỏ qua */ } return null; }
  const body = res.body;
  if (!body || typeof body.getReader !== "function") {
    const t = await res.text();
    return t.length > max ? null : t;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { try { await reader.cancel(); } catch { /* bỏ qua */ } return null; }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { all.set(c, off); off += c.byteLength; }
  return new TextDecoder("utf-8").decode(all);
}

type Outcome =
  | { kind: "ok"; json: unknown }
  | { kind: "auth" }
  | { kind: "ratelimit"; waitMs?: number }
  | { kind: "transient"; note: string }
  | { kind: "fatal"; reason: string };

/** Hủy theo tín hiệu: reject ngay khi `signal` abort, kể cả khi `fetch` giả/hỏng không nghe tín hiệu. */
function raceAbort<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(new Error("aborted"));
    if (signal.aborted) { onAbort(); return; }
    signal.addEventListener("abort", onAbort, { once: true });
    p.then((v) => { signal.removeEventListener("abort", onAbort); resolve(v); }, (e) => { signal.removeEventListener("abort", onAbort); reject(e); });
  });
}

export function createPollConnector(spec: PollSpec): LaConnector {
  let deps: LaConnectorDeps | null = null;
  let running = false;
  let inflight = false;
  let gen = 0;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let abort: AbortController | null = null;
  let reqTimer: ReturnType<typeof setTimeout> | null = null;
  const pushed = new Set<string>();
  const timeoutMs = spec.timeoutMs ?? POLL_TIMEOUT_MS;
  const maxBytes = spec.maxBytes ?? POLL_MAX_BYTES;

  const clearTimer = (): void => { if (timer) { clearTimeout(timer); timer = null; } };
  const removeAll = (): void => {
    const d = deps;
    if (!d) return;
    for (const id of pushed) { try { d.remove(id); } catch { /* bỏ qua */ } }
    pushed.clear();
  };
  const log = (msg: string): void => { try { deps?.log(msg); } catch { /* bỏ qua */ } };
  const giveUp = (reason: string): void => {
    running = false;
    clearTimer();
    removeAll();
    try { deps?.fail(reason); } catch { /* bỏ qua */ }
  };
  const schedule = (ms: number, g: number): void => {
    clearTimer();
    if (!running || g !== gen) return;
    timer = setTimeout(() => { timer = null; void poll(g); }, Math.max(0, ms));
  };

  async function request(d: LaConnectorDeps, req: PollRequest, signal: AbortSignal): Promise<Outcome> {
    let res: Response;
    try {
      res = await raceAbort(d.fetch(req.url, { ...req.init, method: req.init?.method ?? "GET", redirect: "manual", signal }), signal);
    } catch {
      return { kind: "transient", note: signal.aborted ? "hết thời gian chờ" : "lỗi mạng" };
    }
    const st = res.status;
    if (st >= 300 && st < 400) { try { await res.body?.cancel(); } catch { /* bỏ qua */ } return { kind: "fatal", reason: `${spec.label}: địa chỉ bị chuyển hướng, kiểm tra lại địa chỉ` }; }
    if (st === 401 || st === 403) { try { await res.body?.cancel(); } catch { /* bỏ qua */ } return { kind: "auth" }; }
    if (st === 429) {
      const w = parseRetryAfter(res.headers.get("retry-after"), d.now());
      try { await res.body?.cancel(); } catch { /* bỏ qua */ }
      return { kind: "ratelimit", waitMs: w };
    }
    if (st >= 500 || st === 408) { try { await res.body?.cancel(); } catch { /* bỏ qua */ } return { kind: "transient", note: `HTTP ${st}` }; }
    let text: string | null;
    try { text = await raceAbort(readLimited(res, maxBytes), signal); } catch { return { kind: "transient", note: signal.aborted ? "hết thời gian chờ" : "lỗi đọc phản hồi" }; }
    if (text === null) return { kind: "transient", note: "phản hồi quá lớn" };
    let json: unknown;
    try { json = JSON.parse(text); } catch { json = undefined; }
    const insp = json === undefined ? "ok" : spec.inspect ? spec.inspect(json) : "ok";
    if (insp === "auth") return { kind: "auth" };
    if (insp === "ratelimit") return { kind: "ratelimit" };
    if (insp === "fatal") return { kind: "fatal", reason: `${spec.label}: dịch vụ từ chối truy vấn` };
    if (st < 200 || st >= 300) return { kind: "fatal", reason: `${spec.label}: yêu cầu bị từ chối (HTTP ${st}), kiểm tra cấu hình` };
    if (json === undefined) return { kind: "transient", note: "JSON hỏng" };
    return { kind: "ok", json };
  }

  function apply(d: LaConnectorDeps, out: Record<string, LiveActivityInput | null>): void {
    for (const id of spec.ids) {
      const input = out[id] ?? null;
      if (input) {
        let r: ReturnType<LaConnectorDeps["push"]>;
        try { r = d.push(input); } catch { log(`${spec.label}: đẩy activity lỗi`); continue; }
        if (r.ok) pushed.add(id);
        else log(`${spec.label}: activity bị từ chối (${r.error.code})`);
      } else if (pushed.has(id)) {
        try { d.remove(id); } catch { /* bỏ qua */ }
        pushed.delete(id);
      }
    }
  }

  async function poll(g: number): Promise<void> {
    if (!running || g !== gen || inflight || !deps) return;
    const d = deps;
    const periodMs = pollPeriodMs(spec.getPollMin());
    const prep = spec.prepare(d);
    if (!prep.ok) { giveUp(prep.reason); return; }
    inflight = true;
    const ac = new AbortController();
    abort = ac;
    const to = setTimeout(() => ac.abort(), timeoutMs);
    reqTimer = to;
    let out: Outcome;
    try { out = await request(d, prep.request, ac.signal); } catch { out = { kind: "transient", note: "lỗi không rõ" }; }
    clearTimeout(to);
    // Poll cũ (đã bị stop/start lại) không được đụng vào trạng thái của poll mới.
    if (g === gen) { abort = null; reqTimer = null; inflight = false; }
    if (!running || g !== gen) return;

    switch (out.kind) {
      case "ok": {
        failures = 0;
        const now = d.now();
        let mapped: Record<string, LiveActivityInput | null> = {};
        try { mapped = spec.map(out.json, now, localTzOffsetMin(now), clampExpires((periodMs / 1000) * 2)); } catch { log(`${spec.label}: không ánh xạ được phản hồi`); }
        apply(d, mapped);
        schedule(periodMs, g);
        return;
      }
      case "auth":
        log(`${spec.label}: bị từ chối xác thực, ngừng poll`);
        giveUp(`${spec.label}: token/quyền không hợp lệ`);
        return;
      case "fatal":
        log(`${spec.label}: lỗi cấu hình, ngừng poll`);
        giveUp(out.reason);
        return;
      case "ratelimit":
        failures += 1;
        log(`${spec.label}: bị giới hạn tốc độ`);
        schedule(out.waitMs ?? backoffMs(failures, periodMs), g);
        return;
      case "transient":
        failures += 1;
        log(`${spec.label}: ${out.note}, thử lại sau`);
        schedule(backoffMs(failures, periodMs), g);
        return;
    }
  }

  const connector: LaConnector = {
    id: spec.id,
    start(d: LaConnectorDeps): void {
      connector.stop();
      deps = d;
      running = true;
      failures = 0;
      gen += 1;
      void poll(gen);
    },
    stop(): void {
      running = false;
      gen += 1;
      clearTimer();
      if (reqTimer) { clearTimeout(reqTimer); reqTimer = null; }
      if (abort) { try { abort.abort(); } catch { /* bỏ qua */ } abort = null; }
      inflight = false;
      removeAll();
      deps = null;
    },
  };
  return connector;
}

/** Số giây sống của activity theo chu kỳ (2 × chu kỳ, 1..86400). Xuất để test/connector dùng chung. */
export const expiresForPeriod = (pollMin: unknown): number => Math.max(LA_LIMITS.minExpiresInSec, Math.min(LA_LIMITS.maxExpiresInSec, (pollPeriodMs(pollMin) / 1000) * 2));
