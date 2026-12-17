import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { canonicalPayload, type UpdateManifest } from "../../src/core/update-verify";
import { UpdateService, type UpdateStatus } from "../../src/main/updater";

/** Dùng chung cho các test manifest v2/khóa phụ/rollback. Mọi khóa sinh tạm trong bộ nhớ bằng node:crypto. */

export const DAY = 86_400_000;
export const installer = Buffer.from("MZ fake installer ".repeat(1000));
export const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
export const H = sha(installer);

export interface TestKey { raw: string; signWith(payload: string): string }
export function keys(): TestKey {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(-32).toString("base64");
  return { raw, signWith: (s) => sign(null, Buffer.from(s), privateKey).toString("base64") };
}

export const iso = (t: number) => new Date(t).toISOString();

/** Manifest v2 (CHƯA ký) tính theo đồng hồ thật: phát hành 1 giờ trước, hạn 30 ngày sau. */
export function v2Manifest(url: string, over: Partial<UpdateManifest> = {}, now = Date.now()): UpdateManifest {
  return {
    scheme: "agent-island-update/2", version: "0.2.0", url, sha256: H, size: installer.length,
    seq: 100, releasedAt: iso(now - 3_600_000), expiresAt: iso(now + 30 * DAY), notes: "Sửa lỗi\ndòng hai",
    ...over,
  };
}
export const signed = (k: TestKey, m: UpdateManifest): UpdateManifest => ({ ...m, sig: k.signWith(canonicalPayload(m)) });

export interface Route { status?: number; body: Buffer | string; headers?: Record<string, string> }
export interface Feed { base: string; routes: Record<string, Route>; close(): Promise<void>; hits: string[] }

/** Máy chủ giả CHỈ trên 127.0.0.1, cổng ngẫu nhiên. */
export async function startFeed(): Promise<Feed> {
  const routes: Record<string, Route> = {};
  const hits: string[] = [];
  const server: Server = createServer((req, res) => {
    hits.push(req.url ?? "");
    const r = routes[req.url ?? ""];
    if (!r) { res.statusCode = 404; res.end("not found"); return; }
    res.writeHead(r.status ?? 200, r.headers ?? {});
    res.end(r.body);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, routes, hits, close: () => new Promise<void>((ok) => { server.close(() => ok()); server.closeAllConnections?.(); }) };
}

export const EXE = "/Agent-Island-Setup-0.2.0.exe";
export function serve(f: Feed, manifest: Record<string, unknown>, file: Buffer = installer) {
  f.routes["/latest.json"] = { body: JSON.stringify(manifest), headers: { "content-type": "application/json" } };
  f.routes[EXE] = { body: file };
}

export interface Harness { s: UpdateService; launched: string[]; statuses: UpdateStatus[]; quits(): number }
export function makeService(f: Feed, dir: string, over: Partial<ConstructorParameters<typeof UpdateService>[0]> = {}): Harness {
  const launched: string[] = [];
  let quit = 0;
  const statuses: UpdateStatus[] = [];
  const s = new UpdateService({
    currentVersion: "0.1.0", feedUrl: `${f.base}/latest.json`, downloadDir: dir, allowLoopbackHttp: true, publicKey: "",
    launchInstaller: (file) => { launched.push(file); }, quit: () => { quit++; }, onStatus: (st) => statuses.push(st), ...over,
  });
  return { s, launched, statuses, quits: () => quit };
}
