/**
 * Giàn thử tấn công cho Prompt 14.3 (M10, sec-pair): lõi ghép đôi THẬT + kho tệp THẬT (thư mục tạm) + TLS tự ký THẬT +
 * máy chủ HTTPS THẬT trên 127.0.0.1, cổng 0. Khác `fakes.ts` (lõi giả): ở đây không có gì bị thay bằng đồ giả ngoài
 * đồng hồ (tiêm vào để "tua" 2 phút/30 giây mà không phải chờ), danh sách giao diện mạng và broker quyền.
 *
 * Nguồn "máy lạ": trên Windows/Linux, 127.0.0.2/.3/.4 cũng là địa chỉ loopback nên client có thể gắn `localAddress` vào đó;
 * máy chủ thấy `remoteAddress` khác nhau (không phải giả lập trong mã máy chủ).
 */
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { Agent, request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";
import { createPairingCore, type PairingCore } from "../../src/core/pairing";
import { DEFAULT_PAIRING_SETTINGS, type PairingLogEntry, type PairingSettings } from "../../src/core/m7-types";
import type { PermissionView } from "../../src/core/types";
import { createPairController, type PairController } from "../../src/main/phone/controller";
import type { NetworkCategory, NetIfaceEx } from "../../src/main/phone/net";
import type { ServerLimits } from "../../src/main/phone/server";
import { createFilePairingStore, PHONE_LOG_FILE_NAME, DEVICES_FILE_NAME, systemRandomBytes } from "../../src/main/phone/store";
import { fileSecretFiles } from "../../src/main/phone/tls";
import type { Listed } from "../../src/main/phone/view";

export const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");

export const perm = (o: Partial<PermissionView> & { expiresAt?: number } = {}): Listed => ({ id: 1, sessionId: "s", tool: "Bash", target: "npm test", detail: "npm test", danger: false, createdAt: 0, ...o });
export const dangerPerm = (o: Partial<PermissionView> & { expiresAt?: number } = {}): Listed =>
  perm({ id: 7, danger: true, detail: "rm -rf ./build", dangerInfo: { categories: ["mass-delete"] } as never, ...o });

/** Broker giả: `decide` ghi lại; `consume=false` giữ yêu cầu lại để thử phát lại cùng một yêu cầu. */
export class Perms {
  items: Listed[] = [perm()];
  decided: Array<[number, string]> = [];
  consume = true;
  list() { return this.items; }
  decide(id: number, d: "allow" | "deny") {
    if (!this.items.some((p) => p.id === id)) return false;
    this.decided.push([id, d]);
    if (this.consume) this.items = this.items.filter((p) => p.id !== id);
    return true;
  }
}

export interface RigOptions {
  /** Mặt nạ của giao diện giả 127.0.0.1. /32 → mọi 127.0.0.x khác là "máy lạ"; /8 → mọi 127.x cùng mạng. */
  netmask?: string;
  settings?: Partial<PairingSettings>;
  limits?: Partial<ServerLimits>;
  net?: NetworkCategory;
  dir?: string;
  /** true: dùng cài đặt mặc định của sản phẩm (tắt). */
  productDefaults?: boolean;
}

export interface Call { headers?: Record<string, string | undefined>; body?: unknown; raw?: string; agent?: Agent | false; localAddress?: string }
export interface Resp { status: number; headers: Record<string, string | string[] | undefined>; text: string; json: Record<string, unknown>; peerFp: string }

export interface Rig {
  dir: string;
  clock: { t: number };
  core: PairingCore;
  ctrl: PairController;
  perms: Perms;
  settings: PairingSettings;
  ifaces: NetIfaceEx[];
  netCalls: number;
  net: { value: NetworkCategory };
  port(): number;
  /** Mở phiên ghép (qua controller, như nút trên island) và trả mã hiện trên island. */
  openPairing(): Promise<string>;
  call(method: string, path: string, c?: Call): Promise<Resp>;
  /** Ghép một thiết bị qua HTTPS thật. */
  pairDevice(name?: string, c?: Call): Promise<{ id: string; secret: string }>;
  auth(d: { id: string; secret: string }): Record<string, string>;
  nonce(d: { id: string; secret: string }, permId: number): Promise<string>;
  logs(): PairingLogEntry[];
  rawLogFile(): string;
  rawDevicesFile(): string;
  stop(): Promise<void>;
}

export async function makeRig(o: RigOptions = {}): Promise<Rig> {
  const dir = o.dir ?? mkdtempSync(join(tmpdir(), "ai-secpair-"));
  const clock = { t: Date.now() };
  const store = createFilePairingStore({ dir });
  const core = createPairingCore({ store, randomBytes: systemRandomBytes, now: () => clock.t, logKeepDays: () => 30 });
  const perms = new Perms();
  const settings: PairingSettings = o.productDefaults
    ? { ...DEFAULT_PAIRING_SETTINGS }
    : { ...DEFAULT_PAIRING_SETTINGS, enabled: true, iface: "127.0.0.1", ...o.settings };
  const ifaces: NetIfaceEx[] = [{ name: "Wi-Fi", address: "127.0.0.1", family: "IPv4", internal: false, likelyVirtual: false, netmask: o.netmask ?? "255.255.255.255" }];
  const net = { value: o.net ?? ("private" as NetworkCategory) };
  const rig = { netCalls: 0 };
  const ctrl = createPairController({
    core, perms, settings: () => settings, saveSettings: (p) => { Object.assign(settings, p); },
    files: fileSecretFiles(dir, { restrictAcl: false }),
    interfaces: () => ifaces,
    detectNetwork: async () => { rig.netCalls++; return net.value; },
    now: () => clock.t, port: 0, tickMs: 0, limits: { sweepMs: 30, ...o.limits },
  });
  const agent = new Agent({ keepAlive: true, rejectUnauthorized: false });

  const port = () => { const p = ctrl.server?.port; if (!p) throw new Error("máy chủ chưa nghe"); return p; };
  const call = (method: string, path: string, c: Call = {}) => new Promise<Resp>((resolve, reject) => {
    const headers: Record<string, string> = { host: `127.0.0.1:${port()}` };
    if (c.body !== undefined) headers["content-type"] = "application/json";
    for (const [k, v] of Object.entries(c.headers ?? {})) { if (v === undefined) delete headers[k]; else headers[k] = v; }
    const payload = c.raw ?? (c.body !== undefined ? JSON.stringify(c.body) : undefined);
    const req = request({
      host: "127.0.0.1", port: port(), method, path, headers, rejectUnauthorized: false,
      agent: c.agent === undefined ? (c.localAddress ? false : agent) : c.agent, ...(c.localAddress ? { localAddress: c.localAddress } : {}),
    }, (res) => {
      let text = "";
      const peerFp = (res.socket as TLSSocket | null)?.getPeerCertificate?.().fingerprint256 ?? "";
      res.setEncoding("utf8");
      res.on("data", (d) => (text += d));
      res.on("end", () => {
        let json: Record<string, unknown> = {};
        try { json = JSON.parse(text) as Record<string, unknown>; } catch { /* không phải JSON */ }
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json, peerFp });
      });
    });
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });

  const self: Rig = {
    dir, clock, core, ctrl, perms, settings, ifaces,
    get netCalls() { return rig.netCalls; }, net, port,
    async openPairing() {
      const r = await ctrl.startPairing();
      if (!r.ok) throw new Error("không mở được phiên ghép: " + r.reason);
      const code = r.status.code;
      if (!code) throw new Error("không có mã");
      return code;
    },
    call,
    async pairDevice(name = "Pixel", c = {}) {
      const code = await self.openPairing();
      const r = await call("POST", "/pair", { ...c, body: { code, name } });
      if (r.status !== 200) throw new Error("ghép thất bại " + r.status + " " + r.text);
      return { id: r.json.deviceId as string, secret: r.json.secret as string };
    },
    auth: (d) => ({ "x-device-id": d.id, authorization: `Bearer ${d.secret}` }),
    async nonce(d, permId) {
      const r = await call("POST", "/nonce", { headers: self.auth(d), body: { permId } });
      if (r.status !== 200) throw new Error("nonce " + r.status + " " + r.text);
      return r.json.nonce as string;
    },
    logs: () => core.readLog(1000),
    rawLogFile: () => { try { return readFileSync(join(dir, PHONE_LOG_FILE_NAME), "utf8"); } catch { return ""; } },
    rawDevicesFile: () => { try { return readFileSync(join(dir, DEVICES_FILE_NAME), "utf8"); } catch { return ""; } },
    async stop() {
      agent.destroy();
      await ctrl.dispose();
      if (!o.dir) rmSync(dir, { recursive: true, force: true });
    },
  };
  return self;
}

/** Chờ điều kiện đúng (thăm dò ngắn), ném lỗi khi quá hạn. */
export async function waitFor(cond: () => boolean, ms = 3000, what = "điều kiện"): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`quá hạn chờ ${what}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}
