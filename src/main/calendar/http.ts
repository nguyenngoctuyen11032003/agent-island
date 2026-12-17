/**
 * HTTP cho nhà cung cấp lịch: chính sách host (chỉ https tới host đã biết), máy khách node:http(s) có timeout,
 * giới hạn kích thước, chuyển hướng có kiểm soát. Không import electron. Không log gì.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { ProviderError, type HttpClient, type HttpRequest, type HttpResponse } from "./types";

export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;

export interface HostPolicy {
  allows(u: URL): boolean;
  /** `site: true` cho phép cả máy chủ con của miền (iCloud: caldav.icloud.com → pNN-caldav.icloud.com). */
  addHost(host: string, o?: { site?: boolean }): void;
}

const isLoopback = (h: string) => h === "127.0.0.1" || h === "localhost" || h === "[::1]" || h === "::1";

/** Miền "đăng ký" xấp xỉ: 2 nhãn cuối; IP hoặc tên ≤ 2 nhãn thì khớp đúng host. */
const siteOf = (host: string): string => {
  if (isIP(host)) return host;
  const parts = host.split(".");
  return parts.length <= 2 ? host : parts.slice(-2).join(".");
};

export function createHostPolicy(o: { hosts: string[]; allowLoopbackHttp?: boolean }): HostPolicy {
  const exact = new Set(o.hosts.map((h) => h.toLowerCase()));
  const sites = new Set<string>();
  return {
    allows(u) {
      const h = u.hostname.toLowerCase();
      if (u.username || u.password) return false;
      if (o.allowLoopbackHttp && isLoopback(h) && (u.protocol === "http:" || u.protocol === "https:")) return true;
      if (u.protocol !== "https:") return false;
      if (exact.has(h)) return true;
      for (const s of sites) if (h === s || h.endsWith("." + s)) return true;
      return false;
    },
    addHost(host, opts = {}) {
      const h = host.toLowerCase();
      exact.add(h);
      if (opts.site) sites.add(siteOf(h));
    },
  };
}

const blocked = () => new ProviderError("http", "host-blocked");

function parseUrl(raw: string): URL {
  try { return new URL(raw); } catch { throw new ProviderError("invalid-response", "bad-url"); }
}

/** Bọc một máy khách bất kỳ: chặn URL ngoài chính sách TRƯỚC khi gọi (kể cả khi người dùng tiêm máy khách riêng). */
export function withPolicy(inner: HttpClient, policy: HostPolicy): HttpClient {
  return (req) => {
    if (!policy.allows(parseUrl(req.url))) return Promise.reject(blocked());
    return inner(req);
  };
}

export function parseRetryAfter(v: string | undefined, now: number): number | undefined {
  if (!v) return undefined;
  const s = v.trim();
  if (/^\d+$/.test(s)) return Math.min(Number(s), 86_400) * 1000;
  const t = Date.parse(s);
  if (!/[A-Za-z]/.test(s)) return undefined;
  if (Number.isFinite(t)) return Math.max(0, t - now);
  return undefined;
}

export function formBody(p: Record<string, string | undefined>): string {
  return Object.entries(p).filter(([, v]) => v !== undefined).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v as string)}`).join("&");
}

export function createNodeHttp(o: { policy: HostPolicy; maxRedirects?: number; timeoutMs?: number; maxBytes?: number }): HttpClient {
  const maxRedirects = o.maxRedirects ?? 3;
  return (req: HttpRequest) => {
    const timeoutMs = req.timeoutMs ?? o.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxBytes = req.maxBytes ?? o.maxBytes ?? DEFAULT_MAX_BYTES;
    const deadline = Date.now() + timeoutMs;
    const go = (target: string, method: string, body: string | undefined, headers: Record<string, string>, hops: number): Promise<HttpResponse> =>
      new Promise<HttpResponse>((resolve, reject) => {
        const u = parseUrl(target);
        if (!o.policy.allows(u)) { reject(blocked()); return; }
        const h: Record<string, string> = { "User-Agent": "AgentIsland-Calendar/1", ...headers };
        if (body !== undefined) h["Content-Length"] = String(Buffer.byteLength(body));
        let settled = false;
        const finish = () => { settled = true; clearTimeout(timer); };
        const fail = (e: ProviderError) => { if (!settled) { finish(); r.destroy(); reject(e); } };
        const r = (u.protocol === "https:" ? httpsRequest : httpRequest)(u, { method, headers: h }, (res) => {
          const status = res.statusCode ?? 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.resume();
            if (hops >= maxRedirects) return fail(new ProviderError("invalid-response", "redirect-blocked"));
            let next: URL;
            try { next = new URL(String(res.headers.location), u); } catch { return fail(new ProviderError("invalid-response", "redirect-blocked")); }
            if (!o.policy.allows(next)) return fail(new ProviderError("invalid-response", "redirect-blocked"));
            finish();
            // 303 (và 301/302 với POST) đổi sang GET không thân; còn lại giữ phương thức và thân (CalDAV PROPFIND/REPORT).
            const toGet = status === 303 || ((status === 301 || status === 302) && method === "POST");
            const nh = { ...headers };
            if (next.origin !== u.origin) for (const k of Object.keys(nh)) if (k.toLowerCase() === "authorization") delete nh[k];
            go(next.href, toGet ? "GET" : method, toGet ? undefined : body, nh, hops + 1).then(resolve, reject);
            return;
          }
          const declared = Number(res.headers["content-length"]);
          if (Number.isFinite(declared) && declared > maxBytes) { res.resume(); return fail(new ProviderError("invalid-response", "too-large")); }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on("data", (c: Buffer) => { size += c.length; if (size > maxBytes) fail(new ProviderError("invalid-response", "too-large")); else chunks.push(c); });
          res.on("error", () => fail(new ProviderError("network", "response")));
          res.on("end", () => {
            if (settled) return;
            finish();
            const headersOut: Record<string, string> = {};
            for (const [k, v] of Object.entries(res.headers)) headersOut[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
            resolve({ status, headers: headersOut, body: Buffer.concat(chunks).toString("utf8") });
          });
        });
        const timer = setTimeout(() => fail(new ProviderError("network", "timeout")), Math.max(1, deadline - Date.now()));
        r.on("error", () => fail(new ProviderError("network", "connect")));
        r.end(body);
      });
    return go(req.url, req.method ?? "GET", req.body, req.headers ?? {}, 0);
  };
}
