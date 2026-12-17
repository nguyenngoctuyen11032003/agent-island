/**
 * Một lời gọi REST có token cho adapter nguồn ngoài. KHÔNG ném lỗi: mọi sự cố thành `Failure` (hoặc "notfound").
 *  - Không có token → needs-login, KHÔNG gọi mạng.
 *  - 401: hỏi lại getToken() và thử đúng một lần; vẫn 401 → needs-login.
 *  - 403: nếu thân báo hạn mức (rateLimitExceeded…) thì như 429, ngược lại forbidden (thiếu scope/API chưa bật), không thử lại.
 *  - 429 / 503 có Retry-After: chờ theo Retry-After nếu ≤ 30 s (tối đa `maxRetries` lần), ngược lại trả rate-limited kèm thời gian chờ.
 *  - 5xx / lỗi mạng / hết giờ: lùi mũ 0,5 s → 1 s → … (trần 8 s), tối đa `maxRetries` lần rồi trả error.
 * Chỉ ghi mã ngắn vào `detail`, không bao giờ nội dung phản hồi hay token.
 */
import type { Failure, SourceOptions } from "./types";

export const MAX_INLINE_WAIT_MS = 30_000;
export const DEFAULT_RETRY_AFTER_MS = 60_000;
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const RATE_REASONS = /rateLimitExceeded|userRateLimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED|activityLimitReached/;

export function parseRetryAfter(v: string | null | undefined, now: number): number | undefined {
  if (!v) return undefined;
  const s = v.trim();
  if (/^\d{1,7}$/.test(s)) return Number(s) * 1000;
  if (/^-/.test(s)) return undefined;
  const t = Date.parse(s);
  return Number.isFinite(t) ? Math.max(0, t - now) : undefined;
}
export const backoffMs = (attempt: number): number => Math.min(8000, 500 * 2 ** Math.max(0, attempt - 1));

export type CallResult = { kind: "ok"; status: number; text: string } | { kind: "notfound" } | Failure;

export async function call(o: SourceOptions, req: { url: string; method: "GET" | "PATCH"; body?: unknown }): Promise<CallResult> {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? Date.now;
  const max = o.maxRetries ?? 2;
  const body = req.body === undefined ? undefined : JSON.stringify(req.body);
  let attempt = 0, reauthed = false;
  for (;;) {
    let token: string | null = null;
    try { token = await o.getToken(); } catch { token = null; }
    if (typeof token !== "string" || token === "") return { kind: "needs-login" };

    let res: Awaited<ReturnType<SourceOptions["fetch"]>>;
    try {
      res = await o.fetch(req.url, {
        method: req.method,
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        ...(body !== undefined ? { body } : {}),
        signal: AbortSignal.timeout(o.timeoutMs ?? 15_000),
      });
    } catch {
      if (attempt < max) { attempt++; await sleep(backoffMs(attempt)); continue; }
      return { kind: "error", detail: "network" };
    }

    const s = res.status;
    if (s >= 200 && s < 300) {
      let text = "";
      try { text = await res.text(); } catch { return { kind: "error", detail: "read" }; }
      if (text.length > MAX_RESPONSE_BYTES) return { kind: "error", detail: "too-large" };
      return { kind: "ok", status: s, text };
    }
    if (s === 401) {
      if (!reauthed) { reauthed = true; continue; }
      return { kind: "needs-login" };
    }
    let limited = s === 429 || (s === 503 && res.headers.get("retry-after") !== null);
    if (s === 403) {
      let t = "";
      try { t = (await res.text()).slice(0, 4096); } catch { /* bỏ */ }
      if (RATE_REASONS.test(t)) limited = true; else return { kind: "forbidden" };
    }
    if (limited) {
      const ra = parseRetryAfter(res.headers.get("retry-after"), now());
      if (ra !== undefined && ra <= MAX_INLINE_WAIT_MS && attempt < max) { attempt++; await sleep(ra); continue; }
      if (ra === undefined && attempt < max) { attempt++; await sleep(backoffMs(attempt)); continue; }
      return { kind: "rate-limited", retryAfterMs: ra ?? DEFAULT_RETRY_AFTER_MS };
    }
    if (s === 404) return { kind: "notfound" };
    if (s >= 500) {
      if (attempt < max) { attempt++; await sleep(backoffMs(attempt)); continue; }
      return { kind: "error", detail: `http-${s}`, status: s };
    }
    return { kind: "error", detail: `http-${s}`, status: s };
  }
}

export const isFailure = (r: CallResult): r is Failure => r.kind === "needs-login" || r.kind === "forbidden" || r.kind === "rate-limited" || r.kind === "error";

export function parseJson(text: string): Record<string, unknown> | null {
  try { const v: unknown = JSON.parse(text); return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null; } catch { return null; }
}
