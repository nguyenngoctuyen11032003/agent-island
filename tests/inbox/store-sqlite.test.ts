import { describe, expect, it, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqlite, isBusyError, type SqliteDb } from "../../src/main/inbox/sqlite";

const dirs: string[] = [];
const dbs: SqliteDb[] = [];
function tmp(): string { const d = mkdtempSync(join(tmpdir(), "inbox-sql-")); dirs.push(d); return d; }
afterEach(() => {
  for (const d of dbs.splice(0)) { try { d.close(); } catch { /* đã đóng */ } }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("SqliteDb (adapter node:sqlite)", () => {
  it("mở file với WAL, synchronous=FULL, khóa độc quyền, auto_vacuum=INCREMENTAL", () => {
    const db = openSqlite(join(tmp(), "a.db")); dbs.push(db);
    expect(db.get<{ journal_mode: string }>("PRAGMA journal_mode")?.journal_mode).toBe("wal");
    expect(db.get<{ synchronous: number }>("PRAGMA synchronous")?.synchronous).toBe(2);
    expect(db.get<{ locking_mode: string }>("PRAGMA locking_mode")?.locking_mode).toBe("exclusive");
    expect(db.get<{ auto_vacuum: number }>("PRAGMA auto_vacuum")?.auto_vacuum).toBe(2);
    expect(db.get<{ foreign_keys: number }>("PRAGMA foreign_keys")?.foreign_keys).toBe(1);
    expect(db.get<{ secure_delete: number }>("PRAGMA secure_delete")?.secure_delete).toBe(1);
  });

  it("run/get/all với tham số; undefined thành NULL; cache prepare", () => {
    const db = openSqlite(":memory:"); dbs.push(db);
    db.exec("CREATE TABLE t (a INTEGER PRIMARY KEY, b TEXT, c BLOB) STRICT");
    const r = db.run("INSERT INTO t (b, c) VALUES (?, ?)", "x", new Uint8Array([1, 2]));
    expect(r.changes).toBe(1);
    db.run("INSERT INTO t (b, c) VALUES (?, ?)", undefined as unknown as null, null);
    expect(db.all<{ b: string | null }>("SELECT b FROM t ORDER BY a").map((x) => x.b)).toEqual(["x", null]);
    const row = db.get<{ c: Uint8Array }>("SELECT c FROM t WHERE a = ?", 1);
    expect(Array.from(row!.c)).toEqual([1, 2]);
    expect(db.get("SELECT * FROM t WHERE a = ?", 99)).toBeUndefined();
  });

  it("tx: commit khi thành công, rollback khi ném; lồng nhau dùng SAVEPOINT", () => {
    const db = openSqlite(":memory:"); dbs.push(db);
    db.exec("CREATE TABLE t (v INTEGER) STRICT");
    db.tx(() => { db.run("INSERT INTO t VALUES (1)"); });
    expect(() => db.tx(() => { db.run("INSERT INTO t VALUES (2)"); throw new Error("hỏng"); })).toThrow("hỏng");
    db.tx(() => {
      db.run("INSERT INTO t VALUES (3)");
      expect(() => db.tx(() => { db.run("INSERT INTO t VALUES (4)"); throw new Error("trong"); })).toThrow("trong");
      db.tx(() => { db.run("INSERT INTO t VALUES (5)"); });
    });
    expect(db.all<{ v: number }>("SELECT v FROM t ORDER BY v").map((x) => x.v)).toEqual([1, 3, 5]);
    expect(db.inTx).toBe(false);
  });

  it("tx từ chối hàm async (không để giao dịch treo qua await)", () => {
    const db = openSqlite(":memory:"); dbs.push(db);
    expect(() => db.tx((() => Promise.resolve(1)) as unknown as () => number)).toThrow(/đồng bộ/);
    expect(db.inTx).toBe(false);
  });

  it("onBeforeCommit ném ⇒ rollback toàn bộ giao dịch ngoài cùng", () => {
    const db = openSqlite(":memory:"); dbs.push(db);
    db.exec("CREATE TABLE t (v INTEGER) STRICT");
    db.onBeforeCommit = () => { throw new Error("giả lỗi trước COMMIT"); };
    expect(() => db.tx(() => { db.run("INSERT INTO t VALUES (1)"); })).toThrow("giả lỗi");
    db.onBeforeCommit = undefined;
    expect(db.get<{ n: number }>("SELECT COUNT(*) n FROM t")?.n).toBe(0);
  });

  it("backup ra file khác đọc được", async () => {
    const d = tmp();
    const db = openSqlite(join(d, "a.db")); dbs.push(db);
    db.exec("CREATE TABLE t (v INTEGER) STRICT; INSERT INTO t VALUES (7);");
    await db.backup(join(d, "b.db"));
    expect(existsSync(join(d, "b.db"))).toBe(true);
    const b = openSqlite(join(d, "b.db"), { exclusive: false }); dbs.push(b);
    expect(b.get<{ v: number }>("SELECT v FROM t")?.v).toBe(7);
  });

  it("kết nối thứ hai vào DB đang khóa độc quyền ⇒ lỗi BUSY nhận diện được", () => {
    const f = join(tmp(), "a.db");
    const db = openSqlite(f); dbs.push(db);
    let err: unknown;
    try { const b = openSqlite(f, { timeoutMs: 100 }); dbs.push(b); } catch (e) { err = e; }
    expect(err).toBeDefined();
    expect(isBusyError(err)).toBe(true);
  });
});
