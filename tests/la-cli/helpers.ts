import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { runCli } from "../../src/cli/island-cli";
import type { CliIo } from "../../src/cli/island-cli";

/** Token GIẢ duy nhất, đúng định dạng `ail_` + base64url: dùng để dò rò rỉ trong mọi đầu ra. */
export const TOKEN = "ail_ZZLEAKCHECKzzUNIQUEfaketoken0123456789ABCDEFG";

export interface Recorded { method: string; url: string; headers: IncomingMessage["headers"]; body: string }
export type Handler = (req: IncomingMessage, res: ServerResponse, rec: Recorded) => void;

export interface FakeServer { port: number; requests: Recorded[]; close(): Promise<void> }

/** Máy chủ HTTP giả trên 127.0.0.1 cổng 0. */
export async function startServer(handler: Handler): Promise<FakeServer> {
  const requests: Recorded[] = [];
  const sockets = new Set<import("node:net").Socket>();
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const rec: Recorded = { method: req.method ?? "", url: req.url ?? "", headers: req.headers, body: Buffer.concat(chunks).toString("utf8") };
      requests.push(rec);
      handler(req, res, rec);
    });
  });
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    port,
    requests,
    close: () =>
      new Promise<void>((r) => {
        for (const s of sockets) s.destroy();
        server.close(() => r());
      }),
  };
}

export const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
};

/** Một cổng chắc chắn không có ai nghe (mở rồi đóng). */
export async function closedPort(): Promise<number> {
  const s = await startServer(() => {});
  const p = s.port;
  await s.close();
  return p;
}

export interface RunOpts {
  env?: Record<string, string | undefined>;
  stdin?: string;
  stdinTTY?: boolean;
  home?: string;
  io?: Partial<CliIo>;
}
export interface RunResult { code: number; out: string; err: string }

export function makeHome(): { dir: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), "island-cli-test-"));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export async function run(argv: string[], o: RunOpts = {}): Promise<RunResult> {
  let out = "";
  let err = "";
  const stdin = Object.assign(Readable.from(o.stdin === undefined ? [] : [o.stdin]), o.stdinTTY ? { isTTY: true } : {});
  const io: CliIo = {
    env: { ...o.env },
    stdin: stdin as unknown as CliIo["stdin"],
    stdout: { write: (s: string) => ((out += s), true) },
    stderr: { write: (s: string) => ((err += s), true) },
    fs,
    home: o.home,
    timeouts: { connectMs: 1500, responseMs: 600 },
    ...o.io,
  };
  const code = await runCli(argv, io);
  return { code, out, err };
}

export function assertNoLeak(...r: RunResult[]): void {
  for (const x of r) {
    if (x.out.includes(TOKEN) || x.err.includes(TOKEN) || x.out.includes("ZZLEAKCHECK") || x.err.includes("ZZLEAKCHECK")) throw new Error("RÒ RỈ TOKEN trong đầu ra:\n" + x.out + x.err);
  }
}
