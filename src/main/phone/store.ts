/**
 * Lưu trữ tệp cho lõi ghép đôi (cổng `PairingStorePort`, src/core/pairing.ts).
 *  - `paired-devices.json`: chỉ BĂM của bí mật thiết bị + siêu dữ liệu; ghi nguyên tử qua safe-fs (tmp → fsync → rename), quyền chỉ chủ sở hữu (0o600).
 *    KHÔNG `.bak`: sao lưu sẽ làm sống lại thiết bị đã thu hồi khi tệp chính hỏng; chỉ dùng bản `.tmp` ghi dở dang hợp lệ (luôn là bản MỚI hơn).
 *  - `phone-log.ndjson`: một JSON mỗi dòng; chặn kích thước (xoay vòng: khi quá lớn thì giữ nửa mới nhất).
 * KHÔNG bao giờ ghi bí mật gốc, mã ghép hay nonce: lõi không đưa chúng xuống đây, và cửa này còn lọc lại theo danh sách trường cho phép.
 * Mọi hàm đọc không ném: tệp thiếu/hỏng → rỗng (và tệp hỏng được đổi tên `.corrupt` để điều tra, không bị ghi đè âm thầm).
 */
import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { PairingLogEntry, PairingLogKind } from "../../core/m7-types";
import type { PairingStorePort, StoredPhoneDevice } from "../../core/pairing";
import { DATA_DIR } from "../paths";
import { readJsonSafe, writeAtomic as safeWriteAtomic, writeJsonAtomic, type SafeFsOps } from "../safe-fs";

/** Nguồn ngẫu nhiên mật mã cho production (CSPRNG của hệ điều hành). Lõi (src/core/pairing.ts) không import node:* nên nhận hàm này qua `randomBytes`. */
export const systemRandomBytes = (n: number): Uint8Array => randomBytes(n);

export const DEVICES_FILE_NAME = "paired-devices.json";
export const PHONE_LOG_FILE_NAME = "phone-log.ndjson";
const MAX_LOG_BYTES = 512 * 1024;
const MAX_LOG_LINES = 2000;
const KINDS = new Set<PairingLogKind>(["pair-start", "pair-ok", "pair-fail", "connect", "decide", "revoke", "lockout", "reject"]);

export interface FilePairingStoreOptions {
  dir?: string;
  maxLogBytes?: number;
  maxLogLines?: number;
  /** Chỉ để test chèn lỗi/mất điện (mặc định fs thật). */
  fs?: SafeFsOps;
}

const str = (v: unknown, max: number): string | undefined => (typeof v === "string" && v ? v.slice(0, max) : undefined);

function cleanDevice(d: unknown): StoredPhoneDevice | null {
  if (!d || typeof d !== "object") return null;
  const x = d as Record<string, unknown>;
  const id = str(x.id, 64);
  const secretHash = str(x.secretHash, 64);
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || !secretHash || !/^[0-9a-f]{64}$/.test(secretHash)) return null;
  if (typeof x.pairedAt !== "number" || !Number.isFinite(x.pairedAt) || typeof x.lastSeenAt !== "number" || !Number.isFinite(x.lastSeenAt)) return null;
  return { id, name: str(x.name, 200) ?? "Điện thoại", pairedAt: x.pairedAt, lastSeenAt: x.lastSeenAt, keyFingerprint: str(x.keyFingerprint, 64) ?? "", secretHash };
}

function cleanEntry(e: unknown): PairingLogEntry | null {
  if (!e || typeof e !== "object") return null;
  const x = e as Record<string, unknown>;
  if (typeof x.at !== "number" || !Number.isFinite(x.at) || typeof x.kind !== "string" || !KINDS.has(x.kind as PairingLogKind)) return null;
  const out: PairingLogEntry = { at: x.at, kind: x.kind as PairingLogKind };
  const deviceId = str(x.deviceId, 64), deviceName = str(x.deviceName, 200), remote = str(x.remote, 64), detail = str(x.detail, 400);
  if (deviceId) out.deviceId = deviceId;
  if (deviceName) out.deviceName = deviceName;
  if (remote) out.remote = remote;
  if (detail) out.detail = detail;
  return out;
}

export function createFilePairingStore(options: FilePairingStoreOptions = {}): PairingStorePort {
  const dir = options.dir ?? DATA_DIR;
  const devicesFile = join(dir, DEVICES_FILE_NAME);
  const logFile = join(dir, PHONE_LOG_FILE_NAME);
  const maxBytes = options.maxLogBytes ?? MAX_LOG_BYTES;
  const maxLines = options.maxLogLines ?? MAX_LOG_LINES;

  const ensureDir = () => mkdirSync(dir, { recursive: true });
  const lock = (p: string) => { try { chmodSync(p, 0o600); } catch { /* Windows: dùng ACL mặc định của thư mục người dùng */ } };

  /** Ghi nguyên tử + fsync (safe-fs), không `.bak`. */
  const writeAtomic = (file: string, content: string) => safeWriteAtomic(file, content, { mode: 0o600, backup: false, ...(options.fs ? { fs: options.fs } : {}) });

  const readEntries = (): PairingLogEntry[] => {
    let raw: string;
    try { raw = readFileSync(logFile, "utf8"); } catch { return []; }
    const out: PairingLogEntry[] = [];
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const e = cleanEntry(JSON.parse(line));
        if (e) out.push(e);
      } catch { /* dòng dở/hỏng: bỏ */ }
    }
    return out;
  };
  const writeEntries = (list: PairingLogEntry[]) => writeAtomic(logFile, list.map((e) => JSON.stringify(e)).join("\n") + (list.length ? "\n" : ""));

  return {
    loadDevices() {
      // Hỏng: bản hỏng được giữ lại (`.corrupt`) để điều tra; không còn bản hợp lệ thì trả rỗng (an toàn: không thiết bị nào xác thực được, người dùng ghép lại).
      const r = readJsonSafe<StoredPhoneDevice[]>(devicesFile, {
        label: "phone-devices", ...(options.fs ? { fs: options.fs } : {}),
        shape: (v) => {
          const devs = (v as { devices?: unknown } | null)?.devices;
          if (!Array.isArray(devs)) return undefined;
          const seen = new Set<string>();
          const out: StoredPhoneDevice[] = [];
          for (const d of devs) {
            const c = cleanDevice(d);
            if (c && !seen.has(c.id)) { seen.add(c.id); out.push(c); }
          }
          return out;
        },
      });
      return r.value ?? [];
    },

    saveDevices(devices) {
      const clean = devices.map(cleanDevice).filter((d): d is StoredPhoneDevice => !!d);
      writeJsonAtomic(devicesFile, { version: 1, devices: clean }, { space: 2, mode: 0o600, backup: false, ...(options.fs ? { fs: options.fs } : {}) });
    },

    appendLog(e) {
      const c = cleanEntry(e);
      if (!c) return;
      ensureDir();
      let size = 0;
      try { size = statSync(logFile).size; } catch { /* chưa có */ }
      if (size > maxBytes) {
        const keep = readEntries().slice(-Math.floor(maxLines / 2));
        writeEntries(keep);
      }
      const fresh = !existsSync(logFile);
      appendFileSync(logFile, JSON.stringify(c) + "\n", { mode: 0o600 });
      if (fresh) lock(logFile);
    },

    readLog(limit) {
      const n = Math.max(0, Math.floor(limit) || 0);
      return n === 0 ? [] : readEntries().slice(-n).reverse();
    },

    clearLog() {
      const n = readEntries().length;
      try { unlinkSync(logFile); } catch { /* chưa có */ }
      return n;
    },

    pruneLog(olderThan, maxEntries) {
      const all = readEntries();
      if (!all.length) return;
      const keep = all.filter((e) => e.at >= olderThan).slice(-Math.max(1, maxEntries));
      if (keep.length !== all.length) writeEntries(keep);
    },
  };
}
