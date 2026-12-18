/** Bản giả của lõi ghép đôi (PairingCoreApi) và broker quyền + tiện ích gọi HTTPS thật, dùng chung cho tests/pair-net. */
import { randomBytes, createHash } from "node:crypto";
import { request, Agent } from "node:https";
import type { TLSSocket } from "node:tls";
import type { NetIface, NonceGrant, PairingCoreApi, PairingLogEntry, PairingSettings, PhoneDevice, RedeemResult } from "../../src/core/m7-types";
import { PAIR_LOCKOUT_MS, PAIR_MAX_FAILS, PAIRING_CODE_TTL_MS } from "../../src/core/m7-types";
import type { PermissionView } from "../../src/core/types";
import { createPhoneServer, type PhoneServer, type PhoneServerOptions, type ServerLimits } from "../../src/main/phone/server";
import { generateSelfSigned, certFingerprint } from "../../src/main/phone/tls";
import type { Listed } from "../../src/main/phone/view";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export class FakeCore implements PairingCoreApi {
  clock = 1_000_000;
  persisted(): boolean { return true; }
  code: string | undefined;
  expiresAt = 0;
  devices = new Map<string, { dev: PhoneDevice; hash: string }>();
  nonces = new Map<string, { dev: string; perm: number; exp: number }>();
  fails = new Map<string, { n: number; until?: number }>();
  logs: PairingLogEntry[] = [];
  /** true: mỗi (thiết bị, yêu cầu) chỉ giữ MỘT nonce còn hiệu lực (nonce mới thay nonce cũ). */
  singleNonce = false;
  seq = 0;

  startPairing(now: number) { this.code = "123456"; this.expiresAt = now + PAIRING_CODE_TTL_MS; return { code: this.code, expiresAt: this.expiresAt }; }
  cancelPairing() { this.code = undefined; }
  pairingState(now: number) {
    if (this.code && now >= this.expiresAt) this.code = undefined;
    return this.code ? { code: this.code, expiresAt: this.expiresAt } : {};
  }
  private fail(remote: string, now: number) {
    const f = this.fails.get(remote) ?? { n: 0 };
    f.n++;
    if (f.n >= PAIR_MAX_FAILS) { f.until = now + PAIR_LOCKOUT_MS; f.n = 0; }
    this.fails.set(remote, f);
  }
  redeem(code: string, remote: string, name: string | undefined, now: number): RedeemResult {
    const l = this.isLocked(remote, now);
    if (l.locked) return { ok: false, reason: "locked", lockedUntil: l.until };
    if (!this.pairingState(now).code) return { ok: false, reason: "no-pairing" };
    if (code !== this.code) { this.fail(remote, now); return { ok: false, reason: "bad-code" }; }
    this.code = undefined; // dùng một lần
    const id = `dev${++this.seq}`;
    const secret = randomBytes(24).toString("base64url");
    const dev: PhoneDevice = { id, name: name ?? `Điện thoại ${this.seq}`, pairedAt: now, lastSeenAt: now, keyFingerprint: sha(secret).slice(0, 16) };
    this.devices.set(id, { dev, hash: sha(secret) });
    return { ok: true, device: dev, secret };
  }
  authenticate(id: string, secret: string, remote: string, now: number) {
    const d = this.devices.get(id);
    if (!d || d.dev.revoked || d.hash !== sha(secret)) { this.fail(remote, now); return null; }
    d.dev.lastSeenAt = now;
    return d.dev;
  }
  issueNonce(dev: string, perm: number, now: number): NonceGrant {
    if (this.singleNonce) for (const [k, v] of this.nonces) if (v.dev === dev && v.perm === perm) this.nonces.delete(k);
    const nonce = randomBytes(12).toString("base64url");
    this.nonces.set(nonce, { dev, perm, exp: now + 20_000 });
    return { nonce, expiresAt: now + 20_000 };
  }
  consumeNonce(dev: string, perm: number, nonce: string, now: number) {
    const v = this.nonces.get(nonce);
    if (!v) return false;
    this.nonces.delete(nonce);
    return v.dev === dev && v.perm === perm && v.exp > now && !this.devices.get(dev)?.dev.revoked;
  }
  listDevices() { return [...this.devices.values()].map((d) => d.dev); }
  rename(id: string, name: string) { const d = this.devices.get(id); if (!d) return false; d.dev.name = name; return true; }
  revoke(id: string) {
    const d = this.devices.get(id);
    if (!d || d.dev.revoked) return false;
    d.dev.revoked = true;
    for (const [k, v] of this.nonces) if (v.dev === id) this.nonces.delete(k);
    return true;
  }
  revokeAll() { return [...this.devices.keys()].filter((id) => this.revoke(id)); }
  isLocked(remote: string, now: number) {
    const f = this.fails.get(remote);
    return f?.until && f.until > now ? { locked: true, until: f.until } : { locked: false };
  }
  log(e: PairingLogEntry) { this.logs.push(e); }
  readLog(limit: number) { return this.logs.slice(-limit); }
  clearLog() { const n = this.logs.length; this.logs = []; return n; }
  prune() { /* không cần */ }

  /** Tiện ích test: ghép nhanh một thiết bị. */
  pairNow(name = "Test") {
    this.startPairing(this.clock);
    const r = this.redeem("123456", "127.0.0.1", name, this.clock);
    if (!r.ok) throw new Error("pairNow");
    return { id: r.device.id, secret: r.secret };
  }
}

export const perm = (o: Partial<PermissionView> & { expiresAt?: number } = {}): Listed => ({ id: 1, sessionId: "s", tool: "Bash", target: "npm test", detail: "npm test", danger: false, createdAt: 0, ...o });

export class FakePerms {
  items: Listed[] = [perm()];
  decided: Array<[number, string, unknown]> = [];
  list() { return this.items; }
  decide(id: number, d: "allow" | "deny", opts?: { by: "phone" }) {
    if (!this.items.some((p) => p.id === id)) return false;
    this.decided.push([id, d, opts]);
    this.items = this.items.filter((p) => p.id !== id);
    return true;
  }
}

export const LOOPBACK: NetIface[] = [{ name: "Loopback", address: "127.0.0.1", family: "IPv4", internal: true, likelyVirtual: true }];

export interface Harness {
  core: FakeCore; perms: FakePerms; settings: PairingSettings; server: PhoneServer; port: number; fingerprint: string; agent: Agent;
  call(method: string, path: string, o?: CallOpts): Promise<Resp>;
  auth(dev: { id: string; secret: string }): Record<string, string>;
  stop(): Promise<void>;
}
export interface CallOpts { headers?: Record<string, string | undefined>; body?: unknown; raw?: string | Buffer; agent?: Agent | false }
export interface Resp { status: number; headers: Record<string, string | string[] | undefined>; text: string; json: Record<string, unknown>; peerFingerprint: string }

export async function startHarness(o: { settings?: Partial<PairingSettings>; limits?: Partial<ServerLimits>; singleNonce?: boolean; tls?: PhoneServerOptions["tls"] | "default"; now?: () => number } = {}): Promise<Harness> {
  const core = new FakeCore();
  core.singleNonce = !!o.singleNonce;
  const perms = new FakePerms();
  const settings: PairingSettings = { enabled: true, iface: "127.0.0.1", allowDanger: false, logKeepDays: 30, ...o.settings };
  const g = generateSelfSigned({ ip: "127.0.0.1" });
  const fingerprint = certFingerprint(g.certPem);
  const tls = o.tls === "default" || o.tls === undefined ? { key: g.keyPem, cert: g.certPem, fingerprint } : o.tls;
  const server = createPhoneServer({
    core, perms, settings: () => settings, tls, address: "127.0.0.1", port: 0, interfaces: () => LOOPBACK,
    now: o.now ?? (() => core.clock), limits: { sweepMs: 40, ...o.limits },
  });
  const info = await server.start();
  const agent = new Agent({ keepAlive: true, rejectUnauthorized: false });
  const h: Harness = {
    core, perms, settings, server, port: info.port, fingerprint, agent,
    auth: (d) => ({ "x-device-id": d.id, authorization: `Bearer ${d.secret}` }),
    call: (method, path, c = {}) => new Promise<Resp>((resolve, reject) => {
      const headers: Record<string, string> = { host: `127.0.0.1:${info.port}` };
      if (c.body !== undefined) headers["content-type"] = "application/json";
      for (const [k, v] of Object.entries(c.headers ?? {})) { if (v === undefined) delete headers[k]; else headers[k] = v; }
      const payload = c.raw ?? (c.body !== undefined ? JSON.stringify(c.body) : undefined);
      const req = request({ host: "127.0.0.1", port: info.port, method, path, headers, rejectUnauthorized: false, agent: c.agent === undefined ? agent : c.agent }, (res) => {
        let text = "";
        const peerFingerprint = (res.socket as TLSSocket | null)?.getPeerCertificate?.().fingerprint256 ?? "";
        res.setEncoding("utf8");
        res.on("data", (d) => (text += d));
        res.on("end", () => {
          let json: Record<string, unknown> = {};
          try { json = JSON.parse(text) as Record<string, unknown>; } catch { /* không phải JSON */ }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text, json, peerFingerprint });
        });
      });
      req.on("error", reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    }),
    stop: async () => { agent.destroy(); await server.stop(); },
  };
  return h;
}
