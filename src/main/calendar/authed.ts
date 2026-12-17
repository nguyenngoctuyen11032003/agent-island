/**
 * Bọc HttpClient thành AuthedFetch: gắn Authorization, 401 → làm mới MỘT lần rồi thử lại, 429/403-hạn-mức → chờ theo
 * Retry-After (ngắn) hoặc ném rate-limit, 5xx → http. 2xx/3xx/4xx còn lại trả cho nhà cung cấp (410, 404 ...).
 */
import { parseRetryAfter } from "./http";
import { ProviderError, type AuthedFetch, type HttpClient, type HttpRequest, type HttpResponse, type Sleep } from "./types";

export interface AuthSource {
  /** Giá trị đầy đủ của header Authorization ("Bearer …" hoặc "Basic …"). */
  header(): Promise<string>;
  /** Lấy header mới sau 401 (ném ProviderError nếu không làm mới được). */
  refresh(staleHeader: string): Promise<string>;
}

export const MAX_INLINE_WAIT_MS = 30_000;
export const MAX_RETRIES = 2;
export const DEFAULT_RETRY_AFTER_MS = 60_000;

const RATE_REASONS = /rateLimitExceeded|userRateLimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED/;

function isGoogleRateLimit(res: HttpResponse): boolean {
  if (res.status !== 403) return false;
  return RATE_REASONS.test(res.body.slice(0, 4096));
}

export function throwForStatus(res: HttpResponse): void {
  const s = res.status;
  if (s >= 200 && s < 300) return;
  if (s === 401 || s === 403) throw new ProviderError("auth", String(s), { status: s });
  if (s === 429) throw new ProviderError("rate-limit", "429", { status: s });
  throw new ProviderError("http", String(s), { status: s });
}

export function createAuthedFetch(o: { http: HttpClient; auth: AuthSource; sleep: Sleep; now?: () => number }): AuthedFetch {
  const now = o.now ?? Date.now;
  return async (req: HttpRequest) => {
    let header = await o.auth.header();
    let refreshed = false, retries = 0;
    for (;;) {
      const res = await o.http({ ...req, headers: { ...req.headers, Authorization: header } });
      if (res.status === 401) {
        if (refreshed) throw new ProviderError("auth", "unauthorized", { status: 401 });
        refreshed = true;
        header = await o.auth.refresh(header);
        continue;
      }
      if (res.status === 429 || isGoogleRateLimit(res) || (res.status === 503 && res.headers["retry-after"])) {
        const ra = parseRetryAfter(res.headers["retry-after"], now());
        if (ra !== undefined && ra <= MAX_INLINE_WAIT_MS && retries < MAX_RETRIES) { retries++; await o.sleep(ra); continue; }
        throw new ProviderError("rate-limit", String(res.status), { status: res.status, retryAfterMs: ra ?? DEFAULT_RETRY_AFTER_MS });
      }
      if (res.status >= 500) throw new ProviderError("http", String(res.status), { status: res.status });
      return res;
    }
  };
}
