// Adapter mỏng bọc node:sqlite (NOTES/inbox-design.md mục 2.3). Mọi truy cập SQLite của hộp thư đi qua đây;
// đổi sang better-sqlite3 = viết lại file này. Không để kiểu của node:sqlite rò ra ngoài.
import { DatabaseSync, backup as sqliteBackup, type StatementSync } from "node:sqlite";

export type SqlValue = string | number | bigint | null | Uint8Array;

export interface SqliteDb {
  readonly path: string;
  /** Đang ở trong một giao dịch do tx() mở. */
  readonly inTx: boolean;
  exec(sql: string): void;
  run(sql: string, ...p: SqlValue[]): { changes: number; lastInsertRowid: number | bigint };
  get<T>(sql: string, ...p: SqlValue[]): T | undefined;
  all<T>(sql: string, ...p: SqlValue[]): T[];
  /** BEGIN IMMEDIATE … COMMIT; lỗi → ROLLBACK; lồng nhau → SAVEPOINT. fn phải đồng bộ. */
  tx<T>(fn: () => T): T;
  backup(dest: string): Promise<void>;
  close(): void;
  /** Móc thử nghiệm: gọi ngay trước COMMIT của giao dịch ngoài cùng; ném ⇒ ROLLBACK (test P5). */
  onBeforeCommit?: () => void;
}

export interface OpenOptions {
  /** busy timeout (ms). Mặc định 2000. */
  timeoutMs?: number;
  /** PRAGMA locking_mode=EXCLUSIVE + chiếm khóa ngay khi mở. Mặc định true (bỏ qua với :memory:). */
  exclusive?: boolean;
}

/** SQLITE_BUSY (5) / SQLITE_LOCKED (6): DB đang bị tiến trình/kết nối khác giữ. */
export function isBusyError(e: unknown): boolean {
  const x = e as { errcode?: number; message?: string } | undefined;
  if (!x) return false;
  if (x.errcode === 5 || x.errcode === 6) return true;
  return /database is locked|SQLITE_BUSY/i.test(String(x.message ?? ""));
}

/** SQLITE_CORRUPT (11, kể cả mã mở rộng) / SQLITE_NOTADB (26): tệp DB hỏng, thử lại bao nhiêu lần cũng vậy. */
export function isCorruptError(e: unknown): boolean {
  const x = e as { errcode?: number; message?: string; cause?: unknown } | undefined;
  if (!x) return false;
  const c = typeof x.errcode === "number" ? x.errcode & 0xff : 0;
  return c === 11 || c === 26 || /file is not a database|disk image is malformed/i.test(String(x.message ?? "")) || (x.cause !== undefined && isCorruptError(x.cause));
}

const fix = (p: SqlValue[]): SqlValue[] => p.map((v) => (v === undefined ? null : v));

export function openSqlite(path: string, opts: OpenOptions = {}): SqliteDb {
  const memory = path === ":memory:";
  const raw = new DatabaseSync(path, { timeout: opts.timeoutMs ?? 2000, enableForeignKeyConstraints: true, allowExtension: false });
  try {
    // Thứ tự quan trọng: locking_mode trước journal_mode; auto_vacuum trước khi tạo bảng đầu tiên.
    if (!memory && opts.exclusive !== false) raw.exec("PRAGMA locking_mode = EXCLUSIVE");
    raw.exec("PRAGMA auto_vacuum = INCREMENTAL");
    if (!memory) raw.exec("PRAGMA journal_mode = WAL");
    raw.exec(
      "PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF; PRAGMA secure_delete = ON;" +
      "PRAGMA wal_autocheckpoint = 1000; PRAGMA journal_size_limit = 8388608; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -8192;",
    );
    // Chiếm khóa ngay: bản thứ hai nhận SQLITE_BUSY sau timeout (mục 10.4).
    if (!memory && opts.exclusive !== false) raw.exec("BEGIN IMMEDIATE; COMMIT;");
  } catch (e) {
    try { raw.close(); } catch { /* bỏ qua */ }
    throw e;
  }

  const cache = new Map<string, StatementSync>();
  const stmt = (sql: string): StatementSync => {
    let s = cache.get(sql);
    if (!s) { s = raw.prepare(sql); cache.set(sql, s); }
    return s;
  };
  let depth = 0;
  let open = true;

  const db: SqliteDb = {
    path,
    get inTx() { return depth > 0; },
    exec: (sql) => raw.exec(sql),
    run: (sql, ...p) => {
      const r = stmt(sql).run(...fix(p));
      return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
    },
    get: <T>(sql: string, ...p: SqlValue[]) => stmt(sql).get(...fix(p)) as T | undefined,
    all: <T>(sql: string, ...p: SqlValue[]) => stmt(sql).all(...fix(p)) as T[],
    tx<T>(fn: () => T): T {
      const outer = depth === 0;
      const sp = `sp_${depth}`;
      raw.exec(outer ? "BEGIN IMMEDIATE" : `SAVEPOINT ${sp}`);
      depth++;
      const rollback = () => {
        try { raw.exec(outer ? "ROLLBACK" : `ROLLBACK TO ${sp}; RELEASE ${sp}`); } catch { /* đã rollback */ }
      };
      let out: T;
      try {
        out = fn();
        if (out && typeof (out as { then?: unknown }).then === "function") {
          throw new Error("tx(): hàm phải đồng bộ (không await trong giao dịch)");
        }
        if (outer) db.onBeforeCommit?.();
      } catch (e) {
        depth--;
        rollback();
        throw e;
      }
      depth--;
      try { raw.exec(outer ? "COMMIT" : `RELEASE ${sp}`); } catch (e) { rollback(); throw e; }
      return out;
    },
    async backup(dest: string) { await sqliteBackup(raw, dest); },
    close() {
      if (!open) return;
      open = false;
      cache.clear();
      raw.close();
    },
  };
  return db;
}
