/** Máy chủ HTTP giả (node:http, 127.0.0.1) phát lại phản hồi theo tài liệu API. Không mạng thật. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface Recorded { method: string; url: string; path: string; query: URLSearchParams; headers: IncomingMessage["headers"]; body: string }
export interface Reply { status?: number; headers?: Record<string, string>; json?: unknown; text?: string; /** đóng đột ngột kết nối */ destroy?: boolean }
export type Handler = (req: Recorded, n: number) => Reply | Promise<Reply>;

export interface FakeServer { url: string; origin: string; requests: Recorded[]; close(): Promise<void>; setHandler(h: Handler): void }

export async function startFake(handler: Handler): Promise<FakeServer> {
  let h = handler;
  const requests: Recorded[] = [];
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const u = new URL(req.url ?? "/", "http://x");
      const rec: Recorded = { method: req.method ?? "GET", url: req.url ?? "", path: decodeURIComponent(u.pathname), query: u.searchParams, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") };
      requests.push(rec);
      void Promise.resolve(h(rec, requests.length)).then((r) => {
        if (r.destroy) { req.socket.destroy(); return; }
        const body = r.json !== undefined ? JSON.stringify(r.json) : (r.text ?? "");
        res.writeHead(r.status ?? 200, { "Content-Type": "application/json", ...(r.headers ?? {}) });
        res.end(body);
      });
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, requests,
    setHandler: (nh) => { h = nh; },
    close: () => new Promise<void>((ok) => { server.closeAllConnections?.(); server.close(() => ok()); }),
  };
}
