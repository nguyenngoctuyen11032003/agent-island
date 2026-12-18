import { describe, expect, it, afterEach } from "vitest";
import { mkdtempSync, rmSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqlite, type SqliteDb } from "../../src/main/inbox/sqlite";
import { InboxCipher, createKeyFile, readKeyFile, randomKey, KeyUnavailableError, DecryptError, aadFor } from "../../src/main/inbox/crypto";
import { MIGRATIONS, migrate, migrationChecksum, MigrationError, type Migration } from "../../src/main/inbox/migrations";
import { fakeWrapper, brokenWrapper } from "./store-helpers";

const dirs: string[] = [];
const dbs: SqliteDb[] = [];
function tmp(): string { const d = mkdtempSync(join(tmpdir(), "inbox-cm-")); dirs.push(d); return d; }
afterEach(() => {
  for (const d of dbs.splice(0)) { try { d.close(); } catch { /* */ } }
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("crypto: DEK, seal/open AES-256-GCM, HMAC", () => {
  it("tạo file khóa nguyên tử, đọc lại cùng DEK; file không chứa DEK dạng rõ", async () => {
    const d = tmp(); const p = join(d, "inbox.key");
    const k = await createKeyFile(p, fakeWrapper());
    expect(k.dek.length).toBe(32);
    const again = await readKeyFile(p, fakeWrapper());
    expect(again && Buffer.compare(again.dek, k.dek)).toBe(0);
    const txt = readFileSync(p, "utf8");
    expect(JSON.parse(txt)).toMatchObject({ v: 1, keyId: 1 });
    expect(txt.includes(k.dek.toString("base64"))).toBe(false);
    expect(txt.includes(k.dek.toString("hex"))).toBe(false);
    expect(existsSync(p + ".tmp")).toBe(false);
  });

  it("chưa có file ⇒ null; unwrap lỗi ⇒ KeyUnavailableError; file hỏng ⇒ KeyUnavailableError", async () => {
    const d = tmp(); const p = join(d, "inbox.key");
    expect(await readKeyFile(p, fakeWrapper())).toBeNull();
    await createKeyFile(p, fakeWrapper());
    await expect(readKeyFile(p, brokenWrapper())).rejects.toThrow(KeyUnavailableError);
    require("node:fs").writeFileSync(p, "{không phải json");
    await expect(readKeyFile(p, fakeWrapper())).rejects.toThrow(KeyUnavailableError);
  });

  it("seal/open khứ hồi; định dạng [ver][keyId][nonce12][ct][tag16]; nonce ngẫu nhiên", () => {
    const c = new InboxCipher(randomKey(), "salt");
    const aad = aadFor("items", "payload_enc", "id1");
    const a = c.seal(aad, "xin chào đ");
    const b = c.seal(aad, "xin chào đ");
    expect(a[0]).toBe(1);
    expect(a.length).toBe(1 + 1 + 12 + Buffer.byteLength("xin chào đ") + 16);
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).not.toBe(0);
    expect(c.open(aad, a)).toBe("xin chào đ");
  });

  it("sửa 1 byte hoặc đổi AAD (tráo blob giữa hàng/cột) ⇒ DecryptError", () => {
    const c = new InboxCipher(randomKey(), "salt");
    const blob = c.seal(aadFor("items", "payload_enc", "A"), "bí mật");
    for (let i = 0; i < blob.length; i++) {
      const t = Uint8Array.from(blob); t[i] ^= 0x01;
      expect(() => c.open(aadFor("items", "payload_enc", "A"), t)).toThrow(DecryptError);
    }
    expect(() => c.open(aadFor("items", "payload_enc", "B"), blob)).toThrow(DecryptError);
    expect(() => c.open(aadFor("conversations", "title_enc", "A"), blob)).toThrow(DecryptError);
    expect(() => c.open(aadFor("items", "payload_enc", "A"), new Uint8Array(5))).toThrow(DecryptError);
  });

  it("khóa khác ⇒ DecryptError; HMAC xác định, tách theo mục đích, 32 hex", () => {
    const k = randomKey();
    const c1 = new InboxCipher(k, "s1");
    const c2 = new InboxCipher(randomKey(), "s1");
    const blob = c1.seal("x", "y");
    expect(() => c2.open("x", blob)).toThrow(DecryptError);
    const h = c1.hmac("dedupe", "abc");
    expect(h).toMatch(/^[0-9a-f]{32}$/);
    expect(c1.hmac("dedupe", "abc")).toBe(h);
    expect(new InboxCipher(k, "s1").hmac("dedupe", "abc")).toBe(h);
    expect(c1.hmac("sender", "abc")).not.toBe(h);
    expect(new InboxCipher(k, "s2").hmac("dedupe", "abc")).not.toBe(h);
  });
});

const PINNED: Array<[number, string]> = [[1, "451956e33b0b"]];
const V2: Migration = { version: 2, name: "add-note", sql: "ALTER TABLE items ADD COLUMN note TEXT NOT NULL DEFAULT ''" };
const V3: Migration = { version: 3, name: "add-tbl", sql: "CREATE TABLE extra (k TEXT PRIMARY KEY, v INTEGER NOT NULL) STRICT" };

describe("migrations (P17)", () => {
  it("DB mới: áp mọi migration, ghi schema_migrations + user_version, integrity ok", async () => {
    const db = openSqlite(":memory:"); dbs.push(db);
    const r = await migrate(db, { appVersion: "0.1.0", now: 1000 });
    expect(r.from).toBe(0);
    expect(r.to).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
    expect(db.get<{ user_version: number }>("PRAGMA user_version")?.user_version).toBe(r.to);
    const rows = db.all<{ version: number; checksum: string }>("SELECT version, checksum FROM schema_migrations");
    expect(rows.map((x) => x.version)).toEqual(MIGRATIONS.map((m) => m.version));
    expect(rows[0].checksum).toBe(migrationChecksum(MIGRATIONS[0]));
    expect(db.get<{ integrity_check: string }>("PRAGMA integrity_check")?.integrity_check).toBe("ok");
    // CHECK cứng: nhạy cảm ⇒ không vào AI
    db.exec("INSERT INTO sources (id,type,channel,reliability,created_at) VALUES ('s','t','api','high',1)");
    expect(() => db.run(
      "INSERT INTO items (id,source_id,logical_source,route,routes,channels,channel,content_id,reliability,kind,dedupe_key,priority,state_at,sensitivity,ai_eligible,received_at,captured_at,expires_at) VALUES ('i','s','x','r','[]','[]','api','i','high','message','d',1,1,'otp',1,1,1,1)",
    )).toThrow(/CHECK/);
  });

  it("nâng từ v1 lên v3 (fixture có dữ liệu): sao lưu trước, dữ liệu giữ nguyên, foreign_key_check sạch", async () => {
    const d = tmp(); const f = join(d, "inbox.db");
    const db1 = openSqlite(f);
    await migrate(db1, { appVersion: "0.1.0", now: 1, migrations: [MIGRATIONS[0]] });
    db1.exec("INSERT INTO sources (id,type,channel,reliability,created_at) VALUES ('s','t','api','high',1)");
    for (let i = 0; i < 50; i++) {
      db1.run("INSERT INTO items (id,source_id,logical_source,route,routes,channels,channel,content_id,reliability,kind,dedupe_key,priority,state_at,received_at,captured_at,expires_at) VALUES (?,'s','x','r','[\"r\"]','[\"api\"]','api','c','high','message',?,1,1,?,?,?)", `i${i}`, `d${i}`, i, i, i + 100);
    }
    db1.close();
    const db = openSqlite(f); dbs.push(db);
    const r = await migrate(db, { appVersion: "0.2.0", now: 2, migrations: [MIGRATIONS[0], V2, V3], backupDir: join(d, "backups") });
    expect(r).toMatchObject({ from: 1, to: 3, applied: [2, 3] });
    expect(r.backup && existsSync(r.backup)).toBe(true);
    expect(db.get<{ n: number }>("SELECT COUNT(*) n FROM items WHERE note = ''")?.n).toBe(50);
    expect(db.all("PRAGMA foreign_key_check")).toEqual([]);
    expect(db.get<{ integrity_check: string }>("PRAGMA integrity_check")?.integrity_check).toBe("ok");
    // bản sao lưu là v1 và còn đủ dữ liệu
    const bak = openSqlite(r.backup!, { exclusive: false }); dbs.push(bak);
    expect(bak.get<{ user_version: number }>("PRAGMA user_version")?.user_version).toBe(1);
    expect(bak.get<{ n: number }>("SELECT COUNT(*) n FROM items")?.n).toBe(50);
  });

  it("chỉ giữ 2 bản sao lưu gần nhất", async () => {
    const d = tmp(); const f = join(d, "inbox.db"); const bd = join(d, "backups");
    const ms: Migration[] = [MIGRATIONS[0]];
    const db = openSqlite(f); dbs.push(db);
    await migrate(db, { appVersion: "x", now: 1, migrations: ms });
    for (let v = 2; v <= 5; v++) {
      ms.push({ version: v, name: `m${v}`, sql: `CREATE TABLE t${v} (a INTEGER) STRICT` });
      await migrate(db, { appVersion: "x", now: v, migrations: ms, backupDir: bd });
    }
    expect(readdirSync(bd).filter((x) => x.startsWith("inbox.db.bak-")).length).toBe(2);
  });

  it("lỗi giữa migration ⇒ rollback, DB còn nguyên v1, ném MigrationError('failed')", async () => {
    const d = tmp(); const f = join(d, "inbox.db");
    const db = openSqlite(f); dbs.push(db);
    await migrate(db, { appVersion: "x", now: 1, migrations: [MIGRATIONS[0]] });
    const bad: Migration = { version: 2, name: "bad", sql: "CREATE TABLE ok_part (a INTEGER) STRICT; THIS IS NOT SQL;" };
    const err = await migrate(db, { appVersion: "x", now: 2, migrations: [MIGRATIONS[0], bad] }).catch((e) => e);
    expect(err).toBeInstanceOf(MigrationError);
    expect((err as MigrationError).code).toBe("failed");
    expect(db.get<{ user_version: number }>("PRAGMA user_version")?.user_version).toBe(1);
    expect(db.get("SELECT name FROM sqlite_master WHERE name = 'ok_part'")).toBeUndefined();
    expect(db.get<{ integrity_check: string }>("PRAGMA integrity_check")?.integrity_check).toBe("ok");
  });

  it("user_version lớn hơn mã ⇒ chặn hạ cấp (MigrationError 'downgrade'), không đụng DB", async () => {
    const db = openSqlite(":memory:"); dbs.push(db);
    await migrate(db, { appVersion: "x", now: 1 });
    db.exec("PRAGMA user_version = 99");
    const err = await migrate(db, { appVersion: "x", now: 2 }).catch((e) => e);
    expect(err).toBeInstanceOf(MigrationError);
    expect((err as MigrationError).code).toBe("downgrade");
  });

  it("checksum migration đã áp lệch mã ⇒ strict ném, không strict chỉ cảnh báo", async () => {
    const db = openSqlite(":memory:"); dbs.push(db);
    await migrate(db, { appVersion: "x", now: 1 });
    const edited: Migration[] = [{ ...MIGRATIONS[0], sql: MIGRATIONS[0].sql + "\n-- sửa lén" }, ...MIGRATIONS.slice(1)];
    const err = await migrate(db, { appVersion: "x", now: 2, migrations: edited, strictChecksum: true }).catch((e) => e);
    expect((err as MigrationError).code).toBe("checksum");
    const r = await migrate(db, { appVersion: "x", now: 2, migrations: edited, strictChecksum: false });
    expect(r.checksumWarnings).toEqual([1]);
  });

  it("checksum của migration nhúng được ghim (chống sửa migration đã phát hành)", () => {
    // Đổi INIT_SQL ⇒ phải thêm migration mới thay vì sửa; cập nhật số này chỉ khi CHƯA phát hành.
    expect(MIGRATIONS.map((m) => [m.version, migrationChecksum(m).slice(0, 12)])).toEqual(PINNED);
  });
});
