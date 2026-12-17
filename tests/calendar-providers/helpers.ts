import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import { createHostPolicy, createNodeHttp } from "../../src/main/calendar/http";
import type { HttpClient, SecretBox } from "../../src/main/calendar/types";

export const T0 = Date.UTC(2026, 11, 17, 9, 0, 0);
export const DAY = 86_400_000;

export interface Seen { method: string; url: string; path: string; query: URLSearchParams; headers: Record<string, string>; body: string }
export type Handler = (req: Seen, res: ServerResponse) => void | Promise<void>;
export interface FakeServer { origin: string; port: number; seen: Seen[]; close(): Promise<void> }

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

/** Máy chủ giả trên 127.0.0.1 (cổng ngẫu nhiên). Tự đóng sau mỗi test. */
export async function startServer(handler: Handler): Promise<FakeServer> {
  const seen: Seen[] = [];
  const sockets = new Set<import("node:net").Socket>();
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const u = new URL(req.url ?? "/", "http://x");
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
      const s: Seen = { method: req.method ?? "GET", url: req.url ?? "/", path: u.pathname, query: u.searchParams, headers, body: Buffer.concat(chunks).toString("utf8") };
      seen.push(s);
      Promise.resolve(handler(s, res)).catch(() => { try { res.statusCode = 500; res.end(); } catch { /* đã đóng */ } });
    });
  });
  server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as import("node:net").AddressInfo).port;
  const fs: FakeServer = {
    origin: `http://127.0.0.1:${port}`, port, seen,
    close: () => new Promise<void>((r) => { for (const s of sockets) s.destroy(); server.close(() => r()); }),
  };
  cleanups.push(() => fs.close());
  return fs;
}

export function sendJson(res: ServerResponse, status: number, obj: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(obj));
}
export function sendText(res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}) {
  res.writeHead(status, headers);
  res.end(body);
}

/** Hộp bí mật giả dùng AES-GCM thật: bản mã không chứa bản rõ. */
export function fakeBox(available = true): SecretBox {
  const key = randomBytes(32);
  return {
    available: () => available,
    encrypt(s) {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, iv);
      const ct = Buffer.concat([c.update(s, "utf8"), c.final()]);
      return "v1:" + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
    },
    decrypt(s) {
      const b = Buffer.from(s.slice(3), "base64");
      const d = createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
    },
  };
}

export function tmpDir(): string {
  const d = mkdtempSync(join(tmpdir(), "ai-calprov-"));
  cleanups.push(() => { try { rmSync(d, { recursive: true, force: true }); } catch { /* bỏ qua */ } });
  return d;
}

/** Đọc mọi tệp dưới thư mục (để quét bản rõ của token). */
export function readAllFiles(dir: string): string {
  let out = "";
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    out += statSync(p).isDirectory() ? readAllFiles(p) : `\n--${n}--\n` + readFileSync(p, "utf8");
  }
  return out;
}

/** Máy khách HTTP thật nhưng cho phép http loopback (chỉ dùng trong test). */
export function loopbackHttp(extraHosts: string[] = []): HttpClient {
  return createNodeHttp({ policy: createHostPolicy({ hosts: extraHosts, allowLoopbackHttp: true }) });
}

/** Gọi trực tiếp (không qua policy) để kiểm tra máy chủ giả/loopback. */
export function rawRequest(url: string, o: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, { method: o.method ?? "GET", headers: o.headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }));
    });
    req.on("error", reject);
    req.end(o.body);
  });
}

export const nosleep = async () => { /* không chờ thật */ };

import { createAuthedFetch } from "../../src/main/calendar/authed";
import type { AuthedFetch } from "../../src/main/calendar/types";
/** Máy khách có xác thực với token cố định (cho test nhà cung cấp). */
export function testAuthed(token = "test-token"): AuthedFetch {
  return createAuthedFetch({ http: loopbackHttp(), auth: { header: async () => `Bearer ${token}`, refresh: async () => { throw new (await import("../../src/main/calendar/types")).ProviderError("auth", "no-refresh"); } }, sleep: nosleep });
}
