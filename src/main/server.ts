import { createServer, type Server } from "node:http";
import { timingSafeEqual } from "node:crypto";
import type { HookEnvelope } from "../adapters/hooks";

export interface ServerHandlers {
  onEvent(env: HookEnvelope): void;
  onPermission(env: HookEnvelope, res: import("node:http").ServerResponse): void;
  onStatus(payload: Record<string, unknown>): void;
}

const MAX_BODY = 1_000_000;

/** Server cục bộ: chỉ 127.0.0.1, bắt buộc token, từ chối Origin của trình duyệt. */
export function startServer(port: number, token: string, h: ServerHandlers): Promise<Server> {
  const want = Buffer.from(token);
  const server = createServer((req, res) => {
    const fail = (code: number) => {
      res.writeHead(code);
      res.end();
    };
    // Chống trang web bất kỳ (CORS/DNS rebinding).
    if (req.headers.origin) return fail(403);
    const host = (req.headers.host ?? "").toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return fail(403);
    const got = Buffer.from(String(req.headers["x-agent-island-token"] ?? ""));
    if (got.length !== want.length || !timingSafeEqual(got, want)) return fail(401);
    if (req.method !== "POST" || (req.url !== "/event" && req.url !== "/permission" && req.url !== "/status")) return fail(404);

    let body = "";
    let size = 0;
    req.setEncoding("utf8");
    req.on("data", (c: string) => {
      size += c.length;
      if (size > MAX_BODY) req.destroy();
      else body += c;
    });
    req.on("end", () => {
      let env: HookEnvelope;
      try {
        env = JSON.parse(body) as HookEnvelope;
      } catch {
        return fail(400);
      }
      try {
        if (req.url === "/permission") return h.onPermission(env, res);
        if (req.url === "/status") { h.onStatus((env.payload ?? {}) as Record<string, unknown>); res.writeHead(200); return void res.end("{}"); }
        h.onEvent(env);
        res.writeHead(200);
        res.end("{}");
      } catch {
        fail(500);
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server)); // không bao giờ 0.0.0.0
  });
}
