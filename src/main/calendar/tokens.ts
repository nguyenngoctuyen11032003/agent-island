/**
 * Kho tài khoản/token mã hóa bằng SecretBox trong MỘT tệp JSON (đường dẫn tiêm vào). Ghi nguyên tử (tmp rồi rename,
 * mode 0o600). Không bao giờ ghi bản rõ: khi `available()` false thì `put` ném TokenStoreError. Không log.
 * Phần rõ trong tệp chỉ có id và provider; mọi thứ khác (nhãn email, danh sách lịch, token, mật khẩu ứng dụng) nằm trong khối mã.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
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
  try {
    if (existsSync(o.file)) {
      const j = JSON.parse(readFileSync(o.file, "utf8")) as Partial<FileShape>;
      if (j && typeof j === "object" && j.accounts && typeof j.accounts === "object") {
        for (const [id, e] of Object.entries(j.accounts)) if (e && typeof e.enc === "string" && typeof e.provider === "string") data.accounts[id] = { provider: e.provider, enc: e.enc };
      }
    }
  } catch { data = { v: 1, accounts: {} }; }

  const persist = () => {
    try { mkdirSync(dirname(o.file), { recursive: true }); } catch { /* đã có */ }
    const tmp = `${o.file}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      renameSync(tmp, o.file);
    } catch {
      try { unlinkSync(tmp); } catch { /* không có */ }
      throw new TokenStoreError("write-failed");
    }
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
      persist();
      return true;
    },
  };
}
