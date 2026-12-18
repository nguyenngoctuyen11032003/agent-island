/**
 * Kho tài khoản/token mã hóa bằng SecretBox trong MỘT tệp JSON (đường dẫn tiêm vào). Ghi nguyên tử (tmp → fsync → rename,
 * mode 0o600) + `.bak` mã hóa (safe-fs, M11; `remove` xóa luôn bản sao lưu); nạp tự sửa khi tệp hỏng. Không bao giờ ghi bản rõ: khi `available()` false thì `put` ném TokenStoreError. Không log.
 * Phần rõ trong tệp chỉ có id và provider; mọi thứ khác (nhãn email, danh sách lịch, token, mật khẩu ứng dụng) nằm trong khối mã.
 */
import { rmSync } from "node:fs";
import { readJsonSafe, writeJsonAtomic } from "../safe-fs";
import type { SecretBox } from "./types";

export type Secret =
  | { kind: "oauth"; accessToken: string; refreshToken?: string; expiresAt: number; scope: string }
  | { kind: "basic"; server: string; username: string; password: string };

export interface StoredCalendar {
  /** Id nội bộ ổn định (CalItem.calId). */
  id: string;
  /** Id ở nhà cung cấp (Google calendarId, Graph id, CalDAV href). */
  remoteId: string;
  name: string;
  color: string;
  enabled: boolean;
  defaultAlarms?: number[];
  canWrite?: boolean;
}
export type AccountProvider = "google" | "graph" | "caldav";
export interface AccountRecord {
  id: string;
  provider: AccountProvider;
  label: string;
  secret: Secret;
  calendars: StoredCalendar[];
  needsAuth?: boolean;
  createdAt: number;
}

export class TokenStoreError extends Error {
  constructor(public readonly code: "encryption-unavailable" | "write-failed") { super(code); this.name = "TokenStoreError"; }
}

interface FileShape { v: 1; accounts: Record<string, { provider: AccountProvider; enc: string }> }

export interface TokenStore {
  ids(): string[];
  /** undefined nếu không có, không giải mã được hoặc kho khóa không dùng được. */
  get(id: string): AccountRecord | undefined;
  put(rec: AccountRecord): void;
  patch(id: string, fn: (r: AccountRecord) => AccountRecord): boolean;
  remove(id: string): boolean;
}

export function createTokenStore(o: { file: string; box: SecretBox }): TokenStore {
  let data: FileShape = { v: 1, accounts: {} };
  const r = readJsonSafe<Partial<FileShape>>(o.file, { label: "calendar-tokens", shape: (v) => (v && typeof v === "object" && !Array.isArray(v) && (v as Partial<FileShape>).accounts && typeof (v as Partial<FileShape>).accounts === "object" ? (v as Partial<FileShape>) : undefined) });
  if (r.value) {
    for (const [id, e] of Object.entries(r.value.accounts ?? {})) if (e && typeof e.enc === "string" && typeof e.provider === "string") data.accounts[id] = { provider: e.provider, enc: e.enc };
  }

  /** `purge`: sau khi xóa tài khoản, không để token đã xóa nằm lại ở .bak (kể cả .tmp dở dang). */
  const persist = (purge = false) => {
    try {
      writeJsonAtomic(o.file, data, { mode: 0o600, backup: purge ? false : { minIntervalMs: 60_000 } });
      if (purge) { rmSync(`${o.file}.bak`, { force: true }); rmSync(`${o.file}.tmp`, { force: true }); }
    } catch { throw new TokenStoreError("write-failed"); }
  };
  const decode = (id: string): AccountRecord | undefined => {
    const e = data.accounts[id];
    if (!e || !o.box.available()) return undefined;
    try { return JSON.parse(o.box.decrypt(e.enc)) as AccountRecord; } catch { return undefined; }
  };
  const put = (rec: AccountRecord) => {
    if (!o.box.available()) throw new TokenStoreError("encryption-unavailable");
    data.accounts[rec.id] = { provider: rec.provider, enc: o.box.encrypt(JSON.stringify(rec)) };
    persist();
  };
  return {
    ids: () => Object.keys(data.accounts),
    get: decode,
    put,
    patch(id, fn) {
      const cur = decode(id);
      if (!cur) return false;
      put(fn(cur));
      return true;
    },
    remove(id) {
      if (!(id in data.accounts)) return false;
      delete data.accounts[id];
      persist(true);
      return true;
    },
  };
}
