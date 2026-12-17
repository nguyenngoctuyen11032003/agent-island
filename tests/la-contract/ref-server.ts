/**
 * Máy chủ THAM CHIẾU tối thiểu cho API v1, chỉ để thử các kịch bản HTTP của contract test khi máy chủ thật chưa có/chưa nối.
 * Dựng từ chính lõi thật (`validateActivity`, kho, bộ giới hạn tần suất, băm token) và bảng `LA_ERROR_HTTP`/`LA_ROUTES`.
 * KHÔNG phải mã sản phẩm và KHÔNG thay thế máy chủ thật (`src/main/la/**`): cùng một bộ kịch bản (http.contract.test.ts) chạy lại trên máy chủ thật.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { createRateLimiter } from "../../src/core/la-limits";
import { createLaStore } from "../../src/core/la-store";
import { generateToken, hashToken, looksLikeToken } from "../../src/core/la-token";
import { validateActivity } from "../../src/core/la-schema";
import { LA_API_VERSION, LA_ERROR_HTTP, LA_LIMITS, type LaError, type LaErrorCode, type LaPermission } from "../../src/core/m9-types";

export interface Harness {
  base: string;
  /** Tạo plugin mới với quyền cho trước, trả token (chỉ dùng trong test). */
  makeToken(grants: LaPermission[]): string;
  revoke(token: string): void;
  stop(): Promise<void>;
}

export async function startReferenceServer(): Promise<Harness> {
  const plugins = new Map<string, { id: string; grants: LaPermission[]; revoked: boolean }>(); // theo băm token
  const store = createLaStore();
  const limiter = createRateLimiter({ perSec: LA_LIMITS.maxUpdatesPerSec });
  let n = 0;

  const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void => {
    const text = JSON.stringify(body);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text), ...headers });
    res.end(text);
  };
  const fail = (res: ServerResponse, code: LaErrorCode, message: string, extra: Partial<LaError> = {}): void => {
    const error: LaError = { code, message, ...extra };
    send(res, LA_ERROR_HTTP[code], { error }, error.retryAfterSec !== undefined ? { "Retry-After": String(error.retryAfterSec) } : {});
  };

  const readBody = (req: IncomingMessage): Promise<string | "too_large"> => new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > LA_LIMITS.maxBodyBytes) { resolve("too_large"); chunks.length = 0; return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });

  const server: Server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const path = url.pathname;
      if (path === "/v1/health") {
        if (req.method !== "GET") return fail(res, "method_not_allowed", "Sai phương thức");
        return send(res, 200, { ok: true, v: LA_API_VERSION });
      }
      const isActivities = path === "/v1/activities";
      const m = /^\/v1\/activities\/([^/]+)$/.exec(path);
      if (!isActivities && !m) return fail(res, "not_found", "Không có route này");

      const auth = req.headers.authorization ?? "";
      const token = /^Bearer (.+)$/.exec(auth)?.[1] ?? "";
      const plugin = looksLikeToken(token) ? plugins.get(hashToken(token)) : undefined;
      if (!plugin) return fail(res, "unauthorized", "Thiếu hoặc sai token");
      if (plugin.revoked) return fail(res, "revoked", "Token đã bị thu hồi");

      if (isActivities && req.method === "GET") return send(res, 200, { activities: store.listBySource(plugin.id) });
      if (isActivities && req.method === "POST") {
        if (!plugin.grants.includes("liveActivity.write")) return fail(res, "forbidden", "Thiếu quyền liveActivity.write");
        const raw = await readBody(req);
        if (raw === "too_large") return fail(res, "too_large", "Thân quá lớn");
        let input: unknown;
        try { input = JSON.parse(raw); } catch { return fail(res, "bad_json", "Thân không phải JSON hợp lệ"); }
        const now = Date.now();
        const take = limiter.take(plugin.id, now);
        if (!take.ok) return fail(res, "rate_limited", "Gửi quá nhanh", { retryAfterSec: take.retryAfterSec });
        const id = typeof (input as { id?: unknown } | null)?.id === "string" ? (input as { id: string }).id : "";
        const r = validateActivity(input, { source: plugin.id, now, grants: plugin.grants, previous: store.get(plugin.id, id) });
        if (!r.ok) return fail(res, r.error.code, r.error.message, r.error.field !== undefined ? { field: r.error.field } : {});
        const up = store.upsert(r.value);
        if (!up.ok) return fail(res, up.error.code, up.error.message, up.error.field !== undefined ? { field: up.error.field } : {});
        return send(res, 200, { ok: true, id: r.value.id });
      }
      if (m && req.method === "DELETE") {
        const id = decodeURIComponent(m[1] as string);
        return store.remove(plugin.id, id) ? send(res, 200, { ok: true }) : fail(res, "not_found", "Không có activity này");
      }
      return fail(res, "method_not_allowed", "Sai phương thức");
    } catch {
      if (!res.headersSent) fail(res, "internal", "Lỗi nội bộ");
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;

  return {
    base: `http://127.0.0.1:${port}`,
    makeToken(grants) {
      const t = generateToken((k) => randomBytes(k));
      plugins.set(hashToken(t), { id: `plugin-${++n}`, grants, revoked: false });
      return t;
    },
    revoke(token) {
      const p = plugins.get(hashToken(token));
      if (p) { p.revoked = true; store.purgeSource(p.id); }
    },
    stop: () => new Promise<void>((r) => server.close(() => r())),
  };
}
