/**
 * Kho tài khoản/token mã hóa bằng SecretBox trong MỘT tệp JSON (đường dẫn tiêm vào). Ghi nguyên tử (tmp → fsync → rename,
 * mode 0o600) + `.bak` mã hóa (safe-fs, M11; `remove` xóa luôn bản sao lưu); nạp tự sửa khi tệp hỏng. Không bao giờ ghi bản rõ: khi `available()` false thì `put` ném TokenStoreError. Không log.
 * Phần rõ trong tệp chỉ có id và provider; mọi thứ khác (nhãn email, danh sách lịch, token, mật khẩu ứng dụng) nằm trong khối mã.
 *
 * safeStorage chỉ còn bản Async: `ready()` giải mã MỘT lần lúc khởi động vào bộ nhớ (`get` đồng bộ đọc từ đó); `put` cập nhật bộ nhớ ngay rồi mã hóa + ghi
 * qua hàng đợi tuần tự (thứ tự ghi đúng thứ tự gọi, không bao giờ để lần ghi cũ đè lần ghi mới). `flushed()` chờ hàng đợi và báo có lỗi ghi không.
 * Khối mã trong tệp giữ nguyên định dạng cũ (base64 blob safeStorage): bản đồng bộ cũ và bản Async đọc lẫn nhau được.
 */
import { rmSync } from "node:fs";
import { readJsonSafe, writeJsonAtomic } from "../safe-fs";
import { createSerialQueue } from "../secure/queue";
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
  /** Giải mã các tài khoản đã lưu vào bộ nhớ. Gọi (và chờ) một lần trước khi dùng `get`. */
  ready(): Promise<void>;
  /** Chờ các lần ghi đang xếp hàng; false nếu có lần mã hóa/ghi thất bại kể từ lần `flushed()` trước. */
  flushed(): Promise<boolean>;
  ids(): string[];
  /** undefined nếu không có, không giải mã được hoặc kho khóa không dùng được. */
  get(id: string): AccountRecord | undefined;
  /** Cập nhật bộ nhớ ngay, ghi đĩa nối đuôi hàng đợi. Ném TokenStoreError("encryption-unavailable") nếu không có kho khóa. */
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
  const plain = new Map<string, AccountRecord>();
  const q = createSerialQueue();
  let failed = false;
  const ready = async (): Promise<void> => {
    if (!o.box.available()) return;
    for (const [id, e] of Object.entries(data.accounts)) {
      if (plain.has(id)) continue; // đã có bản mới hơn do put() trước khi ready xong
      try { plain.set(id, JSON.parse(await o.box.decrypt(e.enc)) as AccountRecord); } catch { /* không giải mã được: giữ nguyên khối mã trong tệp, get() trả undefined */ }
    }
  };
  const put = (rec: AccountRecord): void => {
    if (!o.box.available()) throw new TokenStoreError("encryption-unavailable");
    const id = rec.id, provider = rec.provider, json = JSON.stringify(rec);
    plain.set(id, rec);
    void q.run(async () => {
      try {
        const enc = await o.box.encrypt(json);
        if (!plain.has(id)) return; // đã bị gỡ trong lúc chờ: không "sống lại"
        data.accounts[id] = { provider, enc };
        persist();
      } catch { failed = true; }
    });
  };
  return {
    ready,
    flushed: async () => { await q.idle(); const ok = !failed; failed = false; return ok; },
    ids: () => [...new Set([...Object.keys(data.accounts), ...plain.keys()])],
    get: (id) => plain.get(id),
    put,
    patch(id, fn) {
      const cur = plain.get(id);
      if (!cur) return false;
      put(fn(cur));
      return true;
    },
    remove(id) {
      const had = plain.delete(id);
      if (!(id in data.accounts)) return had;
      delete data.accounts[id];
      persist(true);
      return true;
    },
  };
}
