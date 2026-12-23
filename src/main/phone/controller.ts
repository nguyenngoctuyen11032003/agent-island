/**
 * Điều khiển vòng đời kênh điện thoại: gắn lõi ghép đôi + TLS + mạng + máy chủ, và là chỗ `pair:*` nối vào.
 * Quy tắc mở cổng (Prompt 14.3): chỉ nghe khi đã bật + có TLS + có giao diện hợp lệ + (có thiết bị đã ghép HOẶC phiên ghép đang mở).
 *
 * Nhật ký: lõi (`createPairingCore`) tự ghi `pair-start`, `pair-ok`, `pair-fail`, `connect`, `revoke`, `lockout`, `reject`; server.ts chỉ ghi
 * thêm `decide` và các `reject`/`lockout` của tầng truyền tải (Host/Origin/nguồn ngoài/quá nhiều yêu cầu lỗi). Không ghi trùng loại lõi đã ghi.
 */
import type { NetIface, PairingCoreApi, PairingLogEntry, PairingSettings, PairStatus, PhoneDevice } from "../../core/m7-types";
import { PAIR_CHANNELS } from "../../core/m7-types";
import { cachedNetworkCategory, detectNetworkCategory, listInterfaces, resolveListenAddress, selectableInterfaces, shouldListen, type NetworkCategory, type ResolveFail } from "./net";
import { createPhoneServer, PhoneServerError, type PhonePerms, type PhoneServer, type ServerLimits } from "./server";
import { loadOrCreateTls, CERT_RENEW_BEFORE_DAYS, type SecretFiles, type TlsResult } from "./tls";

export const PORT_FILE = "phone-port.txt";

export interface PairControllerDeps {
  core: PairingCoreApi;
  perms: PhonePerms;
  /** Cài đặt hiện hành (fragment `pairing`). */
  settings: () => PairingSettings;
  /** Lưu thay đổi cài đặt ghép đôi; do người tích hợp nối vào `settings.ts`. */
  saveSettings: (patch: Partial<PairingSettings>) => void;
  /** Kho file trong DATA_DIR (khóa riêng TLS, cổng đã chọn): `fileSecretFiles(dataDir)`. */
  files: SecretFiles;
  interfaces?: () => NetIface[];
  detectNetwork?: (ifaceName: string) => Promise<NetworkCategory>;
  now?: () => number;
  limits?: Partial<ServerLimits>;
  /** Cố định cổng (0 = ngẫu nhiên, không lưu). Mặc định: cổng ổn định lưu trong `files` để điện thoại giữ được origin. */
  port?: number;
  /** Trạng thái đổi (để phát `pair:status` tới renderer). */
  onChange?: () => void;
  /** Chu kỳ rà soát (mã hết hạn, IP đổi…). 0 = tắt. Mặc định 5 s. */
  tickMs?: number;
  /** Tiêm để test. */
  loadTls?: typeof loadOrCreateTls;
}

export type PairFail = "disabled" | "no-iface" | "iface-invalid" | "no-tls" | "listen-failed";
export type StartResult = { ok: true; status: PairStatus } | { ok: false; reason: PairFail; status: PairStatus };

export interface PairController {
  status(): PairStatus;
  /** Áp dụng lại luật mở/đóng cổng. Tuần tự hóa: gọi nhiều lần an toàn. */
  refresh(): Promise<void>;
  startPairing(): Promise<StartResult>;
  cancelPairing(): Promise<PairStatus>;
  devices(): PhoneDevice[];
  rename(id: string, name: string): boolean;
  revoke(id: string): Promise<boolean>;
  revokeAll(): Promise<string[]>;
  interfaces(): NetIface[];
  setIface(choice: string): Promise<{ ok: true } | { ok: false; reason: ResolveFail }>;
  network(): Promise<{ category: NetworkCategory; public: boolean; iface: string }>;
  log(limit: number): PairingLogEntry[];
  logClear(): number;
  dispose(): Promise<void>;
  readonly server: PhoneServer | null;
}

/** Chu kỳ nhận diện lại loại mạng (người dùng có thể đổi Riêng↔Công cộng mà IP không đổi). Chỉ chạy khi cổng đang cần mở. */
export const NET_RECHECK_MS = 120_000;

/** Tạo chứng chỉ hỏng (đĩa đầy, tệp khóa bị giữ): chờ chừng này mới tự thử lại. Mỗi lần thử sinh khóa và gọi icacls, chặn luồng chính. */
export const TLS_RETRY_MS = 60_000;

const randomPort = () => 49152 + Math.floor(Math.random() * (65000 - 49152));

export function createPairController(deps: PairControllerDeps): PairController {
  const { core } = deps;
  const clock = deps.now ?? Date.now;
  const ifaces = deps.interfaces ?? (() => listInterfaces());
  const netCat = cachedNetworkCategory(deps.detectNetwork ?? ((n) => detectNetworkCategory(n)), 30_000, clock);
  const loadTls = deps.loadTls ?? loadOrCreateTls;

  let server: PhoneServer | null = null;
  let serverKey = "";
  let tls: TlsResult | null = null;
  let tlsFor = "";
  let tlsAt = 0;
  let tlsForce = false;
  let publicNet: boolean | undefined;
  let lastSig = "";
  let chain: Promise<void> = Promise.resolve();
  let timer: NodeJS.Timeout | undefined;
  let lastAddr = "";
  let lastNetAt = 0;

  const resolved = () => {
    const s = deps.settings();
    return s.enabled ? resolveListenAddress(s.iface, ifaces()) : ({ ok: false, reason: "none" } as const);
  };

  function stablePort(): number {
    if (deps.port !== undefined) return deps.port;
    const saved = Number((deps.files.read(PORT_FILE) ?? "").trim());
    if (Number.isInteger(saved) && saved >= 1024 && saved <= 65535) return saved;
    const p = randomPort();
    try { deps.files.write(PORT_FILE, String(p)); } catch { /* không lưu được: vẫn chạy với cổng này */ }
    return p;
  }

  function status(): PairStatus {
    const now = clock();
    const s = deps.settings();
    const ps = core.pairingState(now);
    const st: PairStatus = {
      enabled: s.enabled,
      listening: !!server?.listening,
      tlsOk: tls ? tls.ok : true, // chưa thử (tắt/chưa chọn giao diện) thì chưa có lỗi để báo
    };
    if (server?.listening && server.url) st.url = server.url;
    if (ps.code) { st.code = ps.code; if (ps.expiresAt !== undefined) st.codeExpiresAt = ps.expiresAt; }
    if (tls?.ok) st.certFingerprint = tls.fingerprint;
    if (publicNet !== undefined) st.publicNetwork = publicNet;
    if (ps.lockedUntil !== undefined) st.lockedUntil = ps.lockedUntil;
    if (!core.persisted()) st.devicesPersisted = false;
    return st;
  }

  function emitIfChanged() {
    const st = status();
    const sig = JSON.stringify(st);
    if (sig === lastSig) return;
    lastSig = sig;
    try { deps.onChange?.(); } catch { /* không quan trọng */ }
  }

  async function stopServer() {
    const s = server;
    server = null;
    serverKey = "";
    if (s) await s.stop();
  }

  async function doRefresh() {
    const now = clock();
    try { core.prune(now); } catch { /* không quan trọng */ }
    const s = deps.settings();
    const r = resolved();

    if (s.enabled && r.ok) {
      // Nạp/tạo chứng chỉ khi chưa có, IP đổi, hoặc sắp hết hạn (điện thoại sẽ cảnh báo lại khi chứng chỉ đổi).
      const stale = !tls || tlsFor !== r.address || (tls.ok
        ? tls.notAfter - now < CERT_RENEW_BEFORE_DAYS * 86_400_000
        : tlsForce || now - tlsAt >= TLS_RETRY_MS || now < tlsAt);
      if (stale) { tls = loadTls({ files: deps.files, ip: r.address, now }); tlsFor = r.address; tlsAt = now; }
      tlsForce = false;
      if (r.address !== lastAddr) { lastAddr = r.address; lastNetAt = 0; }
    } else {
      lastAddr = "";
      lastNetAt = 0; // tắt/mất giao diện: lần bật sau nhận diện lại từ đầu
    }

    const pairedDevices = core.listDevices().filter((d) => !d.revoked).length;
    const pairingOpen = !!core.pairingState(now).code;
    const want = shouldListen({ enabled: s.enabled, tlsOk: !!tls?.ok, addressOk: r.ok, pairedDevices, pairingOpen });
    const key = r.ok && tls?.ok ? `${r.address}|${tls.fingerprint}` : "";

    // Cảnh báo mạng Công cộng phải đúng LÚC NÀY: nhận diện khi vừa chọn giao diện, rồi nhận diện lại định kỳ khi cổng đang cần mở
    // (người dùng có thể đổi Riêng ↔ Công cộng mà IP không đổi). Tắt tính năng thì không chạy lệnh nào.
    if (s.enabled && r.ok && (lastNetAt === 0 || (want && (now - lastNetAt >= NET_RECHECK_MS || now < lastNetAt)))) {
      lastNetAt = now;
      void netCat(r.iface.name).then((c) => { publicNet = c === "public" ? true : c === "unknown" ? undefined : false; emitIfChanged(); }).catch(() => {});
    }

    if (server && (!want || serverKey !== key || !server.listening)) await stopServer();
    if (!server && want && r.ok && tls?.ok) {
      for (let attempt = 0; attempt < 5 && !server; attempt++) {
        const port = stablePort();
        const srv = createPhoneServer({
          core, perms: deps.perms, settings: deps.settings, tls: { key: tls.key, cert: tls.cert, fingerprint: tls.fingerprint }, address: r.address, port,
          now: deps.now, interfaces: ifaces, limits: deps.limits, onPaired: () => { void refresh(); },
        });
        try {
          await srv.start();
          server = srv;
          serverKey = key;
        } catch (e) {
          // Cổng bận: chọn cổng khác (và lưu) rồi thử lại; lỗi khác thì bỏ.
          const busy = e instanceof PhoneServerError && e.code === "listen-failed" && /EADDRINUSE|EACCES/.test(e.message);
          if (!busy || deps.port !== undefined) break;
          try { deps.files.write(PORT_FILE, String(randomPort())); } catch { /* bỏ qua */ }
        }
      }
    }
    emitIfChanged();
  }

  function refresh(): Promise<void> {
    chain = chain.then(doRefresh, doRefresh);
    return chain;
  }

  function precheck(): PairFail | null {
    const s = deps.settings();
    if (!s.enabled) return "disabled";
    if (!s.iface.trim()) return "no-iface";
    const r = resolved();
    if (!r.ok) return "iface-invalid";
    if (!tls?.ok) return "no-tls";
    return null;
  }

  if ((deps.tickMs ?? 5000) > 0) {
    timer = setInterval(() => { void refresh(); }, deps.tickMs ?? 5000);
    timer.unref();
  }

  const ctrl: PairController = {
    status,
    refresh,
    get server() { return server; },

    async startPairing() {
      tlsForce = true; // người dùng bấm: thử lại ngay dù vừa hỏng
      await refresh(); // dựng TLS (để biết có làm được không) trước khi mở phiên ghép
      const why = precheck();
      if (why) return { ok: false, reason: why, status: status() };
      const now = clock();
      core.startPairing(now);
      await refresh();
      if (!server?.listening) {
        core.cancelPairing();
        await refresh();
        return { ok: false, reason: "listen-failed", status: status() };
      }
      return { ok: true, status: status() };
    },

    async cancelPairing() {
      core.cancelPairing();
      await refresh();
      return status();
    },

    devices: () => core.listDevices(),
    rename: (id, name) => core.rename(id, name.slice(0, 40)),

    async revoke(id) {
      const ok = core.revoke(id);
      // Đóng NGAY mọi kết nối của thiết bị, rồi mới tính chuyện tắt cổng.
      server?.closeDevices([id]);
      await refresh();
      return ok;
    },

    async revokeAll() {
      const ids = core.revokeAll();
      server?.closeDevices(ids);
      await refresh();
      return ids;
    },

    interfaces: () => selectableInterfaces(ifaces()),

    async setIface(choice) {
      const r = resolveListenAddress(choice, ifaces());
      if (!r.ok) return { ok: false, reason: r.reason };
      deps.saveSettings({ iface: choice.trim() });
      lastAddr = ""; // buộc nhận diện lại mạng Công cộng cho giao diện mới
      await refresh();
      return { ok: true };
    },

    async network() {
      const s = deps.settings();
      const r = resolveListenAddress(s.iface, ifaces());
      if (!r.ok) return { category: "unknown", public: false, iface: s.iface };
      const category = await netCat(r.iface.name);
      return { category, public: category === "public", iface: r.iface.name };
    },

    log: (limit) => core.readLog(Math.max(1, Math.min(1000, Math.floor(limit) || 100))),
    logClear: () => core.clearLog(),

    async dispose() {
      clearInterval(timer);
      await chain.catch(() => {});
      await stopServer();
    },
  };
  return ctrl;
}

// ---------------------------------------------------------------- kênh pair:*

export type PairChannel = (typeof PAIR_CHANNELS)[number];
const str = (v: unknown, key?: string): string | undefined => {
  if (typeof v === "string") return v;
  if (key && v && typeof v === "object" && typeof (v as Record<string, unknown>)[key] === "string") return (v as Record<string, string>)[key];
  return undefined;
};

/**
 * Bảng xử lý cho các kênh `pair:*` (đầu vào từ renderer được kiểm tra kiểu ở đây).
 * Người tích hợp: `for (const ch of PAIR_CHANNELS) ipcMain.handle(`pair:${ch}`, (e, arg) => { assertSender(e); return handlers[ch](arg); })`.
 */
export function pairHandlers(c: PairController): Record<PairChannel, (arg?: unknown) => unknown> {
  return {
    status: () => c.status(),
    start: () => c.startPairing(),
    cancel: () => c.cancelPairing(),
    devices: () => c.devices(),
    rename: (a) => { const id = str(a, "id"), name = a && typeof a === "object" ? str((a as Record<string, unknown>).name) : undefined; return id && name?.trim() ? c.rename(id, name.trim()) : false; },
    revoke: (a) => { const id = str(a, "id"); return id ? c.revoke(id) : false; },
    revokeAll: () => c.revokeAll(),
    interfaces: () => c.interfaces(),
    setIface: (a) => { const v = str(a, "iface"); return v === undefined ? { ok: false, reason: "none" } : c.setIface(v); },
    network: () => c.network(),
    log: (a) => {
      const lim = typeof a === "number" ? a : a && typeof a === "object" ? (a as Record<string, unknown>).limit : undefined;
      return c.log(typeof lim === "number" ? lim : 100);
    },
    logClear: () => c.logClear(),
  };
}
