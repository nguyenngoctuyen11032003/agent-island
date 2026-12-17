/**
 * Lõi bảo mật ghép đôi điện thoại (Prompt 14.3). Hiện thực `PairingCoreApi` (m7-types.ts).
 * "Thuần" nghĩa là KHÔNG có IO: lưu trữ, đồng hồ và nguồn ngẫu nhiên đều được tiêm vào (xem `PairingCoreOptions`).
 * Không import `node:*` (tsconfig.renderer.json cũng biên dịch src/core): SHA-256 lấy từ `sha256Hex` (inbox-normalize.ts, có test so với node:crypto);
 * so sánh hằng-thời-gian viết tay trên chuỗi hex cùng độ dài (`ctEqual`); nguồn ngẫu nhiên do bên ngoài tiêm vào (production: `systemRandomBytes` ở src/main/phone/store.ts).
 *
 * Bất biến chính (có test):
 *  - mã ghép 6 chữ số, dùng một lần, sống PAIRING_CODE_TTL_MS, chỉ một mã hoạt động; chỉ nằm trong bộ nhớ, không bao giờ ra đĩa/log;
 *  - bí mật thiết bị 32 byte ngẫu nhiên, trả đúng một lần; phía máy chỉ lưu băm SHA-256 (+ dấu vân tay);
 *  - mọi so sánh bí mật/mã/nonce là so sánh hằng-thời-gian trên băm cùng độ dài;
 *  - nonce gắn (thiết bị, permId), sống NONCE_TTL_MS, dùng một lần, bộ nhớ bị chặn;
 *  - đếm sai theo nguồn → khóa tạm; thu hồi có hiệu lực ngay.
 * Mô hình đe dọa và các quyết định thiết kế: NOTES/pairing-core.md.
 */
import { sha256Hex } from "./inbox-normalize";
import {
  PAIR_LOCKOUT_MS,
  PAIR_MAX_FAILS,
  PAIRING_CODE_TTL_MS,
  type NonceGrant,
  type PairingCoreApi,
  type PairingLogEntry,
  type PairingLogKind,
  type PhoneDevice,
  type RedeemResult,
} from "./m7-types";
import { redact } from "./redact";

// ---------------------------------------------------------------- hằng số

/** Hạn của nonce duyệt quyền. */
export const NONCE_TTL_MS = 30_000;
/**
 * Đồng hồ máy bị chỉnh LÙI quá chừng này so với lúc cấp mã/nonce thì mã/nonce coi như hết hạn (nếu không, chỉnh lùi đồng hồ
 * một giờ sẽ kéo dài hạn của nonce thêm một giờ). Dung sai nhỏ để NTP hiệu chỉnh vài trăm ms không làm hỏng yêu cầu hợp lệ.
 */
export const CLOCK_BACK_TOLERANCE_MS = 2_000;
/** Số thiết bị đã ghép tối đa. */
export const MAX_PAIRED_DEVICES = 8;
/** Cửa sổ đếm lần sai theo nguồn. */
export const FAIL_WINDOW_MS = 10 * 60_000;
/** Số lần đoán sai tối đa cho MỘT mã (mọi nguồn cộng lại); quá thì mã bị hủy. Chặn tấn công phân tán nhiều nguồn. */
export const MAX_WRONG_PER_CODE = 10;
/** Sau khi hết hạn, mã cũ còn được nhớ (băm) chừng này lâu để báo "hết hạn" đúng cho người gõ đúng mã nhưng trễ. */
export const EXPIRED_CODE_MEMORY_MS = 10 * 60_000;
/** Trần bộ nhớ: nonce tổng, nonce mỗi thiết bị, số nguồn được theo dõi. */
export const MAX_NONCES = 256;
export const MAX_NONCES_PER_DEVICE = 16;
export const MAX_TRACKED_REMOTES = 256;
/** Độ dài tên thiết bị tối đa (ký tự Unicode). */
export const MAX_DEVICE_NAME = 40;
/** Chỉ ghi lại `lastSeenAt` ra đĩa nếu đã cách lần ghi trước chừng này (tránh ghi đĩa mỗi yêu cầu). */
const LASTSEEN_PERSIST_MS = 60_000;
/** Nhật ký "connect" chỉ ghi khi thiết bị im lặng quá chừng này (đầu một phiên mới). */
const CONNECT_LOG_GAP_MS = 5 * 60_000;
const DEFAULT_LOG_KEEP_DAYS = 30;
const MAX_LOG_ENTRIES = 2000;
const MAX_DETAIL = 200;

const LOG_KINDS: readonly PairingLogKind[] = ["pair-start", "pair-ok", "pair-fail", "connect", "decide", "revoke", "lockout", "reject"];

// ---------------------------------------------------------------- cổng

/** Thiết bị khi lưu: chỉ BĂM của bí mật (không bao giờ bí mật gốc). */
export interface StoredPhoneDevice {
  id: string;
  name: string;
  pairedAt: number;
  lastSeenAt: number;
  keyFingerprint: string;
  /** SHA-256 (hex 64 ký tự) của bí mật thiết bị, có tiền tố tách miền. */
  secretHash: string;
}

/** Cổng lưu trữ. Hiện thực thật: src/main/phone/store.ts. Mọi hàm đọc KHÔNG được ném (hỏng/thiếu → rỗng). */
export interface PairingStorePort {
  loadDevices(): StoredPhoneDevice[];
  /** Có thể ném (đĩa đầy…); lõi bắt lỗi và thử lại ở `prune`. */
  saveDevices(devices: StoredPhoneDevice[]): void;
  appendLog(e: PairingLogEntry): void;
  /** Mới nhất TRƯỚC. */
  readLog(limit: number): PairingLogEntry[];
  /** Trả số dòng đã xóa. */
  clearLog(): number;
  /** Xóa dòng cũ hơn `olderThan` (ms) và giữ tối đa `maxEntries` dòng mới nhất. */
  pruneLog(olderThan: number, maxEntries: number): void;
}

export interface PairingCoreOptions {
  store: PairingStorePort;
  /** Nguồn ngẫu nhiên mật mã (production: `crypto.randomBytes`). Test tiêm PRNG hạt giống cố định. */
  randomBytes: (n: number) => Uint8Array;
  /** Đồng hồ cho các hàm API không nhận `now` (log, thu hồi). Mặc định `Date.now`. */
  now?: () => number;
  /** Số ngày giữ nhật ký (PairingSettings.logKeepDays); đọc mỗi lần `prune`. */
  logKeepDays?: () => number;
  maxDevices?: number;
}

export type PairingErrorCode = "device-limit" | "bad-random";
export class PairingError extends Error {
  constructor(public readonly code: PairingErrorCode, message?: string) {
    super(message ?? code);
    this.name = "PairingError";
  }
}

/** `PairingCoreApi` + hai hàm phụ để giao diện tránh gọi `startPairing` khi đã đầy. */
export interface PairingCore extends PairingCoreApi {
  readonly deviceLimit: number;
  /** Còn chỗ ghép thêm thiết bị không? Nếu không, `startPairing` ném `PairingError("device-limit")`. */
  canPair(): boolean;
}

// ---------------------------------------------------------------- tiện ích thuần (xuất để test)

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** base64url không đệm. */
function b64url(b: Uint8Array): string {
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]!;
    if (i + 1 < b.length) out += B64[(n >> 6) & 63]!;
    if (i + 2 < b.length) out += B64[n & 63]!;
  }
  return out;
}
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
/** So sánh hằng-thời-gian hai chuỗi hex (băm cùng độ dài): không thoát sớm theo vị trí khác biệt. */
export function ctEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** Băm bí mật thiết bị (hex). Có tiền tố tách miền; bí mật 256-bit nên SHA-256 một vòng là đủ (không cần KDF chậm). */
export function hashSecret(secret: string): string {
  return sha256Hex("agent-island/pair/v1/secret\0" + secret);
}
/** Dấu vân tay hiển thị cho người dùng: 20 hex đầu của băm-của-băm, chia nhóm 4. Không suy ngược được bí mật. */
export function fingerprintOf(secretHash: string): string {
  return sha256Hex("agent-island/pair/v1/fp\0" + secretHash).slice(0, 20).match(/.{4}/g)!.join("-");
}
const eqDigest = ctEqual;
const codeDigest = (code: string) => sha256Hex("agent-island/pair/v1/code\0" + code);
const nonceDigest = (nonce: string) => sha256Hex("agent-island/pair/v1/nonce\0" + nonce);
const DUMMY_SECRET_HASH = hashSecret("không-có-thiết-bị");
const DUMMY_DIGEST = sha256Hex("agent-island/pair/v1/dummy");

/** Tên thiết bị: bỏ ký tự điều khiển/định dạng/bidi, bỏ `< > & " ' \``, gộp khoảng trắng, cắt ≤ 40 ký tự (không cắt đôi cặp thay thế). */
export function sanitizeDeviceName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const cleaned = raw
    .slice(0, 400)
    .replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g, " ")
    .replace(/[<>&"'`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return Array.from(cleaned).slice(0, MAX_DEVICE_NAME).join("").trim();
}

/** Chuẩn hóa địa chỉ nguồn làm khóa đếm: bỏ `::ffff:`, vùng `%`, IPv6 gộp theo /64 (một máy có cả dải địa chỉ, không để xoay vòng né khóa). */
export function normalizeRemote(raw: unknown): string {
  if (typeof raw !== "string") return "unknown";
  let s = raw.trim().toLowerCase().slice(0, 64).replace(/^\[|\]$/g, "");
  s = s.replace(/%.*$/, "");
  if (!s) return "unknown";
  if (/^v6:[0-9a-f:]+$/.test(s)) return s; // đã chuẩn hóa (idempotent)
  if (s.startsWith("::ffff:") && s.includes(".")) return s.slice(7);
  if (!s.includes(":")) return s.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  const parts = s.split("::");
  if (parts.length > 2) return "v6:" + s.replace(/[^0-9a-f:]/g, "");
  const left = parts[0] ? parts[0].split(":") : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  const ok = (g: string) => /^[0-9a-f]{1,4}$/.test(g);
  if ((parts.length === 2 ? missing < 1 : missing !== 0) || ![...left, ...right].every(ok)) return "v6:" + s.replace(/[^0-9a-f:]/g, "");
  const full = [...left, ...Array(parts.length === 2 ? missing : 0).fill("0"), ...right].map((g) => g.padStart(4, "0"));
  return "v6:" + full.slice(0, 4).join(":");
}

const controlChars = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const clip = (s: string, n: number) => Array.from(s).slice(0, n).join("");

// ---------------------------------------------------------------- lõi

interface CodeState { code: string; digest: string; startedAt: number; expiresAt: number; wrong: number }
interface ExpiredCode { digest: string; until: number }
interface FailState { fails: number[]; lockedUntil: number; last: number }
interface NonceRec { deviceId: string; digest: string; issuedAt: number; expiresAt: number }

export function createPairingCore(opts: PairingCoreOptions): PairingCore {
  const { store } = opts;
  const clock = opts.now ?? (() => Date.now());
  const keepDays = opts.logKeepDays ?? (() => DEFAULT_LOG_KEEP_DAYS);
  const maxDevices = Math.max(1, Math.floor(opts.maxDevices ?? MAX_PAIRED_DEVICES));

  const rnd = (n: number): Uint8Array => {
    const b = opts.randomBytes(n);
    if (!b || b.length !== n) throw new PairingError("bad-random", "nguồn ngẫu nhiên trả sai độ dài");
    return Uint8Array.from(b);
  };
  /** Số nguyên đều trong [0, max): lấy mẫu loại bỏ (không lệch modulo). */
  const randomBelow = (max: number): number => {
    const range = 0x1_0000_0000;
    const limit = range - (range % max);
    for (let i = 0; i < 64; i++) {
      const v = new DataView(rnd(4).buffer).getUint32(0);
      if (v < limit) return v % max;
    }
    throw new PairingError("bad-random", "nguồn ngẫu nhiên không đều");
  };

  // ---- thiết bị ------------------------------------------------------------
  const devices = new Map<string, StoredPhoneDevice>();
  let dirty = false;
  let lastPersistAt = 0;

  const validStored = (d: unknown): d is StoredPhoneDevice => {
    if (!d || typeof d !== "object") return false;
    const x = d as Record<string, unknown>;
    return (
      typeof x.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x.id) &&
      typeof x.name === "string" &&
      Number.isFinite(x.pairedAt) && Number.isFinite(x.lastSeenAt) &&
      typeof x.keyFingerprint === "string" &&
      typeof x.secretHash === "string" && /^[0-9a-f]{64}$/.test(x.secretHash)
    );
  };
  try {
    for (const d of store.loadDevices() ?? []) {
      if (!validStored(d) || devices.has(d.id)) continue;
      devices.set(d.id, { id: d.id, name: sanitizeDeviceName(d.name) || "Điện thoại", pairedAt: d.pairedAt, lastSeenAt: d.lastSeenAt, keyFingerprint: d.keyFingerprint.slice(0, 64), secretHash: d.secretHash });
    }
  } catch { /* store hỏng/thiếu: bắt đầu rỗng (an toàn: không ai xác thực được) */ }

  const pub = (d: StoredPhoneDevice): PhoneDevice => ({ id: d.id, name: d.name, pairedAt: d.pairedAt, lastSeenAt: d.lastSeenAt, keyFingerprint: d.keyFingerprint });

  const persist = (now: number): void => {
    try {
      store.saveDevices([...devices.values()].map((d) => ({ ...d })));
      dirty = false;
      lastPersistAt = now;
    } catch {
      // Bộ nhớ là nguồn sự thật; thử lại ở prune(). Lưu ý: nếu đây là lần thu hồi và máy tắt trước khi lưu được, thiết bị có thể sống lại (NOTES nêu rõ).
      dirty = true;
    }
  };

  const defaultName = (): string => {
    const used = new Set<number>();
    for (const d of devices.values()) {
      const m = /^Điện thoại (\d{1,4})$/.exec(d.name);
      if (m) used.add(Number(m[1]));
    }
    let n = 1;
    while (used.has(n)) n++;
    return `Điện thoại ${n}`;
  };

  // ---- nhật ký -------------------------------------------------------------
  /** Che mọi thứ trông như bí mật khỏi chuỗi chi tiết, kể cả mã đang hiển thị. */
  const scrub = (text: string): string => {
    let s = redact(String(text).replace(controlChars, " "));
    for (const secret of [codeState?.code]) if (secret) s = s.split(secret).join("[đã che]");
    s = s.replace(/[A-Za-z0-9_\-+/=]{24,}/g, "[đã che]").replace(/(?<!\d)\d{6}(?!\d)/g, "[đã che]");
    return clip(s, MAX_DETAIL);
  };
  const emit = (kind: PairingLogKind, at: number, f: Omit<PairingLogEntry, "at" | "kind"> = {}): void => {
    try {
      const e: PairingLogEntry = { at, kind };
      if (f.deviceId) e.deviceId = f.deviceId.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
      if (f.deviceName) e.deviceName = sanitizeDeviceName(f.deviceName);
      if (f.remote) e.remote = clip(String(f.remote).replace(controlChars, ""), 64);
      if (f.detail) e.detail = scrub(f.detail);
      store.appendLog(e);
    } catch { /* nhật ký lỗi không được làm hỏng luồng bảo mật */ }
  };

  // ---- mã ghép -------------------------------------------------------------
  let codeState: CodeState | null = null;
  let expiredCode: ExpiredCode | null = null;

  const expireIfDue = (now: number): void => {
    if (codeState && (now >= codeState.expiresAt || now < codeState.startedAt - CLOCK_BACK_TOLERANCE_MS)) {
      expiredCode = { digest: codeState.digest, until: now + EXPIRED_CODE_MEMORY_MS };
      codeState = null;
    }
    if (expiredCode && now >= expiredCode.until) expiredCode = null;
  };

  const genCode = (): string => String(randomBelow(1_000_000)).padStart(6, "0");

  // ---- chống lạm dụng theo nguồn --------------------------------------------
  const fails = new Map<string, FailState>();

  const trimFails = (now: number): void => {
    for (const [k, v] of fails) {
      if (v.lockedUntil <= now && v.fails.every((t) => now - t >= FAIL_WINDOW_MS)) fails.delete(k);
    }
  };
  const lockInfo = (remote: string, now: number): { locked: boolean; until?: number } => {
    const e = fails.get(normalizeRemote(remote));
    return e && e.lockedUntil > now ? { locked: true, until: e.lockedUntil } : { locked: false };
  };
  /** Ghi một lần sai. Trả hạn khóa nếu lần này (hoặc trước đó) khóa nguồn. */
  const recordFail = (remoteRaw: string, now: number, why: string): number | undefined => {
    const key = normalizeRemote(remoteRaw);
    let e = fails.get(key);
    if (e && e.lockedUntil > now) return e.lockedUntil;
    if (!e) {
      if (fails.size >= MAX_TRACKED_REMOTES) {
        trimFails(now);
        if (fails.size >= MAX_TRACKED_REMOTES) {
          // Vẫn đầy: bỏ nguồn đang khóa/ghi sai lâu nhất mà KHÔNG đang khóa trước; nếu tất cả đang khóa thì bỏ cái cũ nhất.
          let victim: string | undefined;
          for (const [k, v] of fails) if (v.lockedUntil <= now && (victim === undefined || v.last < fails.get(victim)!.last)) victim = k;
          victim ??= fails.keys().next().value as string;
          fails.delete(victim);
        }
      }
      e = { fails: [], lockedUntil: 0, last: now };
      fails.set(key, e);
    }
    e.fails = e.fails.filter((t) => now - t < FAIL_WINDOW_MS);
    e.fails.push(now);
    e.last = now;
    if (e.fails.length >= PAIR_MAX_FAILS) {
      e.lockedUntil = now + PAIR_LOCKOUT_MS;
      e.fails = [];
      emit("lockout", now, { remote: key, detail: `khóa tạm ${Math.round(PAIR_LOCKOUT_MS / 1000)} giây sau ${PAIR_MAX_FAILS} lần sai (${why})` });
      return e.lockedUntil;
    }
    return undefined;
  };

  // ---- nonce ---------------------------------------------------------------
  const nonces = new Map<string, NonceRec>();
  const nonceKey = (deviceId: string, permId: number) => `${deviceId}\u0000${permId}`;
  const dropNonces = (deviceId: string): void => {
    for (const [k, v] of nonces) if (v.deviceId === deviceId) nonces.delete(k);
  };
  const pruneNonces = (now: number): void => {
    for (const [k, v] of nonces) if (now >= v.expiresAt || now < v.issuedAt - CLOCK_BACK_TOLERANCE_MS) nonces.delete(k);
  };

  // ---- API -----------------------------------------------------------------
  const canPair = () => devices.size < maxDevices;

  const api: PairingCore = {
    deviceLimit: maxDevices,
    canPair,

    startPairing(now) {
      if (!canPair()) throw new PairingError("device-limit", `đã ghép tối đa ${maxDevices} thiết bị`);
      const code = genCode();
      codeState = { code, digest: codeDigest(code), startedAt: now, expiresAt: now + PAIRING_CODE_TTL_MS, wrong: 0 };
      expiredCode = null; // mã thay mã: mã cũ không còn được nhận ra nữa
      emit("pair-start", now, { detail: "mở ghép đôi" });
      return { code, expiresAt: codeState.expiresAt };
    },

    cancelPairing() {
      codeState = null;
      expiredCode = null;
    },

    pairingState(now) {
      expireIfDue(now);
      let lockedUntil = 0;
      for (const v of fails.values()) if (v.lockedUntil > now && v.lockedUntil > lockedUntil) lockedUntil = v.lockedUntil;
      return {
        ...(codeState ? { code: codeState.code, expiresAt: codeState.expiresAt } : {}),
        ...(lockedUntil ? { lockedUntil } : {}),
      };
    },

    redeem(codeIn, remoteIn, deviceName, now): RedeemResult {
      const remote = normalizeRemote(remoteIn);
      const lk = lockInfo(remote, now);
      if (lk.locked) return { ok: false, reason: "locked", lockedUntil: lk.until };
      expireIfDue(now);

      const failWith = (reason: "expired" | "bad-code" | "no-pairing", detail: string): RedeemResult => {
        emit("pair-fail", now, { remote, detail });
        const until = recordFail(remote, now, "ghép đôi");
        return until ? { ok: false, reason: "locked", lockedUntil: until } : { ok: false, reason };
      };

      // Chuẩn hóa đầu vào: cho phép "123 456" / "123-456". Luôn băm + so sánh (kể cả khi không có mã) để thời gian không lộ trạng thái.
      const norm = typeof codeIn === "string" ? codeIn.replace(/[\s-]/g, "") : "";
      const wellFormed = /^\d{6}$/.test(norm);
      const given = wellFormed ? codeDigest(norm) : DUMMY_DIGEST;
      const eqActive = eqDigest(given, codeState ? codeState.digest : DUMMY_DIGEST);
      const matchActive = !!codeState && eqActive;
      const matchExpired = expiredCode ? eqDigest(given, expiredCode.digest) : false;

      if (!codeState) {
        // Chỉ báo "hết hạn" khi người gọi gõ ĐÚNG mã vừa hết hạn (không cho kẻ đoán biết gì thêm); còn lại là "bad-code"/"no-pairing".
        if (wellFormed && matchExpired) return failWith("expired", "mã đã hết hạn");
        return failWith(expiredCode ? "bad-code" : "no-pairing", expiredCode ? "mã sai" : "không có mã đang mở");
      }
      if (!wellFormed || !matchActive) {
        codeState.wrong++;
        if (codeState.wrong >= MAX_WRONG_PER_CODE) {
          codeState = null;
          expiredCode = null;
          emit("pair-fail", now, { remote, detail: `mã bị hủy sau ${MAX_WRONG_PER_CODE} lần đoán sai` });
        }
        return failWith("bad-code", "mã sai");
      }

      // Đúng mã. Mã dùng một lần: hủy NGAY, trước mọi bước có thể thất bại.
      codeState = null;
      expiredCode = null;
      if (!canPair()) {
        emit("reject", now, { remote, detail: "đã đủ số thiết bị tối đa" });
        return { ok: false, reason: "no-pairing" };
      }
      let id = "";
      do id = "dev_" + toHex(rnd(8)); while (devices.has(id));
      const secret = b64url(rnd(32));
      const secretHash = hashSecret(secret);
      const name = sanitizeDeviceName(deviceName) || defaultName();
      const dev: StoredPhoneDevice = { id, name, pairedAt: now, lastSeenAt: now, keyFingerprint: fingerprintOf(secretHash), secretHash };
      devices.set(id, dev);
      persist(now);
      emit("pair-ok", now, { deviceId: id, deviceName: name, remote, detail: `vân tay ${dev.keyFingerprint}${dirty ? "; chưa lưu được ra đĩa" : ""}` });
      return { ok: true, device: pub(dev), secret };
    },

    authenticate(deviceId, secret, remoteIn, now) {
      const remote = normalizeRemote(remoteIn);
      if (lockInfo(remote, now).locked) return null; // đang khóa: không đánh giá, không ghi thêm (tránh làm ngập nhật ký)
      const dev = typeof deviceId === "string" && deviceId.length <= 64 ? devices.get(deviceId) : undefined;
      const sOk = typeof secret === "string" && secret.length > 0 && secret.length <= 256;
      // Luôn băm và so sánh với một băm (thật hoặc giả) để không lộ "id có tồn tại không" qua thời gian.
      const eq = eqDigest(hashSecret(sOk ? secret : ""), dev ? dev.secretHash : DUMMY_SECRET_HASH);
      if (!dev || !sOk || !eq) {
        // Không phân biệt "id lạ", "đã thu hồi" và "sai bí mật" cho người gọi; nhật ký nội bộ cũng chỉ ghi chung.
        emit("reject", now, { remote, detail: "xác thực thất bại" });
        recordFail(remote, now, "xác thực");
        return null;
      }
      const gap = now - dev.lastSeenAt;
      dev.lastSeenAt = Math.max(dev.lastSeenAt, now);
      if (gap > CONNECT_LOG_GAP_MS) emit("connect", now, { deviceId: dev.id, deviceName: dev.name, remote });
      if (dirty || now - lastPersistAt >= LASTSEEN_PERSIST_MS) persist(now);
      return pub(dev);
    },

    issueNonce(deviceId, permId, now) {
      const grant = (nonce: string): NonceGrant => ({ nonce, expiresAt: now + NONCE_TTL_MS });
      const nonce = b64url(rnd(16));
      if (typeof deviceId !== "string" || !devices.has(deviceId) || !Number.isSafeInteger(permId)) {
        // Thiết bị đã bị thu hồi giữa chừng: cấp nonce "giả" không lưu (không bao giờ tiêu thụ được) thay vì ném, để tầng mạng không sập.
        emit("reject", now, { deviceId: typeof deviceId === "string" ? deviceId : undefined, detail: "cấp nonce cho thiết bị không hợp lệ" });
        return grant(nonce);
      }
      pruneNonces(now);
      const key = nonceKey(deviceId, permId);
      nonces.delete(key); // nonce mới thay nonce cũ của cùng (thiết bị, permId)
      let mine = 0;
      for (const v of nonces.values()) if (v.deviceId === deviceId) mine++;
      if (mine >= MAX_NONCES_PER_DEVICE) {
        for (const [k, v] of nonces) if (v.deviceId === deviceId) { nonces.delete(k); break; }
      }
      if (nonces.size >= MAX_NONCES) nonces.delete(nonces.keys().next().value as string);
      nonces.set(key, { deviceId, digest: nonceDigest(nonce), issuedAt: now, expiresAt: now + NONCE_TTL_MS });
      return grant(nonce);
    },

    consumeNonce(deviceId, permId, nonce, now) {
      const given = typeof nonce === "string" && nonce.length > 0 && nonce.length <= 128 ? nonceDigest(nonce) : DUMMY_DIGEST;
      const valid = typeof deviceId === "string" && Number.isSafeInteger(permId);
      const key = valid ? nonceKey(deviceId, permId) : "";
      const rec = valid ? nonces.get(key) : undefined;
      const eq = eqDigest(given, rec ? rec.digest : DUMMY_DIGEST);
      const reject = (why: string): false => {
        emit("reject", now, { deviceId: typeof deviceId === "string" ? deviceId : undefined, detail: `nonce bị từ chối (${why})` });
        return false;
      };
      if (!rec) return reject("không có/đã dùng/sai thiết bị hoặc yêu cầu");
      if (now >= rec.expiresAt) { nonces.delete(key); return reject("hết hạn"); }
      if (now < rec.issuedAt - CLOCK_BACK_TOLERANCE_MS) { nonces.delete(key); return reject("đồng hồ máy bị chỉnh lùi"); }
      if (!eq) return reject("sai nonce");
      nonces.delete(key); // dùng một lần
      if (!devices.has(rec.deviceId)) return reject("thiết bị đã bị thu hồi");
      return true;
    },

    listDevices() {
      return [...devices.values()].sort((a, b) => a.pairedAt - b.pairedAt).map(pub);
    },

    rename(id, name) {
      const d = typeof id === "string" ? devices.get(id) : undefined;
      const n = sanitizeDeviceName(name);
      if (!d || !n) return false;
      d.name = n;
      persist(clock());
      return true;
    },

    revoke(id) {
      const d = typeof id === "string" ? devices.get(id) : undefined;
      if (!d) return false;
      const now = clock();
      devices.delete(id); // xóa luôn bí mật (băm) trong bộ nhớ: authenticate không thể thành công nữa
      dropNonces(id);
      persist(now);
      emit("revoke", now, { deviceId: id, deviceName: d.name, detail: dirty ? "đã thu hồi trong bộ nhớ; chưa lưu được ra đĩa" : "thu hồi thiết bị" });
      return true;
    },

    persisted: () => !dirty,

    revokeAll() {
      const ids = [...devices.keys()];
      if (!ids.length) return [];
      const now = clock();
      const names = new Map(ids.map((i) => [i, devices.get(i)!.name]));
      devices.clear();
      nonces.clear();
      persist(now);
      for (const i of ids) emit("revoke", now, { deviceId: i, deviceName: names.get(i), detail: "thu hồi tất cả" });
      return ids;
    },

    isLocked(remote, now) {
      return lockInfo(remote, now);
    },

    log(e) {
      if (!e || !LOG_KINDS.includes(e.kind)) return;
      emit(e.kind, Number.isFinite(e.at) ? e.at : clock(), e);
    },

    readLog(limit) {
      try {
        return store.readLog(Math.max(0, Math.min(Math.floor(limit) || 0, MAX_LOG_ENTRIES)));
      } catch {
        return [];
      }
    },

    clearLog() {
      try {
        return store.clearLog();
      } catch {
        return 0;
      }
    },

    prune(now) {
      expireIfDue(now);
      pruneNonces(now);
      trimFails(now);
      if (dirty) persist(now);
      try {
        const days = Math.max(1, Math.min(365, Math.floor(keepDays()) || DEFAULT_LOG_KEEP_DAYS));
        store.pruneLog(now - days * 86_400_000, MAX_LOG_ENTRIES);
      } catch { /* bỏ qua */ }
    },
  };
  return api;
}
