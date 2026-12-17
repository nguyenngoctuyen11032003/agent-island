/**
 * CLI `island` — gọi API Live Activity bằng `node:http`. Host CỐ ĐỊNH 127.0.0.1 (không có tham số host).
 * Không bao giờ đưa token hay thông điệp lỗi thô của Node vào kết quả: chỉ trả mã lỗi hệ thống (ECONNREFUSED…).
 */
import type { IncomingMessage } from "node:http";
import { request as nodeRequest } from "node:http";
import { LA_HOST } from "../core/m9-types";

export interface HttpLike { request: typeof nodeRequest }

export const CONNECT_TIMEOUT_MS = 3000;
/** Tổng thời gian chờ phản hồi sau khi đã kết nối. */
export const RESPONSE_TIMEOUT_MS = 10_000;
export const MAX_RESPONSE_BYTES = 64 * 1024;

export interface ApiRequest {
  port: number;
  method: "GET" | "POST" | "DELETE";
  path: string;
  token?: string;
  body?: string;
  http?: HttpLike;
  connectTimeoutMs?: number;
  responseTimeoutMs?: number;
  maxBytes?: number;
}

export type NetFailure = "refused" | "connect_timeout" | "timeout" | "closed" | "too_large" | "other";
export type ApiResult =
  | { ok: true; status: number; text: string; headers: IncomingMessage["headers"] }
  | { ok: false; reason: NetFailure; /** Mã lỗi hệ thống (ECONNREFUSED…), nếu có. */ errno?: string };

const REFUSED = new Set(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "EADDRNOTAVAIL", "EACCES"]);
const CLOSED = new Set(["ECONNRESET", "EPIPE", "ECONNABORTED"]);

export function callApi(r: ApiRequest): Promise<ApiResult> {
  const http = r.http ?? { request: nodeRequest };
  const max = r.maxBytes ?? MAX_RESPONSE_BYTES;
  return new Promise<ApiResult>((resolve) => {
    let settled = false;
    let connectTimer: NodeJS.Timeout | undefined;
    let responseTimer: NodeJS.Timeout | undefined;
    // eslint-disable-next-line prefer-const -- gán sau khi tạo request, nhưng finish() cần tham chiếu.
    let req: ReturnType<typeof nodeRequest> | undefined;
    const finish = (result: ApiResult) => {
      if (settled) return;
      settled = true;
      if (connectTimer) clearTimeout(connectTimer);
      if (responseTimer) clearTimeout(responseTimer);
      resolve(result);
      req?.destroy();
    };
    const headers: Record<string, string | number> = { "Content-Type": "application/json", Accept: "application/json", Connection: "close" };
    if (r.token) headers.Authorization = `Bearer ${r.token}`;
    const bodyBuf = r.body === undefined ? undefined : Buffer.from(r.body, "utf8");
    if (bodyBuf) headers["Content-Length"] = bodyBuf.length;

    const startResponseTimer = () => {
      if (connectTimer) clearTimeout(connectTimer);
      connectTimer = undefined;
      if (!responseTimer) responseTimer = setTimeout(() => finish({ ok: false, reason: "timeout" }), r.responseTimeoutMs ?? RESPONSE_TIMEOUT_MS);
    };

    try {
      req = http.request({ host: LA_HOST, port: r.port, method: r.method, path: r.path, headers, agent: false }, (res) => {
        startResponseTimer();
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (c: Buffer | string) => {
          const b = typeof c === "string" ? Buffer.from(c) : c;
          total += b.length;
          if (total > max) {
            finish({ ok: false, reason: "too_large" });
            res.destroy();
            return;
          }
          chunks.push(b);
        });
        res.on("end", () => finish({ ok: true, status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8"), headers: res.headers }));
        res.on("error", () => finish({ ok: false, reason: "closed" }));
        res.on("close", () => {
          if (!res.complete) finish({ ok: false, reason: "closed" });
        });
      });
    } catch {
      finish({ ok: false, reason: "other" });
      return;
    }
    req.on("error", (e: NodeJS.ErrnoException) => {
      const errno = typeof e.code === "string" ? e.code : undefined;
      if (settled) return;
      if (errno && REFUSED.has(errno)) finish({ ok: false, reason: "refused", errno });
      else if (errno && CLOSED.has(errno)) finish({ ok: false, reason: "closed", errno });
      else if (errno === "ETIMEDOUT") finish({ ok: false, reason: "connect_timeout", errno });
      else finish({ ok: false, reason: errno ? "other" : "closed", errno });
    });
    req.on("socket", (s) => {
      if (s.connecting) s.once("connect", startResponseTimer);
      else startResponseTimer();
    });
    connectTimer = setTimeout(() => finish({ ok: false, reason: "connect_timeout" }), r.connectTimeoutMs ?? CONNECT_TIMEOUT_MS);
    // Nếu `http` giả không phát sự kiện socket, dù sao cũng có đồng hồ kết nối ở trên.
    if (bodyBuf) req.end(bodyBuf);
    else req.end();
  });
}

/** Bỏ ký tự điều khiển/ANSI (máy chủ là văn bản KHÔNG tin cậy khi in ra terminal) và cắt độ dài. */
export function safeText(s: unknown, max = 300): string {
  const t = String(s ?? "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

export interface ParsedServerError { code?: string; message?: string; field?: string; retryAfterSec?: number }

/** Chấp nhận `{error:{code,message,field,retryAfterSec}}` (LaError bọc) hoặc `{code,message,…}` phẳng. */
export function parseServerError(text: string, headers?: IncomingMessage["headers"]): ParsedServerError {
  const out: ParsedServerError = {};
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    j = undefined;
  }
  if (typeof j === "object" && j !== null) {
    const o = j as Record<string, unknown>;
    const e = typeof o.error === "object" && o.error !== null ? (o.error as Record<string, unknown>) : o;
    if (typeof e.code === "string") out.code = safeText(e.code, 40);
    if (typeof e.message === "string") out.message = safeText(e.message);
    else if (typeof o.error === "string") out.message = safeText(o.error);
    if (typeof e.field === "string") out.field = safeText(e.field, 80);
    if (typeof e.retryAfterSec === "number" && Number.isFinite(e.retryAfterSec)) out.retryAfterSec = Math.max(0, Math.ceil(e.retryAfterSec));
  }
  const ra = headers?.["retry-after"];
  if (out.retryAfterSec === undefined && typeof ra === "string" && /^\d+$/.test(ra)) out.retryAfterSec = Number(ra);
  return out;
}
