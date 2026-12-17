// Migration nhúng trong TS (tsc không chép .sql). Chỉ tiến, mỗi bản một giao dịch, sao lưu trước khi nâng,
// chặn hạ cấp, checksum chống sửa migration đã phát hành (NOTES/inbox-design.md mục 5, 10.2).
// QUY TẮC: KHÔNG sửa migration đã phát hành; thêm migration mới (test ghim checksum sẽ đỏ nếu sửa).
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { SqliteDb } from "./sqlite";

export interface Migration { version: number; name: string; sql?: string; up?(db: SqliteDb): void }

/** Khác thiết kế mục 5 (có chủ ý, ghi ở NOTES/inbox-store.md):
 *  - items.routes: JSON mảng mọi "đường" đã thấy tin (để gộp giao hoán khi route của bản thắng thay route gốc).
 *  - items.channel / items.content_id: kênh và id của bản sao đang giữ nội dung (để chọn bản thắng xác định khi gộp).
 *  - conversations.external_key lưu HMAC của khóa nguồn (khóa toast suy từ tiêu đề = tên người gửi). */
const INIT_SQL = `
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL,
  app_version TEXT NOT NULL, checksum TEXT NOT NULL
) STRICT;

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

CREATE TABLE accounts (
  id          TEXT PRIMARY KEY,
  provider    TEXT NOT NULL,
  label_enc   BLOB,
  color       TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at  INTEGER NOT NULL
) STRICT;

CREATE TABLE sources (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  account_id  TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  channel     TEXT NOT NULL,
  reliability TEXT NOT NULL CHECK (reliability IN ('high','medium','best-effort')),
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  cursor      TEXT,
  cursor_at   INTEGER,
  created_at  INTEGER NOT NULL
) STRICT;

CREATE TABLE source_health (
  source_id            TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
  status               TEXT NOT NULL CHECK (status IN ('starting','ok','degraded','failing','needs-auth','disabled')),
  reason               TEXT,
  detail               TEXT,
  connection_mode      TEXT NOT NULL DEFAULT '',
  est_latency_ms       INTEGER,
  last_event_at        INTEGER,
  last_success_at      INTEGER,
  last_error_at        INTEGER,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  next_retry_at        INTEGER,
  updated_at           INTEGER NOT NULL
) STRICT;

CREATE TABLE conversations (
  id           TEXT PRIMARY KEY,
  source_id    TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  account_id   TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  external_key TEXT NOT NULL,
  key_quality  TEXT NOT NULL CHECK (key_quality IN ('exact','derived')),
  kind         TEXT NOT NULL,
  title_enc    BLOB,
  last_item_at INTEGER NOT NULL,
  muted_until  INTEGER,
  muted_forever INTEGER NOT NULL DEFAULT 0 CHECK (muted_forever IN (0,1)),
  pinned       INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0,1)),
  created_at   INTEGER NOT NULL,
  UNIQUE (source_id, external_key)
) STRICT;
CREATE INDEX idx_conv_last ON conversations(last_item_at DESC);

CREATE TABLE items (
  id            TEXT PRIMARY KEY,
  source_id     TEXT NOT NULL REFERENCES sources(id),
  account_id    TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  logical_source TEXT NOT NULL,
  route         TEXT NOT NULL,
  routes        TEXT NOT NULL,
  channels      TEXT NOT NULL,
  channel       TEXT NOT NULL,
  content_id    TEXT NOT NULL,
  reliability   TEXT NOT NULL CHECK (reliability IN ('high','medium','best-effort')),
  external_id   TEXT,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('message','mention','email','invite','reminder','agent','system','missed-call')),
  sender_key    TEXT,
  dedupe_key    TEXT NOT NULL,
  priority      INTEGER NOT NULL CHECK (priority BETWEEN 0 AND 4),
  score         INTEGER NOT NULL DEFAULT 0,
  state         TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new','seen','read','handled','dismissed')),
  state_at      INTEGER NOT NULL,
  snoozed_until INTEGER,
  silenced      INTEGER NOT NULL DEFAULT 0 CHECK (silenced IN (0,1)),
  remind_count  INTEGER NOT NULL DEFAULT 0,
  next_remind_at INTEGER,
  verdict       TEXT NOT NULL DEFAULT 'pending' CHECK (verdict IN ('pending','show','hold','inbox-only','silent')),
  sensitivity   TEXT NOT NULL DEFAULT 'none' CHECK (sensitivity IN ('none','otp','bank','credential','health','user-marked')),
  ai_eligible   INTEGER NOT NULL DEFAULT 1 CHECK (ai_eligible IN (0,1)),
  sensitive_until INTEGER,
  payload_enc   BLOB,
  payload_ver   INTEGER NOT NULL DEFAULT 1,
  received_at   INTEGER NOT NULL,
  source_ts     INTEGER,
  captured_at   INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  CHECK (sensitivity = 'none' OR ai_eligible = 0)
) STRICT;
CREATE UNIQUE INDEX uq_items_ext     ON items(source_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX idx_items_open          ON items(priority DESC, received_at DESC) WHERE state IN ('new','seen');
CREATE INDEX idx_items_rank          ON items(priority DESC, received_at DESC, id DESC);
CREATE INDEX idx_items_conv          ON items(conversation_id, received_at DESC);
CREATE INDEX idx_items_dedupe        ON items(dedupe_key, received_at);
CREATE INDEX idx_items_source        ON items(source_id, received_at DESC);
CREATE INDEX idx_items_expires       ON items(expires_at);
CREATE INDEX idx_items_snooze        ON items(snoozed_until) WHERE snoozed_until IS NOT NULL;
CREATE INDEX idx_items_remind        ON items(next_remind_at) WHERE next_remind_at IS NOT NULL;
CREATE INDEX idx_items_pending       ON items(captured_at) WHERE verdict = 'pending';
CREATE INDEX idx_items_hold          ON items(received_at) WHERE verdict = 'hold';
CREATE INDEX idx_items_captured      ON items(captured_at);
CREATE INDEX idx_items_sensitive     ON items(sensitive_until) WHERE sensitive_until IS NOT NULL;

CREATE TABLE item_aliases (
  alias_id TEXT PRIMARY KEY,
  item_id  TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  route    TEXT NOT NULL,
  seen_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_alias_item ON item_aliases(item_id);

CREATE TABLE decisions (
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  at         INTEGER NOT NULL,
  verdict    TEXT NOT NULL,
  surface    TEXT,
  priority   INTEGER NOT NULL,
  score      INTEGER NOT NULL,
  reasons    TEXT NOT NULL,
  ctx        TEXT NOT NULL,
  PRIMARY KEY (item_id, seq)
) STRICT, WITHOUT ROWID;

CREATE TABLE rules (
  id          TEXT PRIMARY KEY,
  origin      TEXT NOT NULL CHECK (origin IN ('builtin','user','learned')),
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  position    INTEGER NOT NULL,
  cond_json   TEXT NOT NULL,
  action_json TEXT NOT NULL,
  hits        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL, updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_rules_pos ON rules(origin, position);

CREATE TABLE mutes (
  id          INTEGER PRIMARY KEY,
  scope       TEXT NOT NULL CHECK (scope IN ('source','account','app','logical_source')),
  target      TEXT NOT NULL,
  mode        TEXT NOT NULL CHECK (mode IN ('snooze','mute')),
  until       INTEGER,
  reason      TEXT,
  created_at  INTEGER NOT NULL,
  UNIQUE (scope, target)
) STRICT;
CREATE INDEX idx_mutes_until ON mutes(until) WHERE until IS NOT NULL;

CREATE TABLE health_counters (
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  day       TEXT NOT NULL,
  metric    TEXT NOT NULL,
  value     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (source_id, day, metric)
) STRICT, WITHOUT ROWID;
`;

export const MIGRATIONS: Migration[] = [{ version: 1, name: "init", sql: INIT_SQL }];

export function migrationChecksum(m: Migration): string {
  return createHash("sha256").update((m.sql ?? m.up?.toString() ?? "").replace(/\r\n/g, "\n")).digest("hex");
}

export type MigrationErrorCode = "downgrade" | "checksum" | "failed" | "invalid";
export class MigrationError extends Error {
  constructor(readonly code: MigrationErrorCode, msg: string, readonly version?: number) {
    super(msg);
    this.name = "MigrationError";
  }
}

export interface MigrateOptions {
  appVersion: string;
  now: number;
  migrations?: Migration[];
  /** Thư mục sao lưu; không có ⇒ không sao lưu (vd :memory:). */
  backupDir?: string;
  /** Lệch checksum: true ⇒ ném (test), false ⇒ chỉ báo trong checksumWarnings (bản phát hành). Mặc định false. */
  strictChecksum?: boolean;
  keepBackups?: number;
}
export interface MigrateResult { from: number; to: number; applied: number[]; backup?: string; checksumWarnings: number[] }

export function userVersion(db: SqliteDb): number {
  return db.get<{ user_version: number }>("PRAGMA user_version")?.user_version ?? 0;
}

export async function migrate(db: SqliteDb, opts: MigrateOptions): Promise<MigrateResult> {
  const list = opts.migrations ?? MIGRATIONS;
  list.forEach((m, i) => {
    if (m.version !== i + 1 || (!m.sql && !m.up)) throw new MigrationError("invalid", `danh sách migration sai ở vị trí ${i}`);
  });
  const max = list.length;
  const from = userVersion(db);
  if (from > max) throw new MigrationError("downgrade", `dữ liệu hộp thư từ bản mới hơn (v${from} > v${max})`, from);

  const checksumWarnings: number[] = [];
  if (from > 0) {
    const rows = db.all<{ version: number; checksum: string }>("SELECT version, checksum FROM schema_migrations");
    for (const r of rows) {
      const m = list[r.version - 1];
      if (m && migrationChecksum(m) !== r.checksum) {
        if (opts.strictChecksum) throw new MigrationError("checksum", `checksum migration v${r.version} lệch`, r.version);
        checksumWarnings.push(r.version);
      }
    }
  }

  const pending = list.slice(from);
  let backup: string | undefined;
  if (pending.length && from > 0 && opts.backupDir) {
    mkdirSync(opts.backupDir, { recursive: true });
    backup = join(opts.backupDir, `inbox.db.bak-v${from}-${opts.now}`);
    await db.backup(backup);
    pruneBackups(opts.backupDir, opts.keepBackups ?? 2);
  }

  const applied: number[] = [];
  for (const m of pending) {
    try {
      db.tx(() => {
        if (m.sql) db.exec(m.sql);
        m.up?.(db);
        db.run(
          "INSERT INTO schema_migrations (version, name, applied_at, app_version, checksum) VALUES (?, ?, ?, ?, ?)",
          m.version, m.name, opts.now, opts.appVersion, migrationChecksum(m),
        );
        db.exec(`PRAGMA user_version = ${m.version}`);
      });
    } catch (e) {
      throw new MigrationError("failed", `migration v${m.version} (${m.name}) lỗi: ${(e as Error).message}`, m.version);
    }
    applied.push(m.version);
  }
  return { from, to: userVersion(db), applied, backup, checksumWarnings };
}

function pruneBackups(dir: string, keep: number): void {
  const files = readdirSync(dir)
    .filter((f) => f.startsWith("inbox.db.bak-"))
    .map((f) => ({ f, t: Number(f.split("-").pop()) || 0 }))
    .sort((a, b) => b.t - a.t || (a.f < b.f ? 1 : -1));
  for (const x of files.slice(keep)) { try { unlinkSync(join(dir, x.f)); } catch { /* bỏ qua */ } }
}
