// Kho hộp thư (NOTES/inbox-design.md mục 4–10). Ghi trước, hiển thị sau: mọi item vào DB với verdict "pending"
// TRƯỚC khi lớp quyết định chạy; con trỏ đồng bộ nguồn cập nhật CÙNG giao dịch với item.
// KHÔNG import electron: safeStorage đi qua KeyWrapper tiêm vào. KHÔNG import vùng core (trừ kiểu hợp đồng đã chốt).
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type {
  CaptureChannel, Conversation, ConversationKind, Decision, DecisionSummary, DeepLink, HealthCounters, InboxItem,
  InboxKind, InboxPayload, ItemState, Reliability, Sensitivity, SourceHealth, Verdict,
} from "../../core/inbox-types";
import type { Priority } from "../../core/activity";
import { bareRoute } from "../../core/inbox-normalize";
import type { InboxCounts, InboxQuery } from "../../core/inbox-ipc";
import { openSqlite, isBusyError, isCorruptError, type SqliteDb, type SqlValue } from "./sqlite";
import { migrate, userVersion, MigrationError, type Migration } from "./migrations";
import { InboxCipher, KeyBusyError, KeyUnavailableError, aadFor, createKeyFile, deleteKeyFile, randomKey, readKeyFile, type KeyMaterial, type KeyWrapper } from "./crypto";
import { SearchIndex, foldText } from "./search";

// ---------------------------------------------------------------- Kiểu công khai

/**
 * Tin ĐÃ CHUẨN HÓA (đầu ra của normalize/classify ở core) — đầu vào duy nhất của InboxStore.
 * Chữ thô (raw.title/body) không tới đây; `matchText` chỉ dùng trong RAM để tính khóa gộp rồi bỏ.
 */
export interface IngestInput {
  /** Nguồn thực (instance): "windows-toast", "gmail:acc_k3x9". */
  sourceId: string;
  channel: CaptureChannel;
  reliability: Reliability;
  /** AUMID với toast; bỏ trống với nguồn khác. route = sourceId + "|" + routeHint. */
  routeHint?: string;
  /** Nguồn LOGIC để gộp trùng ("zalo", "gmail"…). */
  logicalSource: string;
  accountId?: string;
  /** Id ổn định phía nguồn. Có ⇒ id item = sha256("v1|sourceId|externalId")[0:32] (lũy đẳng qua phiên). */
  externalId?: string;
  kind: InboxKind;
  /** epoch ms UTC; store kẹp ≤ now + 60 s. */
  receivedAt: number;
  sourceTs?: number;
  sender?: { name: string; handle?: string; vip?: boolean; aliasGroupId?: string };
  /** Chữ để so khớp (tiêu đề + nội dung, chưa cần fold). Store tự fold, bỏ "…" cuối, lấy 48 ký tự đầu, rồi HMAC. KHÔNG lưu. */
  matchText: string;
  /** Đã qua redact + cắt (core làm). Store cắt thêm: title ≤ 200, preview ≤ 200. Bị ép "" khi nhạy cảm. */
  title: string;
  preview: string;
  /** key: khóa cuộc trò chuyện phía nguồn (store HMAC trước khi lưu); title: tên hiển thị (mã hóa). */
  conversation?: { key: string; kind: ConversationKind; keyQuality: "exact" | "derived"; title?: string };
  deepLink?: DeepLink;
  actions?: InboxItem["actions"];
  priority: Priority;
  score?: number;
  sensitivity: Sensitivity;
  /** Mặc định true khi sensitivity="none"; luôn bị ép false khi nhạy cảm (CHECK trong DB). */
  aiEligible?: boolean;
  /** Mã OTP: CHỈ giữ trong RAM đến sensitiveUntil, không bao giờ ghi DB. */
  otpCode?: string;
  /** Nơi gửi mã (đã suy ra được; không bịa). Cũng CHỈ ở RAM cùng vòng đời với `otpCode`. */
  otpIssuer?: string;
  /** Hạn xóa nội dung nhạy cảm; mặc định receivedAt + 10 phút. */
  sensitiveUntil?: number;
  alreadyReadAtSource?: boolean;
  /** Siêu dữ liệu đã chuẩn hóa (mã hóa trong payload); không bao giờ chứa token/khóa. */
  extra?: Record<string, string>;
}

export type IngestOutcome = "stored" | "merged" | "replayed" | "rejected";
export interface IngestResult {
  outcome: IngestOutcome;
  itemId?: string;
  /** true chỉ khi đã COMMIT xuống file (chế độ disk). Chế độ RAM: false ⇒ nguồn KHÔNG nên xóa toast. */
  durable: boolean;
  rejectCode?: string;
}

export type StoredItem = InboxItem & {
  routes: string[];
  conversationTitle?: string;
  /** Payload hỏng/giả mạo: title = UNDECRYPTABLE_TITLE, cột bản rõ vẫn dùng được. */
  decryptError?: true;
};

export interface ExportRecord {
  id: string; aliases: string[]; sourceId: string; logicalSource: string; kind: InboxKind; channels: CaptureChannel[]; routes: string[];
  externalId?: string; conversationId?: string; conversationTitle?: string; senderName?: string;
  title: string; preview: string; receivedAt: number; priority: number; state: ItemState; verdict: Verdict;
  sensitivity: Sensitivity; silenced: boolean; snoozedUntil?: number;
}

export type MemoryReason = "persist-off" | "key-unavailable" | "locked" | "db-error" | "downgrade" | "migration-failed";

export interface RetentionPolicy {
  messageDays: number;        // message/mention/email/system/missed-call
  calendarDays: number;       // invite/reminder
  agentDays: number;
  sensitiveMetaHours: number; // hàng của tin nhạy cảm
  sensitiveContentMs: number; // OTP trong RAM / payload nhạy cảm
}
export const DEFAULT_RETENTION: RetentionPolicy = { messageDays: 7, calendarDays: 30, agentDays: 7, sensitiveMetaHours: 24, sensitiveContentMs: 10 * 60_000 };

export interface InboxStoreOptions {
  /** false ⇒ chế độ RAM (":memory:", cùng mã). */
  persist: boolean;
  /** Thư mục dữ liệu hộp thư: <DATA_DIR>/inbox. */
  dir?: string;
  keyWrapper?: KeyWrapper;
  now?: () => number;
  /** Ngày "YYYY-MM-DD" cho bộ đếm; mặc định giờ địa phương. */
  dayOf?: (ms: number) => string;
  appVersion?: string;
  retention?: Partial<RetentionPolicy>;
  maxItems?: number;
  busyTimeoutMs?: number;
  /** Chỉ cho test: thay cách đọc inbox.key (giả lập tệp bị giữ). */
  readKey?: (path: string) => string;
  /** Chỉ cho test. */
  migrations?: Migration[];
  strictChecksum?: boolean;
}

export interface PurgeResult { sensitiveCleared: number; expired: number; expiredUnseen: number; evicted: number; overCap: boolean }
export type MuteScope = "source" | "account" | "app" | "logical_source";
export interface MuteEntry { scope: MuteScope; target: string; mode: "snooze" | "mute"; until?: number }

export const UNDECRYPTABLE_TITLE = "(không giải mã được)";
export const DB_FILE = "inbox.db";
export const KEY_FILE = "inbox.key";
export const BACKUP_DIR = "backups";
const CHECK_EVERY_MS = 7 * 86_400_000;

// ---------------------------------------------------------------- Hằng/kiểm tra

const KINDS: ReadonlySet<string> = new Set(["message", "mention", "email", "invite", "reminder", "agent", "system", "missed-call"]);
const CHANNELS: ReadonlySet<string> = new Set(["windows-toast", "api", "imap", "ical", "hook", "browser-ext", "internal", "plugin"]);
const RELIAB: ReadonlySet<string> = new Set(["high", "medium", "best-effort"]);
const SENS: ReadonlySet<string> = new Set(["none", "otp", "bank", "credential", "health", "user-marked"]);
const STATES: ReadonlySet<string> = new Set(["new", "seen", "read", "handled", "dismissed"]);
const VERDICTS: ReadonlySet<string> = new Set(["show", "hold", "inbox-only", "silent"]);
const RANK: Record<string, number> = { api: 7, imap: 6, hook: 5, plugin: 4, ical: 3, "browser-ext": 2, "windows-toast": 1, internal: 0 };
const MERGE_WINDOW_MS = 90_000;
const FUTURE_CLAMP_MS = 60_000;
const DECISIONS_KEEP = 20;
const COUNTER_KEEP_DAYS = 90;
const PURGE_BATCH = 500;
const DAY_MS = 86_400_000;

const sha32 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex").slice(0, 32);
const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const union = (a: string[], b: string): string[] => (a.includes(b) ? a : [...a, b].sort());
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** Chữ so khớp: fold, bỏ "…"/"..." cuối, gộp khoảng trắng, 48 ký tự đầu (mục 6.1). */
export function matchKeyText(s: string): string {
  return foldText(s).replace(/(…|\.{3})+$/u, "").trim().slice(0, 48);
}

function validate(d: IngestInput): string | null {
  if (!d || typeof d.sourceId !== "string" || !d.sourceId) return "missing-source";
  if (!KINDS.has(d.kind)) return "bad-kind";
  if (!CHANNELS.has(d.channel)) return "bad-channel";
  if (!RELIAB.has(d.reliability)) return "bad-reliability";
  if (typeof d.receivedAt !== "number" || !Number.isFinite(d.receivedAt) || d.receivedAt <= 0) return "bad-time";
  if (!Number.isInteger(d.priority) || d.priority < 0 || d.priority > 4) return "bad-priority";
  if (!SENS.has(d.sensitivity)) return "bad-sensitivity";
  if (typeof d.logicalSource !== "string" || !d.logicalSource) return "missing-logical-source";
  if (typeof d.title !== "string" || typeof d.preview !== "string" || typeof d.matchText !== "string") return "bad-text";
  if (d.externalId !== undefined && (typeof d.externalId !== "string" || !d.externalId || d.externalId.length > 512)) return "bad-external-id";
  return null;
}

interface ItemRow {
  id: string; source_id: string; account_id: string | null; logical_source: string; route: string; routes: string; channels: string;
  channel: string; content_id: string; reliability: string; external_id: string | null; conversation_id: string | null; kind: string;
  sender_key: string | null; dedupe_key: string; priority: number; score: number; state: string; state_at: number;
  snoozed_until: number | null; silenced: number; remind_count: number; next_remind_at: number | null; verdict: string;
  sensitivity: string; ai_eligible: number; sensitive_until: number | null; payload_enc: Uint8Array | null;
  received_at: number; source_ts: number | null; captured_at: number; expires_at: number;
}
interface Keys { id: string; route: string; senderKey: string | null; dedupeKey: string; receivedAt: number }

// ---------------------------------------------------------------- InboxStore

export class InboxStore {
  /** Vì sao hộp thư cũ bị để riêng: không mở được khóa, hay tệp DB hỏng. */
  public orphanReason?: "key" | "corrupt";
  private readonly codes = new Map<string, { code: string; until: number; issuer?: string }>();
  private readonly convTitles = new Map<string, string | undefined>();
  private readonly index: SearchIndex;
  private readonly now: () => number;
  private readonly dayOf: (ms: number) => string;
  private readonly retention: RetentionPolicy;
  private readonly maxItems: number;

  private constructor(
    private sql: SqliteDb,
    private cipher: InboxCipher,
    /** "disk": DB file đã mã hóa cột. "memory": RAM, mất khi tắt app (island phải cảnh báo). */
    public mode: "disk" | "memory",
    private readonly opts: InboxStoreOptions,
    public memoryReason?: MemoryReason,
    /** Đường dẫn DB cũ đã đổi tên .orphan-* (khóa mất/không giải mã được): hiện thông báo "hộp thư cũ không đọc được". */
    public orphanedTo?: string,
    public readonly migrationWarnings: number[] = [],
  ) {
    if (orphanedTo) this.orphanReason = "key";
    this.now = opts.now ?? Date.now;
    this.dayOf = opts.dayOf ?? localDay;
    this.retention = { ...DEFAULT_RETENTION, ...opts.retention };
    this.maxItems = opts.maxItems ?? 20_000;
    this.index = new SearchIndex(() => this.indexSource(), { now: this.now });
  }

  // ------------------------------------------------------------ Mở / đóng

  /** Mở kho. DB hỏng hẳn (không phải SQLite, trang hỏng) ⇒ đổi tên giữ lại, dựng DB mới trên đĩa thay vì kẹt ở RAM mọi lần mở sau. */
  static async open(o: InboxStoreOptions): Promise<InboxStore> {
    try { return await InboxStore.tryOpen(o); } catch (e) {
      if (!isCorruptError(e) || !o.dir) return InboxStore.openMemory(o, "db-error");
      try {
        const to = orphanFiles(o.dir, (o.now ?? Date.now)(), false);
        const s = await InboxStore.tryOpen(o);
        s.orphanedTo = to; s.orphanReason = "corrupt";
        return s;
      } catch { return InboxStore.openMemory(o, "db-error"); }
    }
  }

  private static async tryOpen(o: InboxStoreOptions): Promise<InboxStore> {
    const now = o.now ?? Date.now;
    if (!o.persist || !o.dir) return InboxStore.openMemory(o, "persist-off");
    const wrapper = o.keyWrapper;
    let avail = false;
    try { avail = !!(await wrapper?.available()); } catch { avail = false; }
    if (!wrapper || !avail) return InboxStore.openMemory(o, "key-unavailable");

    const dir = o.dir;
    const dbPath = join(dir, DB_FILE);
    const keyPath = join(dir, KEY_FILE);
    const openDb = () => openSqlite(dbPath, { timeoutMs: o.busyTimeoutMs ?? 2000 });
    let db: SqliteDb | undefined;
    let orphanedTo: string | undefined;
    try {
      mkdirSync(dir, { recursive: true });
      // 1) Chiếm khóa DB TRƯỚC mọi thao tác đổi tên/ghi khóa (tiến trình thứ hai không được đụng dữ liệu của tiến trình đầu).
      try { db = openDb(); } catch (e) { if (isCorruptError(e)) throw e; return InboxStore.openMemory(o, isBusyError(e) ? "locked" : "db-error"); }

      // 2) Khóa dữ liệu. Không mở được ⇒ DB cũ thành .orphan-*, KHÔNG BAO GIỜ rơi về bản rõ.
      let km: KeyMaterial | null = null;
      let keyBroken = false;
      try { km = await readKeyFile(keyPath, wrapper, o.readKey); } catch (e) {
        if (e instanceof KeyBusyError) { db.close(); return InboxStore.openMemory(o, "locked"); }
        if (!(e instanceof KeyUnavailableError)) throw e;
        keyBroken = true;
      }
      if (!km) {
        if (keyBroken || userVersion(db) > 0) {
          db.close();
          orphanedTo = orphanFiles(dir, now(), keyBroken);
          db = openDb();
        }
        try { km = await createKeyFile(keyPath, wrapper); } catch { db.close(); return InboxStore.openMemory(o, "key-unavailable"); }
      }

      // 3) Migration (sao lưu trước khi nâng; chặn hạ cấp).
      let warnings: number[];
      try { warnings = await InboxStore.runMigrations(db, o, join(dir, BACKUP_DIR)); } catch (e) {
        db.close();
        if (isCorruptError(e)) throw e;
        const code = e instanceof MigrationError ? e.code : "";
        return InboxStore.openMemory(o, code === "downgrade" ? "downgrade" : code === "failed" ? "migration-failed" : "db-error");
      }

      // 4) Kiểm khóa khớp DB (DEK đúng nhưng DB của khóa khác ⇒ mồ côi DB, giữ khóa).
      let cipher = new InboxCipher(km, ensureInstallId(db));
      if (!checkKey(db, cipher)) {
        cipher.dispose();
        db.close();
        orphanedTo = orphanFiles(dir, now(), false);
        db = openDb();
        warnings = await InboxStore.runMigrations(db, o, join(dir, BACKUP_DIR));
        cipher = new InboxCipher(km, ensureInstallId(db));
        checkKey(db, cipher);
      }
      km.dek.fill(0);
      return new InboxStore(db, cipher, "disk", o, undefined, orphanedTo, warnings);
    } catch (e) {
      try { db?.close(); } catch { /* */ }
      if (isCorruptError(e)) throw e;
      return InboxStore.openMemory(o, "db-error");
    }
  }

  private static async runMigrations(db: SqliteDb, o: InboxStoreOptions, backupDir?: string): Promise<number[]> {
    const r = await migrate(db, {
      appVersion: o.appVersion ?? "0.0.0", now: (o.now ?? Date.now)(), migrations: o.migrations, backupDir, strictChecksum: o.strictChecksum,
    });
    return r.checksumWarnings;
  }

  private static async openMemory(o: InboxStoreOptions, reason: MemoryReason): Promise<InboxStore> {
    const db = openSqlite(":memory:");
    await InboxStore.runMigrations(db, { ...o, migrations: o.migrations && reason !== "downgrade" && reason !== "migration-failed" ? o.migrations : undefined });
    const km = randomKey();
    const cipher = new InboxCipher(km, ensureInstallId(db));
    km.dek.fill(0);
    checkKey(db, cipher);
    return new InboxStore(db, cipher, "memory", o, reason);
  }

  close(): void {
    this.index.drop();
    this.codes.clear();
    this.convTitles.clear();
    this.sql.close();
    this.cipher.dispose();
  }

  /** Xóa toàn bộ dữ liệu hộp thư (mục 7): xóa hàng + checkpoint + VACUUM, xóa file DB/WAL/SHM/sao lưu/mồ côi, crypto-shred khóa, mở DB mới. */
  async wipe(): Promise<void> {
    this.index.drop();
    this.codes.clear();
    this.convTitles.clear();
    try {
      this.sql.exec("DELETE FROM items; DELETE FROM conversations; DELETE FROM health_counters; DELETE FROM source_health; DELETE FROM sources; DELETE FROM accounts; DELETE FROM mutes; DELETE FROM rules; DELETE FROM meta;");
      if (this.mode === "disk") this.sql.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
    } catch { /* vẫn xóa file bên dưới */ }
    this.sql.close();
    this.cipher.dispose();
    const o = this.opts;
    if (this.mode === "disk" && o.dir) {
      for (const f of readdirSync(o.dir)) if (f.startsWith(DB_FILE)) rmSync(join(o.dir, f), { force: true });
      rmSync(join(o.dir, BACKUP_DIR), { recursive: true, force: true });
      deleteKeyFile(join(o.dir, KEY_FILE));
      for (const f of readdirSync(o.dir)) if (f.startsWith(KEY_FILE + ".orphan-")) rmSync(join(o.dir, f), { force: true });
    }
    const fresh = this.mode === "disk" ? await InboxStore.open(o) : await InboxStore.openMemory(o, this.memoryReason ?? "persist-off");
    this.adopt(fresh);
    this.orphanedTo = undefined; this.orphanReason = undefined;
  }

  /** Chuyển ruột của kho mới sang đối tượng hiện tại (người gọi giữ tham chiếu cũ). */
  private adopt(fresh: InboxStore): void {
    this.sql = fresh.sql;
    this.cipher = fresh.cipher;
    this.mode = fresh.mode;
    this.memoryReason = fresh.memoryReason;
  }

  /** `integrity_check` báo hỏng: thử dựng lại chỉ mục trước (không mất gì); vẫn hỏng thì để DB cũ sang một bên và mở DB mới. */
  async repair(): Promise<"reindexed" | "rebuilt"> {
    try { this.sql.exec("REINDEX"); if (this.integrityCheck() === "ok") return "reindexed"; } catch { /* hỏng nặng hơn chỉ mục */ }
    if (this.mode !== "disk" || !this.opts.dir) return "rebuilt";
    this.index.drop(); this.convTitles.clear();
    try { this.sql.close(); } catch { /* đã hỏng */ }
    this.cipher.dispose();
    let to: string | undefined;
    try { to = orphanFiles(this.opts.dir, this.now(), false); } catch { /* tệp đang bị giữ: mở lại như cũ, lần khởi động sau thử tiếp */ }
    this.adopt(await InboxStore.open(this.opts));
    if (to) { this.orphanedTo = to; this.orphanReason = "corrupt"; }
    return "rebuilt";
  }

  // ------------------------------------------------------------ Nhập (TXN A)

  /** Ghi một tin. Trả SAU commit. Dữ liệu hỏng ⇒ "rejected" (đã đếm), không ném. Lỗi DB ⇒ ném (người gọi chuyển RAM). */
  ingest(d: IngestInput): IngestResult {
    return this.sql.tx(() => this.ingestOne(d));
  }

  /** Ghi một lô + (tùy chọn) con trỏ đồng bộ trong CÙNG giao dịch: hoặc cả hai, hoặc không gì cả. */
  ingestBatch(sourceId: string, inputs: IngestInput[], opts: { cursor?: string } = {}): IngestResult[] {
    return this.sql.tx(() => {
      const out = inputs.map((d) => this.ingestOne(d));
      if (opts.cursor !== undefined) {
        const first = inputs.find((x) => x && x.sourceId === sourceId);
        this.ensureSource(sourceId, first?.channel ?? "internal", first?.reliability ?? "best-effort");
        this.sql.run("UPDATE sources SET cursor = ?, cursor_at = ? WHERE id = ?", opts.cursor, this.now(), sourceId);
      }
      return out;
    });
  }

  /** Đếm một tin nguồn đã nhận nhưng core không chuẩn hóa được (received + rejected:<code>). */
  countRejected(sourceId: string, code: string): void {
    this.sql.tx(() => {
      const src = sourceId || "inbox";
      const day = this.dayOf(this.now());
      this.ensureSource(src, "internal", "best-effort");
      this.inc(src, day, "received"); this.inc(src, day, "rejected"); this.inc(src, day, `rejected:${code}`);
    });
  }

  cursor(sourceId: string): string | undefined {
    return this.sql.get<{ cursor: string | null }>("SELECT cursor FROM sources WHERE id = ?", sourceId)?.cursor ?? undefined;
  }

  private get durable(): boolean { return this.mode === "disk"; }

  private ingestOne(d: IngestInput): IngestResult {
    const now = this.now();
    const day = this.dayOf(now);
    const src = d && typeof d.sourceId === "string" && d.sourceId ? d.sourceId : "inbox";
    this.ensureSource(src, d && CHANNELS.has(d.channel) ? d.channel : "internal", d && RELIAB.has(d.reliability) ? d.reliability : "best-effort");
    this.inc(src, day, "received");
    const bad = validate(d);
    if (bad) {
      this.inc(src, day, "rejected");
      this.inc(src, day, `rejected:${bad}`);
      return { outcome: "rejected", durable: this.durable, rejectCode: bad };
    }
    const k = this.keysOf(d, now);
    const existing = this.resolveId(k.id);
    if (existing) {
      this.touchReplay(existing, d, k, now);
      this.inc(src, day, "replayed");
      return { outcome: "replayed", itemId: existing, durable: this.durable };
    }
    // Gộp theo nội dung chỉ dành cho một tin thấy qua hai đường. Sự kiện agent chỉ có một đường và có id riêng: hai phiên khác nhau
    // (VS Code và terminal) xin cùng một quyền là HAI việc, gộp lại là mất một yêu cầu.
    if (d.sensitivity === "none" && d.sourceId !== "agent") {
      const cands = this.sql.all<{ id: string; routes: string }>(
        "SELECT id, routes FROM items WHERE dedupe_key = ? AND sensitivity = 'none' AND received_at BETWEEN ? AND ? ORDER BY received_at ASC, id ASC",
        k.dedupeKey, k.receivedAt - MERGE_WINDOW_MS, k.receivedAt + MERGE_WINDOW_MS,
      );
      // Hai trang web trên cùng một trình duyệt vẫn là CÙNG một đường (không gộp theo nội dung).
      const cand = cands.find((c) => !(JSON.parse(c.routes) as string[]).some((r) => bareRoute(r) === bareRoute(k.route)));
      if (cand) {
        this.mergeInto(cand.id, d, k, now);
        this.inc(src, day, "merged");
        return { outcome: "merged", itemId: cand.id, durable: this.durable };
      }
    }
    this.insertItem(d, k, now);
    this.inc(src, day, "stored_new");
    return { outcome: "stored", itemId: k.id, durable: this.durable };
  }

  private keysOf(d: IngestInput, now: number): Keys {
    const sensitive = d.sensitivity !== "none";
    const route = d.routeHint ? `${d.sourceId}|${d.routeHint}` : d.sourceId;
    const senderNorm = d.sender ? `${foldText(d.sender.name ?? "")}|${foldText(d.sender.handle ?? "")}` : "|";
    const senderKey = d.sender && !sensitive ? this.cipher.hmac("sender", senderNorm) : null;
    const textNorm = sensitive ? `[sensitive]${d.logicalSource}` : matchKeyText(d.matchText);
    const dedupeKey = this.cipher.hmac("dedupe", `${d.logicalSource}\0${senderNorm}\0${textNorm}`);
    const id = d.externalId
      ? sha32(`v1|${d.sourceId}|${d.externalId}`)
      : sha32(`v1|${d.sourceId}|${senderKey ?? ""}|${this.cipher.hmac("id", foldText(d.matchText))}|${Math.floor(d.receivedAt / 1000)}`);
    return { id, route, senderKey, dedupeKey, receivedAt: Math.min(d.receivedAt, now + FUTURE_CLAMP_MS) };
  }

  /** id hoặc alias → id item. */
  private resolveId(id: string): string | undefined {
    const a = this.sql.get<{ item_id: string }>("SELECT item_id FROM item_aliases WHERE alias_id = ?", id);
    if (a) return a.item_id;
    return this.sql.get<{ id: string }>("SELECT id FROM items WHERE id = ?", id)?.id;
  }

  private payloadOf(d: IngestInput): InboxPayload {
    if (d.sensitivity !== "none") {
      // Nhạy cảm: không lưu chữ, không người gửi, không tên cuộc trò chuyện; chỉ tên app + cờ.
      return { v: 1, title: "", preview: "", deepLink: d.deepLink ?? { kind: "none" }, actions: d.actions ?? [], extra: { app: d.logicalSource } };
    }
    const extra: Record<string, string> = { ...(d.extra ?? {}) };
    if (d.sender?.vip) extra.vip = "1";
    return {
      v: 1,
      sender: d.sender ? { name: d.sender.name, handle: d.sender.handle, aliasGroupId: d.sender.aliasGroupId } : undefined,
      conversationTitle: d.conversation?.title,
      title: cut(d.title, 200), preview: cut(d.preview, 200),
      deepLink: d.deepLink ?? { kind: "none" }, actions: d.actions ?? [],
      extra: Object.keys(extra).length ? extra : undefined,
    };
  }

  private sealPayload(id: string, p: InboxPayload): Uint8Array {
    return this.cipher.seal(aadFor("items", "payload_enc", id), JSON.stringify(p));
  }

  private expiresFor(kind: string, receivedAt: number, sensitive: boolean): number {
    const r = this.retention;
    if (sensitive) return receivedAt + r.sensitiveMetaHours * 3_600_000;
    const days = kind === "invite" || kind === "reminder" ? r.calendarDays : kind === "agent" ? r.agentDays : r.messageDays;
    return receivedAt + days * DAY_MS;
  }

  private insertItem(d: IngestInput, k: Keys, now: number): void {
    const sensitive = d.sensitivity !== "none";
    if (d.accountId) this.ensureAccount(d.accountId, d.logicalSource, now);
    const convId = sensitive ? null : this.upsertConversation(d, k.receivedAt, now);
    const sensitiveUntil = sensitive ? (d.sensitiveUntil ?? k.receivedAt + this.retention.sensitiveContentMs) : null;
    const state: ItemState = d.alreadyReadAtSource ? "read" : "new";
    const payload = this.payloadOf(d);
    this.sql.run(
      `INSERT INTO items (id, source_id, account_id, logical_source, route, routes, channels, channel, content_id, reliability, external_id,
         conversation_id, kind, sender_key, dedupe_key, priority, score, state, state_at, verdict, sensitivity, ai_eligible, sensitive_until,
         payload_enc, received_at, source_ts, captured_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`,
      k.id, d.sourceId, d.accountId ?? null, d.logicalSource, k.route, JSON.stringify([k.route]), JSON.stringify([d.channel]), d.channel, k.id,
      d.reliability, d.externalId ?? null, convId, d.kind, k.senderKey, k.dedupeKey, d.priority, Math.round(d.score ?? 0), state, now,
      d.sensitivity, sensitive ? 0 : d.aiEligible === false ? 0 : 1, sensitiveUntil,
      this.sealPayload(k.id, payload), k.receivedAt, d.sourceTs ?? null, now, this.expiresFor(d.kind, k.receivedAt, sensitive),
    );
    this.rememberOtp(k.id, d, sensitiveUntil);
    if (!sensitive) this.index.upsert(k.id, this.searchText(payload));
  }

  /** Bản thắng khi gộp: kênh hạng cao hơn; hòa ⇒ bản có externalId; hòa tiếp ⇒ id nhỏ hơn (giao hoán). */
  private static better(a: { channel: string; ext: boolean; id: string }, b: { channel: string; ext: boolean; id: string }): boolean {
    const ra = RANK[a.channel] ?? 0, rb = RANK[b.channel] ?? 0;
    if (ra !== rb) return ra > rb;
    if (a.ext !== b.ext) return a.ext;
    return a.id < b.id;
  }

  private mergeInto(itemId: string, d: IngestInput, k: Keys, now: number): void {
    const row = this.sql.get<ItemRow>("SELECT * FROM items WHERE id = ?", itemId)!;
    this.sql.run("INSERT INTO item_aliases (alias_id, item_id, route, seen_at) VALUES (?, ?, ?, ?)", k.id, itemId, k.route, now);
    if (d.accountId) this.ensureAccount(d.accountId, d.logicalSource, now);
    const dConv = this.upsertConversation(d, k.receivedAt, now);
    const channels = union(JSON.parse(row.channels) as string[], d.channel);
    const routes = union(JSON.parse(row.routes) as string[], k.route);
    const receivedAt = Math.min(row.received_at, k.receivedAt);
    const state = d.alreadyReadAtSource && (row.state === "new" || row.state === "seen") ? "read" : row.state;
    const stateAt = state !== row.state ? now : row.state_at;
    const wins = InboxStore.better({ channel: d.channel, ext: !!d.externalId, id: k.id }, { channel: row.channel, ext: row.external_id !== null, id: row.content_id });
    const aiEligible = row.ai_eligible === 1 && d.aiEligible !== false ? 1 : 0;
    // Không đụng remind_count/next_remind_at/snooze/silenced/verdict: không nhắc hai lần, không hồi sinh tin đã xử lý.
    if (wins) {
      const p = this.payloadOf(d);
      this.sql.run(
        `UPDATE items SET source_id = ?, account_id = ?, route = ?, channel = ?, content_id = ?, reliability = ?, external_id = ?,
           conversation_id = ?, kind = ?, sender_key = ?, payload_enc = ?, source_ts = ?,
           routes = ?, channels = ?, received_at = ?, priority = MAX(priority, ?), score = MAX(score, ?), state = ?, state_at = ?,
           ai_eligible = ?, expires_at = ? WHERE id = ?`,
        d.sourceId, d.accountId ?? null, k.route, d.channel, k.id, d.reliability, d.externalId ?? null,
        dConv, d.kind, k.senderKey, this.sealPayload(itemId, p), d.sourceTs ?? null,
        JSON.stringify(routes), JSON.stringify(channels), receivedAt, d.priority, Math.round(d.score ?? 0), state, stateAt,
        aiEligible, this.expiresFor(d.kind, receivedAt, false), itemId,
      );
      this.index.upsert(itemId, this.searchText(p));
    } else {
      this.sql.run(
        `UPDATE items SET routes = ?, channels = ?, received_at = ?, priority = MAX(priority, ?), score = MAX(score, ?), state = ?, state_at = ?,
           ai_eligible = ?, expires_at = ? WHERE id = ?`,
        JSON.stringify(routes), JSON.stringify(channels), receivedAt, d.priority, Math.round(d.score ?? 0), state, stateAt,
        aiEligible, this.expiresFor(row.kind, receivedAt, false), itemId,
      );
    }
  }

  private touchReplay(itemId: string, d: IngestInput, k: Keys, now: number): void {
    const row = this.sql.get<Pick<ItemRow, "channels" | "routes" | "state" | "sensitive_until">>("SELECT channels, routes, state, sensitive_until FROM items WHERE id = ?", itemId)!;
    const ch0 = JSON.parse(row.channels) as string[], rt0 = JSON.parse(row.routes) as string[];
    const channels = union(ch0, d.channel), routes = union(rt0, k.route);
    const read = d.alreadyReadAtSource && (row.state === "new" || row.state === "seen");
    if (channels !== ch0 || routes !== rt0 || read) {
      this.sql.run(
        "UPDATE items SET channels = ?, routes = ?, state = CASE WHEN ? THEN 'read' ELSE state END, state_at = CASE WHEN ? THEN ? ELSE state_at END WHERE id = ?",
        JSON.stringify(channels), JSON.stringify(routes), read ? 1 : 0, read ? 1 : 0, now, itemId,
      );
    }
    if (d.sensitivity !== "none" && !this.codes.has(itemId)) this.rememberOtp(itemId, d, row.sensitive_until);
  }

  private rememberOtp(itemId: string, d: IngestInput, until: number | null): void {
    if (d.sensitivity === "none" || !d.otpCode || until === null || until <= this.now()) return;
    this.codes.set(itemId, { code: d.otpCode, until, ...(d.otpIssuer ? { issuer: d.otpIssuer } : {}) });
  }

  private upsertConversation(d: IngestInput, receivedAt: number, now: number): string | null {
    if (!d.conversation || !d.conversation.key || d.sensitivity !== "none") return null;
    const ek = this.cipher.hmac("conv", d.conversation.key);
    const id = sha32(`v1|conv|${d.sourceId}|${ek}`);
    const exists = this.sql.get<{ id: string }>("SELECT id FROM conversations WHERE id = ?", id);
    if (exists) {
      this.sql.run("UPDATE conversations SET last_item_at = MAX(last_item_at, ?) WHERE id = ?", receivedAt, id);
      // Phiên agent đổi tên giữa chừng (tên tự đặt tới sau, "#2"): hộp thư theo tên mới, không kẹt tên của tin đầu.
      if (d.conversation.kind === "agent-session" && d.conversation.title) {
        this.sql.run("UPDATE conversations SET title_enc = ? WHERE id = ?", this.cipher.seal(aadFor("conversations", "title_enc", id), d.conversation.title), id);
        this.convTitles.delete(id);
      }
    } else {
      const title = d.conversation.title ? this.cipher.seal(aadFor("conversations", "title_enc", id), d.conversation.title) : null;
      this.sql.run(
        "INSERT INTO conversations (id, source_id, account_id, external_key, key_quality, kind, title_enc, last_item_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, d.sourceId, d.accountId ?? null, ek, d.conversation.keyQuality === "exact" ? "exact" : "derived", d.conversation.kind ?? "unknown", title, receivedAt, now,
      );
    }
    return id;
  }

  private ensureSource(id: string, channel: string, reliability: string): void {
    this.sql.run(
      "INSERT OR IGNORE INTO sources (id, type, channel, reliability, created_at) VALUES (?, ?, ?, ?, ?)",
      id, id.split(":")[0] ?? id, channel, reliability, this.now(),
    );
  }

  private ensureAccount(id: string, provider: string, now: number): void {
    this.sql.run("INSERT OR IGNORE INTO accounts (id, provider, created_at) VALUES (?, ?, ?)", id, provider, now);
  }

  private inc(sourceId: string, day: string, metric: string, by = 1): void {
    if (by === 0) return;
    this.sql.run(
      "INSERT INTO health_counters (source_id, day, metric, value) VALUES (?, ?, ?, ?) ON CONFLICT(source_id, day, metric) DO UPDATE SET value = value + excluded.value",
      sourceId, day, metric, by,
    );
  }

  // ------------------------------------------------------------ Quyết định (TXN B)

  /** Ghi quyết định cho item (hoặc alias). seq tăng liên tục; giữ ≤ 20 dòng/item. verdict ĐẦU TIÊN tăng decided_*. */
  recordDecision(idOrAlias: string, d: Omit<Decision, "seq">): Decision {
    if (!VERDICTS.has(d.verdict)) throw new Error(`verdict không hợp lệ: ${d.verdict}`);
    return this.sql.tx(() => {
      const id = this.resolveId(idOrAlias);
      if (!id) throw new Error("không có item");
      const row = this.sql.get<{ verdict: string; source_id: string; captured_at: number }>("SELECT verdict, source_id, captured_at FROM items WHERE id = ?", id)!;
      const seq = (this.sql.get<{ m: number | null }>("SELECT MAX(seq) m FROM decisions WHERE item_id = ?", id)?.m ?? 0) + 1;
      this.sql.run(
        "INSERT INTO decisions (item_id, seq, at, verdict, surface, priority, score, reasons, ctx) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id, seq, d.at, d.verdict, d.surface ?? null, d.priority, Math.round(d.score), JSON.stringify(d.reasons), JSON.stringify(d.ctx),
      );
      this.sql.run("DELETE FROM decisions WHERE item_id = ? AND seq <= ?", id, seq - DECISIONS_KEEP);
      this.sql.run("UPDATE items SET verdict = ?, priority = ?, score = ? WHERE id = ?", d.verdict, d.priority, Math.round(d.score), id);
      if (row.verdict === "pending") this.inc(row.source_id, this.dayOf(row.captured_at), `decided_${d.verdict.replace("-", "_")}`);
      if (row.verdict === "hold" && (d.verdict === "show" || d.verdict === "inbox-only")) this.inc(row.source_id, this.dayOf(this.now()), "released");
      return { ...d, seq };
    });
  }

  decisions(idOrAlias: string): Decision[] {
    const id = this.resolveId(idOrAlias);
    if (!id) return [];
    return this.sql.all<{ seq: number; at: number; verdict: string; surface: string | null; priority: number; score: number; reasons: string; ctx: string }>(
      "SELECT seq, at, verdict, surface, priority, score, reasons, ctx FROM decisions WHERE item_id = ? ORDER BY seq", id,
    ).map((r) => ({
      seq: r.seq, at: r.at, verdict: r.verdict as Verdict, surface: (r.surface ?? undefined) as Decision["surface"],
      priority: r.priority as Priority, score: r.score, reasons: JSON.parse(r.reasons), ctx: JSON.parse(r.ctx),
    }));
  }

  /** Item còn "pending" (chết giữa TXN A và B): người tích hợp gọi decide + recordDecision cho từng cái trước khi mở nguồn. */
  listPending(): StoredItem[] {
    return this.sql.all<ItemRow>("SELECT * FROM items WHERE verdict = 'pending' ORDER BY captured_at, id").map((r) => this.toItem(r));
  }

  // ------------------------------------------------------------ Đọc

  get(idOrAlias: string): StoredItem | undefined {
    const id = this.resolveId(idOrAlias);
    const row = id ? this.sql.get<ItemRow>("SELECT * FROM items WHERE id = ?", id) : undefined;
    return row ? this.toItem(row) : undefined;
  }

  query(q: InboxQuery): { items: StoredItem[]; total: number; counts: InboxCounts } {
    const now = this.now();
    const where: string[] = [];
    const p: SqlValue[] = [];
    const notSilenced = "silenced = 0 AND verdict <> 'silent'";
    switch (q.filter) {
      case "urgent": where.push(notSilenced, "priority >= 3"); break;
      case "people": where.push(notSilenced, "kind IN ('message','mention','missed-call')"); break;
      case "work": where.push(notSilenced, "kind IN ('email','invite','reminder','agent')"); break;
      case "other": where.push(notSilenced, "kind NOT IN ('message','mention','missed-call','email','invite','reminder','agent')"); break;
      case "silenced": where.push("(silenced = 1 OR verdict = 'silent')"); break;
      default: where.push(notSilenced);
    }
    if (!q.includeHandled) where.push("state IN ('new','seen','read')");
    where.push("(snoozed_until IS NULL OR snoozed_until <= ?)"); p.push(now);
    if (q.text && q.text.trim()) { where.push("id IN (SELECT value FROM json_each(?))"); p.push(JSON.stringify(this.index.search(q.text))); }
    const w = where.join(" AND ");
    const limit = Math.max(0, Math.min(500, Math.floor(q.limit || 0)));
    const offset = Math.max(0, Math.floor(q.offset ?? 0));
    const total = this.sql.get<{ n: number }>(`SELECT COUNT(*) n FROM items WHERE ${w}`, ...p)!.n;
    const rows = this.sql.all<ItemRow>(`SELECT * FROM items WHERE ${w} ORDER BY priority DESC, received_at DESC, id DESC LIMIT ? OFFSET ?`, ...p, limit, offset);
    return { items: rows.map((r) => this.toItem(r)), total, counts: this.counts() };
  }

  /** total = mọi item chưa handled/dismissed; unread/urgentUnread/held bỏ qua item im lặng và đang hoãn. */
  counts(): InboxCounts {
    const r = this.sql.get<InboxCounts>(
      `SELECT COUNT(*) total,
         COALESCE(SUM(is_open AND is_quiet = 0), 0) unread,
         COALESCE(SUM(is_open AND is_quiet = 0 AND priority >= 3), 0) urgentUnread,
         COALESCE(SUM(is_quiet), 0) silenced,
         COALESCE(SUM(is_open AND is_quiet = 0 AND verdict = 'hold'), 0) held
       FROM (SELECT priority, verdict, (silenced = 1 OR verdict = 'silent') is_quiet,
               (state IN ('new','seen') AND (snoozed_until IS NULL OR snoozed_until <= ?)) is_open
             FROM items WHERE state NOT IN ('handled','dismissed'))`,
      this.now(),
    )!;
    return { total: r.total, unread: r.unread, urgentUnread: r.urgentUnread, silenced: r.silenced, held: r.held };
  }

  /** Tin CHƯA ĐỌC mới nhất, cùng tiêu chí với `counts().unread` (viên thuốc hiện icon của nó). */
  newestUnread(): StoredItem | undefined {
    const r = this.sql.get<ItemRow>(
      "SELECT * FROM items WHERE state IN ('new','seen') AND silenced = 0 AND verdict <> 'silent' AND (snoozed_until IS NULL OR snoozed_until <= ?) ORDER BY received_at DESC, id DESC LIMIT 1",
      this.now(),
    );
    return r ? this.toItem(r, false) : undefined;
  }

  search(text: string): string[] { return this.index.search(text); }
  /** Hủy chỉ mục tìm kiếm (khóa máy/chia sẻ màn hình) hoặc khi quá 60 s không dùng. */
  dropSearchIndex(): void { this.index.drop(); }
  expireSearchIndex(): boolean { return this.index.maybeExpire(); }

  otpCode(idOrAlias: string): string | undefined {
    const id = this.resolveId(idOrAlias) ?? idOrAlias;
    const c = this.codes.get(id);
    if (!c) return undefined;
    if (c.until <= this.now()) { this.codes.delete(id); return undefined; }
    return c.code;
  }

  /** Mã còn hạn của một tin: {mã, nơi gửi, hạn}. RAM thuần; quá hạn → xóa ngay và trả undefined. */
  otpInfo(idOrAlias: string): { code: string; issuer?: string; until: number } | undefined {
    const id = this.resolveId(idOrAlias) ?? idOrAlias;
    const c = this.codes.get(id);
    if (!c) return undefined;
    if (c.until <= this.now()) { this.codes.delete(id); return undefined; }
    return { ...c };
  }

  /** Mọi mã còn hạn (mới nhất trước), kèm giờ nhận. Dọn luôn mã quá hạn. Không có mã nào → không đụng DB. */
  otpActive(): Array<{ id: string; code: string; issuer?: string; until: number; receivedAt: number }> {
    if (this.codes.size === 0) return [];
    const now = this.now();
    const out: Array<{ id: string; code: string; issuer?: string; until: number; receivedAt: number }> = [];
    for (const [id, c] of this.codes) {
      if (c.until <= now) { this.codes.delete(id); continue; }
      const row = this.sql.get<{ received_at: number }>("SELECT received_at FROM items WHERE id = ?", id);
      if (!row) { this.codes.delete(id); continue; }
      out.push({ id, ...c, receivedAt: row.received_at });
    }
    return out.sort((a, b) => b.receivedAt - a.receivedAt);
  }

  /** Dọn mã quá hạn khỏi RAM (gọi mỗi phút; rẻ: chỉ duyệt Map nhỏ). Trả số mã đã xóa. */
  sweepOtp(): number {
    let n = 0;
    const now = this.now();
    for (const [id, c] of this.codes) if (c.until <= now) { this.codes.delete(id); n++; }
    return n;
  }

  /** Xóa mã của một tin ngay (người dùng đã dùng/bỏ tin). */
  dropOtp(idOrAlias: string): boolean {
    const id = this.resolveId(idOrAlias) ?? idOrAlias;
    return this.codes.delete(id);
  }

  conversation(id: string): Conversation | undefined {
    const r = this.sql.get<{ id: string; source_id: string; account_id: string | null; external_key: string; key_quality: string; kind: string; title_enc: Uint8Array | null; last_item_at: number; muted_until: number | null; muted_forever: number; pinned: number }>(
      "SELECT * FROM conversations WHERE id = ?", id,
    );
    if (!r) return undefined;
    const title = this.openText("conversations", "title_enc", r.id, r.title_enc);
    return {
      id: r.id, sourceId: r.source_id, accountId: r.account_id ?? undefined, externalKey: r.external_key,
      keyQuality: r.key_quality as Conversation["keyQuality"], kind: r.kind as ConversationKind,
      title: typeof title === "string" ? title : undefined,
      lastItemAt: r.last_item_at, mutedUntil: r.muted_until ?? undefined, mutedForever: r.muted_forever === 1, pinned: r.pinned === 1,
    };
  }

  // ------------------------------------------------------------ Đổi trạng thái (bền)

  setState(idOrAlias: string, state: ItemState): boolean {
    if (!STATES.has(state)) throw new Error(`state không hợp lệ: ${state}`);
    return this.update(idOrAlias, "UPDATE items SET state = ?, state_at = ? WHERE id = ?", state, this.now());
  }
  /** Hoãn tới `until` (epoch ms UTC); null = bỏ hoãn. */
  snooze(idOrAlias: string, until: number | null): boolean {
    return this.update(idOrAlias, "UPDATE items SET snoozed_until = ? WHERE id = ?", until);
  }
  setSilenced(idOrAlias: string, silenced: boolean): boolean {
    return this.update(idOrAlias, "UPDATE items SET silenced = ? WHERE id = ?", silenced ? 1 : 0);
  }
  setRemind(idOrAlias: string, r: { count: number; nextAt?: number }): boolean {
    return this.update(idOrAlias, "UPDATE items SET remind_count = ?, next_remind_at = ? WHERE id = ?", r.count, r.nextAt ?? null);
  }
  /** Item có next_remind_at ≤ now (người tích hợp quyết nhắc rồi setRemind). */
  dueReminders(): StoredItem[] {
    return this.sql.all<ItemRow>("SELECT * FROM items WHERE next_remind_at IS NOT NULL AND next_remind_at <= ? AND state IN ('new','seen') ORDER BY next_remind_at", this.now())
      .map((r) => this.toItem(r));
  }
  /** Lấy và XÓA hạn hoãn đã tới (cùng giao dịch) ⇒ mỗi lần hoãn chỉ trả item đúng một lần, kể cả qua khởi động lại. */
  takeDueSnoozes(): StoredItem[] {
    return this.sql.tx(() => {
      const rows = this.sql.all<ItemRow>("SELECT * FROM items WHERE snoozed_until IS NOT NULL AND snoozed_until <= ? ORDER BY snoozed_until, id", this.now());
      for (const r of rows) this.sql.run("UPDATE items SET snoozed_until = NULL WHERE id = ?", r.id);
      return rows.map((r) => this.toItem({ ...r, snoozed_until: null }));
    });
  }
  muteConversation(convId: string, until: number | "forever" | null): boolean {
    const forever = until === "forever" ? 1 : 0;
    const u = typeof until === "number" ? until : null;
    return this.sql.tx(() => this.sql.run("UPDATE conversations SET muted_until = ?, muted_forever = ? WHERE id = ?", u, forever, convId).changes > 0);
  }
  setPinned(convId: string, pinned: boolean): boolean {
    return this.sql.tx(() => this.sql.run("UPDATE conversations SET pinned = ? WHERE id = ?", pinned ? 1 : 0, convId).changes > 0);
  }
  setMute(scope: MuteScope, target: string, mode: "snooze" | "mute", until: number | null, reason?: string): void {
    this.sql.tx(() => this.sql.run(
      "INSERT INTO mutes (scope, target, mode, until, reason, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(scope, target) DO UPDATE SET mode = excluded.mode, until = excluded.until, reason = excluded.reason",
      scope, target, mode, until, reason ?? null, this.now(),
    ));
  }
  clearMute(scope: MuteScope, target: string): void {
    this.sql.tx(() => this.sql.run("DELETE FROM mutes WHERE scope = ? AND target = ?", scope, target));
  }
  activeMutes(at = this.now()): MuteEntry[] {
    return this.sql.all<{ scope: MuteScope; target: string; mode: "snooze" | "mute"; until: number | null }>(
      "SELECT scope, target, mode, until FROM mutes WHERE until IS NULL OR until > ? ORDER BY scope, target", at,
    ).map((r) => (r.until === null ? { scope: r.scope, target: r.target, mode: r.mode } : { scope: r.scope, target: r.target, mode: r.mode, until: r.until }));
  }
  /** Tin bị xóa/đã đọc phía nguồn: new/seen → read. Trả số item đổi. */
  markReadAtSource(sourceId: string, externalIds: string[]): number {
    return this.sql.tx(() => {
      let n = 0;
      for (const ext of externalIds) {
        const id = this.resolveId(sha32(`v1|${sourceId}|${ext}`));
        if (id) n += this.sql.run("UPDATE items SET state = 'read', state_at = ? WHERE id = ? AND state IN ('new','seen')", this.now(), id).changes;
      }
      return n;
    });
  }
  /**
   * Đổi trạng thái các item của một nguồn theo TIỀN TỐ external_id (agent: "perm|<phiên>|", "waiting|<phiên>|"…; tiền tố bắt đầu bằng "=" là khớp đúng cả chuỗi). `to` = "read": chỉ new/seen (đã xem);
   * `to` = "handled": cả read (tình huống đã qua: đã trả lời/phiên kết thúc, không còn gì để làm). Trả số item đổi.
   */
  setStateByExternalPrefix(sourceId: string, prefixes: string[], to: "read" | "handled"): number {
    const esc = (s: string) => s.replace(/[\\%_]/g, "\\$&");
    const from = to === "read" ? "('new','seen')" : "('new','seen','read')";
    return this.sql.tx(() => {
      let n = 0;
      for (const p of prefixes) {
        const exact = p.startsWith("="); // "=perm|<phiên>|7": đúng một mục (không khớp "…|70")
        n += this.sql.run(`UPDATE items SET state = ?, state_at = ? WHERE source_id = ? AND external_id LIKE ? ESCAPE '\\' AND state IN ${from}`, to, this.now(), sourceId, exact ? esc(p.slice(1)) : `${esc(p)}%`).changes;
      }
      return n;
    });
  }
  /** Người dùng xóa một item (đếm purged_user). */
  deleteItem(idOrAlias: string): boolean {
    return this.sql.tx(() => {
      const id = this.resolveId(idOrAlias);
      const row = id ? this.sql.get<{ source_id: string; captured_at: number }>("SELECT source_id, captured_at FROM items WHERE id = ?", id) : undefined;
      if (!id || !row) return false;
      this.sql.run("DELETE FROM items WHERE id = ?", id);
      this.inc(row.source_id, this.dayOf(row.captured_at), "purged_user");
      this.codes.delete(id);
      this.index.remove([id]);
      return true;
    });
  }

  private update(idOrAlias: string, sql: string, ...p: SqlValue[]): boolean {
    return this.sql.tx(() => {
      const id = this.resolveId(idOrAlias);
      return id ? this.sql.run(sql, ...p, id).changes > 0 : false;
    });
  }

  // ------------------------------------------------------------ Hạn lưu

  /** Chạy lúc khởi động + lịch idle. Mỗi lô một giao dịch ngắn. Không xóa item "pending"; không xóa new mức ≥ 3 trước hạn. */
  purge(): PurgeResult {
    const now = this.now();
    const res: PurgeResult = { sensitiveCleared: 0, expired: 0, expiredUnseen: 0, evicted: 0, overCap: false };
    for (const [id, c] of this.codes) if (c.until <= now) this.codes.delete(id);
    res.sensitiveCleared = this.sql.tx(() =>
      this.sql.run("UPDATE items SET payload_enc = NULL WHERE sensitive_until IS NOT NULL AND sensitive_until <= ? AND payload_enc IS NOT NULL", now).changes);

    const deleteBatch = (rows: Array<{ id: string; source_id: string; captured_at: number; state: string; priority: number }>, metric: "expired" | "evicted") => {
      this.sql.tx(() => {
        for (const r of rows) {
          this.sql.run("DELETE FROM items WHERE id = ?", r.id);
          const day = this.dayOf(r.captured_at);
          this.inc(r.source_id, day, metric);
          if (metric === "expired" && r.state === "new" && r.priority >= 3) { this.inc(r.source_id, day, "expired_unseen"); res.expiredUnseen++; }
          this.codes.delete(r.id);
        }
      });
      this.index.remove(rows.map((r) => r.id));
    };
    for (;;) {
      const rows = this.sql.all<{ id: string; source_id: string; captured_at: number; state: string; priority: number }>(
        "SELECT id, source_id, captured_at, state, priority FROM items WHERE expires_at <= ? AND verdict <> 'pending' ORDER BY expires_at LIMIT ?", now, PURGE_BATCH,
      );
      if (!rows.length) break;
      deleteBatch(rows, "expired");
      res.expired += rows.length;
    }
    let over = this.sql.get<{ n: number }>("SELECT COUNT(*) n FROM items")!.n - this.maxItems;
    while (over > 0) {
      const rows = this.sql.all<{ id: string; source_id: string; captured_at: number; state: string; priority: number }>(
        `SELECT id, source_id, captured_at, state, priority FROM items
         WHERE verdict <> 'pending' AND NOT (state = 'new' AND priority >= 3)
         ORDER BY CASE state WHEN 'handled' THEN 0 WHEN 'dismissed' THEN 0 WHEN 'read' THEN 1 WHEN 'seen' THEN 2 ELSE 3 END, received_at, id
         LIMIT ?`, Math.min(over, PURGE_BATCH),
      );
      if (!rows.length) { res.overCap = true; break; }
      deleteBatch(rows, "evicted");
      res.evicted += rows.length;
      over -= rows.length;
    }
    const oldest = this.dayOf(now - COUNTER_KEEP_DAYS * DAY_MS);
    this.sql.tx(() => { this.sql.run("DELETE FROM health_counters WHERE day < ?", oldest); });
    this.sql.exec("PRAGMA incremental_vacuum(200)");
    return res;
  }

  // ------------------------------------------------------------ Sức khỏe nguồn / bộ đếm

  counters(sourceId: string, day: string): HealthCounters {
    const m = new Map(this.sql.all<{ metric: string; value: number }>("SELECT metric, value FROM health_counters WHERE source_id = ? AND day = ?", sourceId, day).map((r) => [r.metric, r.value]));
    return countersFrom(day, m);
  }

  /** Tổng mọi nguồn, mọi ngày (cho test/chẩn đoán). */
  totals(): Omit<HealthCounters, "day"> {
    const m = new Map(this.sql.all<{ metric: string; value: number }>("SELECT metric, SUM(value) value FROM health_counters GROUP BY metric").map((r) => [r.metric, r.value]));
    const { day: _d, ...rest } = countersFrom("", m);
    return rest;
  }

  saveHealth(sourceId: string, h: Partial<Omit<SourceHealth, "sourceId" | "counters">>): void {
    this.sql.tx(() => {
      this.ensureSource(sourceId, "internal", h.reliability ?? "best-effort");
      const cur = this.sql.get<Record<string, SqlValue>>("SELECT * FROM source_health WHERE source_id = ?", sourceId);
      const v = <T>(k: string, x: T | undefined) => (x !== undefined ? x : (cur?.[k] ?? null));
      this.sql.run(
        `INSERT OR REPLACE INTO source_health (source_id, status, reason, detail, connection_mode, est_latency_ms, last_event_at, last_success_at,
           last_error_at, consecutive_failures, next_retry_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        sourceId, v("status", h.status) ?? "starting", v("reason", h.reason), v("detail", h.detail), v("connection_mode", h.connectionMode) ?? "",
        v("est_latency_ms", h.estLatencyMs), v("last_event_at", h.lastEventAt), v("last_success_at", h.lastSuccessAt), v("last_error_at", h.lastErrorAt),
        v("consecutive_failures", h.consecutiveFailures) ?? 0, v("next_retry_at", h.nextRetryAt), this.now(),
      );
    });
  }

  getHealth(sourceId: string): SourceHealth | undefined {
    const r = this.sql.get<{ status: string; reason: string | null; detail: string | null; connection_mode: string; est_latency_ms: number | null; last_event_at: number | null; last_success_at: number | null; last_error_at: number | null; consecutive_failures: number; next_retry_at: number | null; reliability: string }>(
      "SELECT h.*, s.reliability FROM source_health h JOIN sources s ON s.id = h.source_id WHERE h.source_id = ?", sourceId,
    );
    if (!r) return undefined;
    const u = <T>(x: T | null) => (x === null ? undefined : x);
    return {
      sourceId, status: r.status as SourceHealth["status"], reason: u(r.reason) as SourceHealth["reason"], detail: u(r.detail), connectionMode: r.connection_mode,
      estLatencyMs: u(r.est_latency_ms), reliability: r.reliability as Reliability, lastEventAt: u(r.last_event_at), lastSuccessAt: u(r.last_success_at),
      lastErrorAt: u(r.last_error_at), consecutiveFailures: r.consecutive_failures, nextRetryAt: u(r.next_retry_at),
      counters: this.counters(sourceId, this.dayOf(this.now())),
    };
  }

  // ------------------------------------------------------------ Xuất / kiểm tra

  /** Giải mã mọi item (gồm handled). Tin nhạy cảm không có chữ. File xuất là BẢN RÕ: hộp thoại phải nói rõ. */
  exportAll(opts: { includeAliases?: boolean } = {}): ExportRecord[] {
    const aliases = new Map<string, string[]>();
    if (opts.includeAliases) {
      for (const a of this.sql.all<{ alias_id: string; item_id: string }>("SELECT alias_id, item_id FROM item_aliases")) {
        const l = aliases.get(a.item_id) ?? []; l.push(a.alias_id); aliases.set(a.item_id, l);
      }
    }
    return this.sql.all<ItemRow>("SELECT * FROM items ORDER BY received_at, id").map((r) => {
      const it = this.toItem(r, false);
      return {
        id: it.id, aliases: (aliases.get(it.id) ?? []).sort(), sourceId: it.sourceId, logicalSource: it.logicalSource, kind: it.kind,
        channels: it.channels, routes: it.routes, externalId: it.externalId, conversationId: it.conversationId,
        conversationTitle: it.conversationTitle, senderName: it.sender?.name, title: it.title, preview: it.preview,
        receivedAt: it.receivedAt, priority: it.priority, state: it.state, verdict: r.verdict as Verdict, sensitivity: it.sensitivity,
        silenced: it.silenced, snoozedUntil: it.snoozedUntil,
      };
    });
  }

  /** Kiểm toàn vẹn tốn vài trăm ms khi hộp thư đầy (chặn luồng chính): chỉ làm khi lần kiểm đạt gần nhất đã quá CHECK_EVERY_MS. */
  checkDue(): boolean {
    const v = Number(this.sql.get<{ value: string }>("SELECT value FROM meta WHERE key = 'checked_at'")?.value);
    return !(v > 0 && this.now() >= v && this.now() - v < CHECK_EVERY_MS);
  }
  noteChecked(): void { this.sql.run("INSERT INTO meta (key, value) VALUES ('checked_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(this.now())); }

  integrityCheck(): string {
    return this.sql.all<{ integrity_check: string }>("PRAGMA integrity_check").map((r) => r.integrity_check).join("; ");
  }

  /** I1–I3 (inbox-types.ts) + integrity_check + foreign_key_check + ràng buộc nhạy cảm. Rỗng = đạt. */
  verifyInvariants(): string[] {
    const errs: string[] = [];
    const ic = this.integrityCheck();
    if (ic !== "ok") errs.push(`integrity_check: ${ic}`);
    const fk = this.sql.all("PRAGMA foreign_key_check");
    if (fk.length) errs.push(`foreign_key_check: ${fk.length} dòng`);
    const sens = this.sql.get<{ n: number }>("SELECT COUNT(*) n FROM items WHERE sensitivity <> 'none' AND (ai_eligible <> 0 OR sender_key IS NOT NULL OR conversation_id IS NOT NULL)")!.n;
    if (sens) errs.push(`tin nhạy cảm vi phạm ràng buộc: ${sens}`);
    for (const r of this.sql.all<ItemRow>("SELECT * FROM items WHERE sensitivity <> 'none' AND payload_enc IS NOT NULL")) {
      const it = this.toItem(r, false);
      if (it.title || it.preview || it.sender) errs.push(`tin nhạy cảm còn chữ: ${r.id}`);
    }
    // I1 theo (nguồn, ngày)
    const per = new Map<string, Map<string, number>>();
    for (const r of this.sql.all<{ source_id: string; day: string; metric: string; value: number }>("SELECT * FROM health_counters")) {
      const k = `${r.source_id}\u0001${r.day}`;
      const m = per.get(k) ?? new Map<string, number>(); m.set(r.metric, r.value); per.set(k, m);
    }
    const g = (m: Map<string, number> | undefined, k: string) => m?.get(k) ?? 0;
    for (const [k, m] of per) {
      const lhs = g(m, "received"), rhs = g(m, "stored_new") + g(m, "merged") + g(m, "replayed") + g(m, "rejected");
      if (lhs !== rhs) errs.push(`I1 ${k.replace("\u0001", " ")}: received ${lhs} ≠ ${rhs}`);
    }
    // I2, I3 theo ngày (cộng mọi nguồn: gộp có thể đổi source_id của item sang bản thắng)
    const byDay = new Map<string, Map<string, number>>();
    for (const [k, m] of per) {
      const day = k.split("\u0001")[1] ?? "";
      const t = byDay.get(day) ?? new Map<string, number>();
      for (const [metric, v] of m) t.set(metric, (t.get(metric) ?? 0) + v);
      byDay.set(day, t);
    }
    const items = new Map<string, { n: number; pending: number }>();
    for (const r of this.sql.all<{ captured_at: number; verdict: string }>("SELECT captured_at, verdict FROM items")) {
      const day = this.dayOf(r.captured_at);
      const x = items.get(day) ?? { n: 0, pending: 0 };
      x.n++; if (r.verdict === "pending") x.pending++;
      items.set(day, x);
    }
    const days = new Set([...byDay.keys(), ...items.keys()]);
    for (const day of days) {
      const m = byDay.get(day); const it = items.get(day) ?? { n: 0, pending: 0 };
      const stored = g(m, "stored_new");
      const decided = g(m, "decided_show") + g(m, "decided_hold") + g(m, "decided_inbox_only") + g(m, "decided_silent");
      if (stored !== decided + it.pending) errs.push(`I2 ${day}: stored_new ${stored} ≠ decided ${decided} + pending ${it.pending}`);
      const gone = g(m, "expired") + g(m, "evicted") + g(m, "purged_user");
      if (it.n !== stored - gone) errs.push(`I3 ${day}: items ${it.n} ≠ stored_new ${stored} − đã xóa ${gone}`);
    }
    return errs;
  }

  // ------------------------------------------------------------ Gỡ lỗi / test

  /** Truy cập SQL thô: CHỈ cho test và công cụ chẩn đoán. */
  db(): SqliteDb { return this.sql; }
  debugSetBeforeCommit(fn: (() => void) | undefined): void { this.sql.onBeforeCommit = fn; }

  // ------------------------------------------------------------ Nội bộ

  private openText(table: string, col: string, id: string, blob: Uint8Array | null): string | null | typeof DECRYPT_FAIL {
    if (!blob) return null;
    try { return this.cipher.open(aadFor(table, col, id), blob); } catch { return DECRYPT_FAIL; }
  }

  private searchText(p: InboxPayload): string {
    return [p.title, p.preview, p.sender?.name ?? "", p.conversationTitle ?? ""].join(" ").trim();
  }

  private *indexSource(): Iterable<[string, string]> {
    for (const r of this.sql.all<{ id: string; payload_enc: Uint8Array | null }>("SELECT id, payload_enc FROM items WHERE payload_enc IS NOT NULL AND sensitivity = 'none'")) {
      const t = this.openText("items", "payload_enc", r.id, r.payload_enc);
      if (typeof t !== "string") continue;
      try { yield [r.id, this.searchText(JSON.parse(t) as InboxPayload)]; } catch { /* payload hỏng: bỏ qua */ }
    }
  }

  private toItem(r: ItemRow, withDecision = true): StoredItem {
    let p: InboxPayload | null = null;
    let decryptError = false;
    const t = this.openText("items", "payload_enc", r.id, r.payload_enc);
    if (t === DECRYPT_FAIL) decryptError = true;
    else if (typeof t === "string") { try { p = JSON.parse(t) as InboxPayload; } catch { decryptError = true; } }
    let convTitle: string | undefined;
    if (r.conversation_id) {
      // Tên cuộc trò chuyện chỉ ghi lúc tạo ⇒ đệm bản giải mã (RAM, xóa khi wipe/đóng).
      if (this.convTitles.has(r.conversation_id)) convTitle = this.convTitles.get(r.conversation_id);
      else {
        const c = this.sql.get<{ title_enc: Uint8Array | null }>("SELECT title_enc FROM conversations WHERE id = ?", r.conversation_id);
        const ct = c ? this.openText("conversations", "title_enc", r.conversation_id, c.title_enc) : null;
        if (typeof ct === "string") convTitle = ct;
        if (this.convTitles.size > 5000) this.convTitles.clear();
        if (ct !== DECRYPT_FAIL) this.convTitles.set(r.conversation_id, convTitle);
      }
    }
    let decision: DecisionSummary = { seq: 0, verdict: r.verdict as Verdict, reasons: [], at: r.captured_at };
    if (withDecision) {
      const d = this.sql.get<{ seq: number; verdict: string; surface: string | null; reasons: string; at: number }>(
        "SELECT seq, verdict, surface, reasons, at FROM decisions WHERE item_id = ? ORDER BY seq DESC LIMIT 1", r.id,
      );
      if (d) decision = { seq: d.seq, verdict: d.verdict as Verdict, surface: (d.surface ?? undefined) as Decision["surface"], reasons: JSON.parse(d.reasons), at: d.at };
    }
    const item: StoredItem = {
      id: r.id, sourceId: r.source_id, logicalSource: r.logical_source, accountId: r.account_id ?? undefined, route: r.route,
      routes: JSON.parse(r.routes), channels: JSON.parse(r.channels), reliability: r.reliability as Reliability,
      externalId: r.external_id ?? undefined, kind: r.kind as InboxKind, conversationId: r.conversation_id ?? undefined,
      conversationTitle: convTitle ?? p?.conversationTitle,
      sender: p?.sender && r.sender_key ? { key: r.sender_key, name: p.sender.name, handle: p.sender.handle, vip: p.extra?.vip === "1", aliasGroupId: p.sender.aliasGroupId } : undefined,
      title: decryptError ? UNDECRYPTABLE_TITLE : (p?.title ?? ""), preview: decryptError ? "" : (p?.preview ?? ""),
      deepLink: p?.deepLink ?? { kind: "none" }, actions: p?.actions ?? [],
      priority: r.priority as Priority, score: r.score, state: r.state as ItemState, stateChangedAt: r.state_at,
      snoozedUntil: r.snoozed_until ?? undefined, silenced: r.silenced === 1,
      remind: r.next_remind_at === null ? { count: r.remind_count } : { count: r.remind_count, nextAt: r.next_remind_at },
      decision, sensitivity: r.sensitivity as Sensitivity, aiEligible: r.ai_eligible === 1, sensitiveUntil: r.sensitive_until ?? undefined,
      receivedAt: r.received_at, sourceTs: r.source_ts ?? undefined, capturedAt: r.captured_at, expiresAt: r.expires_at,
    };
    if (decryptError) item.decryptError = true;
    return item;
  }
}

const DECRYPT_FAIL = Symbol("decrypt-fail");

function countersFrom(day: string, m: Map<string, number>): HealthCounters {
  const g = (k: string) => m.get(k) ?? 0;
  return {
    day, received: g("received"), storedNew: g("stored_new"), merged: g("merged"), replayed: g("replayed"), rejected: g("rejected"),
    decidedShow: g("decided_show"), decidedHold: g("decided_hold"), decidedInboxOnly: g("decided_inbox_only"), decidedSilent: g("decided_silent"),
    released: g("released"), expired: g("expired"), expiredUnseen: g("expired_unseen"), purgedByUser: g("purged_user"),
  };
}

function ensureInstallId(db: SqliteDb): string {
  const r = db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'install_id'");
  if (r) return r.value;
  const id = randomBytes(16).toString("hex");
  db.tx(() => { db.run("INSERT INTO meta (key, value) VALUES ('install_id', ?)", id); });
  return id;
}

/** meta.key_check = seal("ok"). Có mà không mở được ⇒ DB thuộc khóa khác ⇒ false. Chưa có ⇒ ghi, true. */
function checkKey(db: SqliteDb, c: InboxCipher): boolean {
  const aad = aadFor("meta", "value", "key_check");
  const r = db.get<{ value: string }>("SELECT value FROM meta WHERE key = 'key_check'");
  if (!r) {
    const blob = Buffer.from(c.seal(aad, "ok")).toString("base64");
    db.tx(() => { db.run("INSERT INTO meta (key, value) VALUES ('key_check', ?)", blob); });
    return true;
  }
  try { return c.open(aad, new Uint8Array(Buffer.from(r.value, "base64"))) === "ok"; } catch { return false; }
}

/** Đổi tên inbox.db(+-wal/-shm) [+ inbox.key] thành *.orphan-<ts> (không xóa). Trả đường dẫn DB mồ côi. */
function orphanFiles(dir: string, ts: number, includeKey: boolean): string {
  const tag = `orphan-${ts}`;
  const target = join(dir, `${DB_FILE}.${tag}`);
  for (const suf of ["", "-wal", "-shm"]) {
    const f = join(dir, DB_FILE + suf);
    if (existsSync(f)) renameSync(f, target + suf);
  }
  if (includeKey) {
    const k = join(dir, KEY_FILE);
    if (existsSync(k)) renameSync(k, join(dir, `${KEY_FILE}.${tag}`));
  }
  return target;
}
