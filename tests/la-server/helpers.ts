/** Tiện ích test cho la-server: máy chủ THẬT trên 127.0.0.1 cổng 0, client HTTP/WebSocket tự viết (khung có thể làm hỏng cố ý). */
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LA_HOST, type LaConnectorId, type LaPermission, type LaWebhookHandler } from "../../src/core/m9-types";
import { createLaRegistry, type LaRegistry } from "../../src/main/la/registry";
import { createLaServer, type LaServer, type LaServerDeps } from "../../src/main/la/server";
import { createLaService, wireRegistry, type LaService } from "../../src/main/la/service";
import { createLaSecretStore } from "../../src/main/la/secrets";
import { wsAccept } from "../../src/main/la/ws";

export const WRITE: LaPermission[] = ["liveActivity.write"];
export const act = (o: Record<string, unknown> = {}): Record<string, unknown> => ({ id: "a1", kind: "progress", title: "Build", progress: 0.5, expiresIn: 60, ...o });

export interface Rig {
  registry: LaRegistry; service: LaService; server: LaServer; port: number; logs: string[]; dir: string;
  webhooks: Map<string, { connector: LaConnectorId; handler: LaWebhookHandler }>;
  changes: number;
  plugin(name?: string, perms?: LaPermission[]): { id: string; token: string };
  close(): Promise<void>;
}
export async function rig(o: { deps?: Partial<LaServerDeps>; file?: boolean } = {}): Promise<Rig> {
  const dir = mkdtempSync(join(tmpdir(), "la-server-"));
  const logs: string[] = [];
  const registry = createLaRegistry({ ...(o.file ? { file: join(dir, "la-plugins.json") } : {}) });
  const service = createLaService({ registry });
  wireRegistry(registry, service, () => {});
  const webhooks = new Map<string, { connector: LaConnectorId; handler: LaWebhookHandler }>();
  const secrets = createLaSecretStore({ available: () => true, encrypt: (s) => Buffer.from(s), decrypt: (b) => Buffer.from(b as Buffer).toString() });
  const server = createLaServer({ port: 0, registry, service, secrets, log: (m) => logs.push(m), findWebhook: (p) => webhooks.get(p), ...o.deps });
  const { port } = await server.listen();
  const r: Rig = {
    registry, service, server, port, logs, dir, webhooks, changes: 0,
    plugin(name = `plug${Math.floor(Math.random() * 1e6)}`, perms = WRITE) {
      const c = registry.create({ name, permissions: perms });
      if (!c.ok) throw new Error(c.error.message);
      return { id: c.value.record.id, token: c.value.token };
    },
    async close() { await server.close(); service.dispose(); rmSync(dir, { recursive: true, force: true }); },
  };
  service.onChange(() => { r.changes++; });
  return r;
}

export interface Res { status: number; headers: http.IncomingHttpHeaders; raw: string; json: any }
export function request(port: number, o: { method?: string; path?: string; headers?: Record<string, string>; body?: string | Buffer; token?: string; host?: string }): Promise<Res> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { host: o.host ?? `127.0.0.1:${port}`, ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.headers ?? {}) };
    const body = o.body === undefined ? undefined : Buffer.from(o.body);
    if (body && headers["content-length"] === undefined && headers["transfer-encoding"] === undefined) headers["content-length"] = String(body.length);
    const req = http.request({ host: LA_HOST, port, method: o.method ?? "GET", path: o.path ?? "/v1/health", headers, agent: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        let json: any; try { json = JSON.parse(raw); } catch { json = undefined; }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, raw, json });
      });
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end(body);
  });
}
export const post = (port: number, token: string | undefined, body: unknown, extra: Record<string, string> = {}): Promise<Res> =>
  request(port, { method: "POST", path: "/v1/activities", token, headers: { "content-type": "application/json", ...extra }, body: typeof body === "string" ? body : JSON.stringify(body) });

// ───────────────────────── WebSocket client ─────────────────────────
export function clientFrame(opcode: number, payload: Buffer | string = Buffer.alloc(0), o: { fin?: boolean; mask?: boolean; rsv?: number; key?: Buffer } = {}): Buffer {
  const p = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const mask = o.mask !== false;
  const n = p.length;
  const lenBytes = n < 126 ? Buffer.from([n | (mask ? 0x80 : 0)]) : n < 65536 ? Buffer.from([126 | (mask ? 0x80 : 0), n >> 8, n & 255]) : (() => { const b = Buffer.alloc(9); b[0] = 127 | (mask ? 0x80 : 0); b.writeUInt32BE(0, 1); b.writeUInt32BE(n, 5); return b; })();
  const head = Buffer.from([((o.fin === false ? 0 : 0x80) | ((o.rsv ?? 0) << 4) | opcode)]);
  const key = o.key ?? randomBytes(4);
  const body = mask ? Buffer.from(p.map((b, i) => b ^ (key[i & 3] as number))) : p;
  return Buffer.concat([head, lenBytes, ...(mask ? [key] : []), body]);
}

export interface WsClient {
  socket: Socket;
  messages: any[];
  frames: Array<{ opcode: number; payload: Buffer }>;
  closeCode?: number;
  ended: Promise<void>;
  sendJson(o: unknown): void;
  sendRaw(b: Buffer): void;
  next(pred?: (m: any) => boolean, ms?: number): Promise<any>;
  waitClose(ms?: number): Promise<number | undefined>;
  destroy(): void;
}
export type WsConnectResult = { ok: true; ws: WsClient } | { ok: false; status: number; json: any };
export function wsConnect(port: number, o: { token?: string; headers?: Record<string, string>; path?: string; key?: string } = {}): Promise<WsConnectResult> {
  return new Promise((resolve, reject) => {
    const key = o.key ?? randomBytes(16).toString("base64");
    const headers: Record<string, string> = {
      host: `127.0.0.1:${port}`, connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": key,
      ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), ...(o.headers ?? {}),
    };
    const req = http.request({ host: LA_HOST, port, path: o.path ?? "/v1/ws", headers, agent: false });
    req.on("response", (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => { let json: any; try { json = JSON.parse(Buffer.concat(chunks).toString()); } catch { json = undefined; } resolve({ ok: false, status: res.statusCode ?? 0, json }); });
    });
    req.on("upgrade", (res, socket, head) => {
      if (res.headers["sec-websocket-accept"] !== wsAccept(key)) { reject(new Error("Sec-WebSocket-Accept sai")); return; }
      let buf: Buffer = Buffer.alloc(0);
      const waiters: Array<() => void> = [];
      let endedRes!: () => void;
      const ended = new Promise<void>((r) => { endedRes = r; });
      const ws: WsClient = {
        socket, messages: [], frames: [], ended,
        sendJson: (v) => { socket.write(clientFrame(1, JSON.stringify(v))); },
        sendRaw: (b) => { socket.write(b); },
        async next(pred = () => true, ms = 3000) {
          const t0 = Date.now();
          for (;;) {
            const i = ws.messages.findIndex(pred);
            if (i >= 0) return ws.messages.splice(i, 1)[0];
            if (Date.now() - t0 > ms) throw new Error("hết giờ chờ thông điệp WS");
            await new Promise<void>((r) => { waiters.push(r); setTimeout(r, 25); });
          }
        },
        async waitClose(ms = 3000) { await Promise.race([ended, new Promise((r) => setTimeout(r, ms))]); return ws.closeCode; },
        destroy: () => socket.destroy(),
      };
      const parse = (): void => {
        for (;;) {
          if (buf.length < 2) return;
          const op = (buf[0] as number) & 0x0f;
          let len = (buf[1] as number) & 0x7f; let off = 2;
          if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
          else if (len === 127) { if (buf.length < 10) return; len = buf.readUInt32BE(6); off = 10; }
          if (buf.length < off + len) return;
          const payload = buf.subarray(off, off + len);
          buf = buf.subarray(off + len);
          ws.frames.push({ opcode: op, payload: Buffer.from(payload) });
          if (op === 1) { try { ws.messages.push(JSON.parse(payload.toString())); } catch { ws.messages.push({ _raw: payload.toString() }); } }
          if (op === 8) ws.closeCode = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
          if (op === 9) socket.write(clientFrame(10, Buffer.from(payload)));
          for (const w of waiters.splice(0)) w();
        }
      };
      socket.on("data", (c: Buffer) => { buf = Buffer.concat([buf, c]); parse(); });
      socket.on("close", () => endedRes());
      socket.on("error", () => {});
      if (head.length) { buf = Buffer.from(head); parse(); }
      resolve({ ok: true, ws });
    });
    req.on("error", reject);
    req.end();
  });
}
export async function wsOpen(port: number, token?: string, auth: "header" | "message" = "header"): Promise<WsClient> {
  const r = await wsConnect(port, auth === "header" ? { ...(token ? { token } : {}) } : {});
  if (!r.ok) throw new Error(`WS bị từ chối: ${r.status}`);
  if (auth === "message") r.ws.sendJson({ type: "auth", token });
  const m = await r.ws.next((x) => x.type === "ready" || x.type === "error");
  if (m.type !== "ready") throw new Error("WS không ready");
  return r.ws;
}
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
