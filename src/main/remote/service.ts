// Dịch vụ môi trường từ xa (10.4): nối kho token, phát hiện chế độ mạng WSL2, quản lý listener thứ hai (WSL NAT) và sinh kịch bản cài.
// Không import electron. Người tích hợp nối vào index.ts/features/remote.ts (xem NOTES/agents-remote.md).
import { readFileSync, statSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";
import type { RemoteEnv, RemoteKind } from "../../core/agent-types";
import {
  isRemoteKind, listenCandidates, parseWslConfig, pickListenAddress, resolveWslMode,
  type CreateResult, type ListenCandidate, type ListenerStatus, type NetIfaces, type RemoteStatus, type ScriptResultDto, type WslConfigInfo, type WslModeResolution, type WslModeSetting, type WslNetworking,
} from "../../core/remote-env";
import { startRemoteServer, type ServerHandlers, type ServerOptions } from "../server";
import { EnvStoreError, type EnvStore } from "./env-store";
import { buildSetupScript } from "./script";

export interface RemoteSettings { enabled: boolean; wslMode: WslModeSetting }

export interface RemoteServiceDeps {
  store: EnvStore;
  /** Nội dung hook/hook.js để nhúng vào kịch bản (người tích hợp: readFileSync(hookJsSource(), "utf8")). */
  hookSource: () => string;
  /** settings.features.agents.remote hiện tại. */
  settings: () => RemoteSettings;
  /** Cổng island (settings.port). */
  port: () => number;
  /** Nội dung %UserProfile%\.wslconfig hoặc null. Mặc định đọc thật (chỉ đọc). */
  readWslConfig?: () => string | null;
  interfaces?: () => NetIfaces;
  /** Cần cho `sync()` (listener thứ hai). Vắng => sync() không mở gì. */
  handlers?: ServerHandlers;
  /** Tùy chọn giới hạn truyền cho listener thứ hai. */
  serverOptions?: Omit<ServerOptions, "verifyEnv">;
  startRemote?: typeof startRemoteServer;
  log?: (msg: string) => void;
}

export type { CreateResult, ListenerStatus, RemoteStatus, ScriptResultDto } from "../../core/remote-env";

export interface RemoteService {
  status(): RemoteStatus;
  list(): RemoteEnv[];
  create(args: { kind: unknown; label?: unknown }): CreateResult;
  revoke(id: unknown): boolean;
  /** Kịch bản cho môi trường đã có (token vắng => kịch bản hỏi token lúc chạy), hoặc tạo mới nếu có kind (tương đương create). */
  setupScript(args: { envId?: unknown; kind?: unknown; label?: unknown; token?: unknown }): ScriptResultDto | CreateResult;
  /** Dùng làm `ServerOptions.verifyEnv`: tắt remote => null; thành công thì ghi lastSeen. */
  verifyEnv(envId: string, token: string): RemoteEnv | null;
  /** Đồng bộ listener thứ hai theo cài đặt/mạng hiện tại. Gọi khi cài đặt đổi và định kỳ (địa chỉ vEthernet đổi sau mỗi lần WSL khởi động). */
  sync(): Promise<ListenerStatus>;
  /** Gọi sync() định kỳ (unref). Trả hàm dừng. */
  startWatch(intervalMs?: number): () => void;
  stop(): Promise<void>;
}

/** Đọc .wslconfig (chỉ đọc, ≤ 64 KB). Không có/lỗi => null. */
export function readWslConfigFile(home = homedir()): string | null {
  try {
    const f = join(home, ".wslconfig");
    if (statSync(f).size > 65_536) return null;
    return readFileSync(f, "utf8");
  } catch { return null; }
}

const closeServer = (s: Server) => new Promise<void>((r) => { s.closeAllConnections?.(); s.close(() => r()); });

export function createRemoteService(deps: RemoteServiceDeps): RemoteService {
  const log = deps.log ?? (() => {});
  const readCfg = deps.readWslConfig ?? (() => readWslConfigFile());
  const ifaces = deps.interfaces ?? (() => networkInterfaces() as unknown as NetIfaces);
  const startRemote = deps.startRemote ?? startRemoteServer;

  const wslInfo = (): { raw: string | null; info: WslConfigInfo; res: WslModeResolution } => {
    let raw: string | null = null;
    try { raw = readCfg(); } catch { raw = null; }
    const info = parseWslConfig(raw);
    return { raw, info, res: resolveWslMode(deps.settings().wslMode, info) };
  };

  let listener: { server: Server; address: string; port: number; cidr: string; iface: string } | null = null;
  let lastStatus: ListenerStatus = { state: "off", reason: "disabled" };
  let chain: Promise<unknown> = Promise.resolve();

  const desired = (): { want: ListenCandidate | null; status: ListenerStatus } => {
    const s = deps.settings();
    if (!s.enabled) return { want: null, status: { state: "off", reason: "disabled" } };
    const { res } = wslInfo();
    if (res.mode === "unsupported") return { want: null, status: { state: "off", reason: "unsupported-mode" } };
    if (res.mode === "mirrored") return { want: null, status: { state: "off", reason: "not-needed" } };
    const c = pickListenAddress(ifaces());
    if (!c) return { want: null, status: { state: "unavailable", reason: "no-address" } };
    return { want: c, status: { state: "listening", address: c.address, port: deps.port(), iface: c.iface, cidr: c.cidr } };
  };

  async function doSync(): Promise<ListenerStatus> {
    const { want, status } = desired();
    const port = deps.port();
    if (listener && (!want || listener.address !== want.address || listener.port !== port || listener.cidr !== want.cidr)) {
      const old = listener;
      listener = null;
      await closeServer(old.server).catch(() => {});
    }
    if (!want) { lastStatus = status; return lastStatus; }
    if (listener) { lastStatus = status; return lastStatus; }
    if (!deps.handlers) { lastStatus = { state: "unavailable", reason: "error", error: "no-handlers" }; return lastStatus; }
    try {
      const server = await startRemote({ ...deps.serverOptions, host: want.address, port, cidr: want.cidr, verifyEnv: (id, tok) => service.verifyEnv(id, tok) }, deps.handlers);
      server.on("error", (e) => log(`remote listener: ${(e as Error).message}`));
      listener = { server, address: want.address, port, cidr: want.cidr, iface: want.iface };
      lastStatus = status;
    } catch (e) {
      lastStatus = { state: "unavailable", reason: "error", error: String((e as NodeJS.ErrnoException).code ?? (e as Error).message).slice(0, 80) };
      log(`remote listener không mở được: ${lastStatus.error}`);
    }
    return lastStatus;
  }

  const kindOf = (v: unknown): RemoteKind | null => (isRemoteKind(v) ? v : null);

  /** Dựng kịch bản cho env + token (token có thể vắng). Ném lỗi nếu chế độ WSL không hỗ trợ. */
  function render(env: RemoteEnv, token: string | undefined) {
    const { res } = wslInfo();
    const wslMode = res.mode === "nat" ? "nat" : "mirrored";
    const cand = res.mode === "nat" ? pickListenAddress(ifaces()) : null;
    return buildSetupScript({ kind: env.kind, label: env.label, envId: env.id, token, hookSource: deps.hookSource(), port: deps.port(), wslMode, natAddress: cand?.address });
  }

  const service: RemoteService = {
    status() {
      const { raw, info, res } = wslInfo();
      const envs = deps.store.list();
      const seen = envs.reduce<number | undefined>((m, e) => (e.lastSeenAt !== undefined && (m === undefined || e.lastSeenAt > m) ? e.lastSeenAt : m), undefined);
      const candidates = listenCandidates(ifaces());
      const l: ListenerStatus = listener
        ? { state: "listening", address: listener.address, port: listener.port, iface: listener.iface, cidr: listener.cidr }
        : lastStatus.state === "listening" ? desired().status : lastStatus;
      const cand = res.mode === "nat" ? pickListenAddress(ifaces()) : null;
      const st: RemoteStatus = {
        enabled: deps.settings().enabled,
        port: deps.port(),
        wsl: { setting: deps.settings().wslMode, detected: info.networkingMode, declared: info.declared, mode: res.mode, source: res.source, mismatch: res.mismatch, configFound: raw !== null },
        listener: l,
        candidates,
        envs: { total: envs.length, active: envs.filter((e) => !e.revoked).length, revoked: envs.filter((e) => e.revoked).length, lastSeenAt: seen },
      };
      if (cand) st.firewallCommand = `New-NetFirewallRule -DisplayName "Agent Island (WSL)" -Direction Inbound -Action Allow -Protocol TCP -LocalPort ${deps.port()} -LocalAddress ${cand.address} -RemoteAddress LocalSubnet`;
      return st;
    },
    list: () => deps.store.list(),
    create(args) {
      const kind = kindOf(args?.kind);
      if (!kind) return { ok: false, error: "kind" };
      // Kiểm trước khi tạo để không để lại môi trường mồ côi.
      if (kind === "wsl" && wslInfo().res.mode === "unsupported") return { ok: false, error: "wsl-unsupported" };
      try {
        const { env, token } = deps.store.create(kind, typeof args.label === "string" ? args.label : undefined);
        const r = render(env, token);
        return { ok: true, env, token, script: r.script, host: r.host, sshCommand: r.sshCommand, firewallCommand: r.firewallCommand };
      } catch (e) {
        if (e instanceof EnvStoreError) return { ok: false, error: e.code === "limit" ? "limit" : "kind" };
        return { ok: false, error: "internal" };
      }
    },
    revoke(id) { return typeof id === "string" && deps.store.revoke(id); },
    setupScript(args) {
      if (typeof args?.envId !== "string") return service.create({ kind: args?.kind, label: args?.label });
      const env = deps.store.get(args.envId);
      if (!env) return { ok: false, error: "notfound" };
      if (env.revoked) return { ok: false, error: "revoked" };
      let token: string | undefined;
      if (args.token !== undefined && args.token !== "") {
        // Token do người dùng dán lại: chỉ nhúng nếu đúng (không nhúng thứ sai/lạ vào kịch bản).
        if (typeof args.token !== "string" || !deps.store.verify(env.id, args.token)) return { ok: false, error: "bad-token" };
        token = args.token;
      }
      if (env.kind === "wsl" && wslInfo().res.mode === "unsupported") return { ok: false, error: "wsl-unsupported" };
      try {
        const r = render(env, token);
        return { ok: true, env, script: r.script, host: r.host, sshCommand: r.sshCommand, firewallCommand: r.firewallCommand };
      } catch { return { ok: false, error: "internal" }; }
    },
    verifyEnv(envId, token) {
      if (!deps.settings().enabled) return null;
      const env = deps.store.verify(envId, token);
      if (env) deps.store.touch(env.id);
      return env;
    },
    sync() {
      const p = chain.then(doSync, doSync);
      chain = p.catch(() => {});
      return p;
    },
    startWatch(intervalMs = 30_000) {
      const t = setInterval(() => { void service.sync(); }, intervalMs);
      t.unref?.();
      return () => clearInterval(t);
    },
    async stop() {
      deps.store.flush();
      await chain.catch(() => {});
      if (listener) { const l = listener; listener = null; await closeServer(l.server).catch(() => {}); }
      lastStatus = { state: "off", reason: "disabled" };
    },
  };
  return service;
}
