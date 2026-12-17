# Hộp thư — vùng M2-store (lưu trữ)

Ngày: 2026-12-17. Thiết kế gốc: `NOTES/inbox-design.md` (mục 2, 4–10, 12). Bench: `NOTES/inbox-bench.md`.
Ký hiệu: ✅ = đã chạy thật trong phiên này; ⚠️ = chưa kiểm/giới hạn.

## File

| File | Vai trò |
| --- | --- |
| `src/main/inbox/sqlite.ts` | `SqliteDb` bọc `node:sqlite` (`exec/run/get/all/tx/backup/close`, cache prepare, `tx` lồng → SAVEPOINT, móc `onBeforeCommit` cho test) |
| `src/main/inbox/migrations.ts` | `MIGRATIONS` nhúng TS, `migrate()` chỉ tiến, mỗi bản một giao dịch, sao lưu trước khi nâng (giữ 2 bản), chặn hạ cấp, checksum |
| `src/main/inbox/crypto.ts` | `KeyWrapper` (tiêm), DEK 32 byte, file `inbox.key` ghi nguyên tử, `InboxCipher` AES-256-GCM theo cột có AAD, HMAC (HKDF tách khóa theo mục đích) |
| `src/main/inbox/store.ts` | `InboxStore` + kiểu `IngestInput` |
| `src/main/inbox/search.ts` | `SearchIndex` RAM dựng lười, `foldText` |
| `tests/inbox/store-*.test.ts` | 6 file test (68 test) |
| `tests/inbox/store-helpers.ts`, `tests/inbox/store-child.ts` | Tiện ích test (PRNG mulberry32, KeyWrapper giả, bộ sinh sự kiện) và script tiến trình con (đóng gói bằng esbuild có sẵn trong node_modules, không thêm phụ thuộc). ⚠️ Hai file này không khớp mẫu `tests/inbox/store-*.test.ts` trong OWNERSHIP.md: người tích hợp thêm `tests/inbox/store-*.ts` vào vùng M2-store |

## Bước 0: `node:sqlite` trong Node của Electron ✅

Lệnh: `ELECTRON_RUN_AS_NODE=1 node_modules/electron/dist/electron.exe step0.js` (x64, máy dev):

```
node 22.22.0 electron 38.8.6 arch x64
sqlite_version 3.50.4
compile_options ... DEFAULT_SYNCHRONOUS=2, DEFAULT_WAL_SYNCHRONOUS=2, ENABLE_FTS5, ENABLE_SESSION, ENABLE_DBSTAT_VTAB, ENABLE_MATH_FUNCTIONS, MUTEX_W32, THREADSAFE=1, TEMP_STORE=1 ... (không có SQLITE_OMIT_*)
locking_mode {"locking_mode":"exclusive"}   journal_mode {"journal_mode":"wal"}   synchronous {"synchronous":2}
typeof backup function
files t.db,t.db-wal            ← WAL + EXCLUSIVE: KHÔNG có file -shm (wal-index nằm trên heap)
second conn err ERR_SQLITE_ERROR 5 database is locked   ← kết nối thứ hai bị chặn đúng như thiết kế 10.4
fsync avg ms/commit 0.42
```
Node 24.19.0 (vitest) cho cùng hành vi với SQLite 3.53.3. Ngoài ra `tests/inbox/store-process.test.ts` chạy **toàn bộ `InboxStore`** trong Electron-as-node ✅: `SMOKE node=22.22.0 electron=38.8.6 sqlite=3.50.4 items=147 logicals=147 invariants=0 integrity=ok`.
⚠️ Windows ARM64: không kiểm được trên máy này. ⚠️ Chưa chạy trong tiến trình main thật (cần `app.whenReady()` + safeStorage thật).

## Quyết định (khác/thêm so với inbox-design.md)

1. **Cột thêm trong `items`**: `routes` (JSON mọi "đường" đã thấy), `channel` + `content_id` (kênh và id của bản sao đang giữ nội dung). Lý do: khi gộp, bản thắng thay `route/source_id`; nếu chỉ so `route <>` như thiết kế thì kết quả phụ thuộc thứ tự đến (vi phạm P4). Điều kiện gộp thực tế: `d.route ∉ routes`.
2. **Gộp giao hoán**: bản thắng = hạng kênh cao hơn → có `externalId` → id nhỏ hơn; `received_at = min`, `priority/score = max`, `channels/routes = hợp`, `expires_at` tính lại từ `received_at` mới. Không đụng `state` (trừ đọc-ở-nguồn new/seen→read), `remind_*`, `snoozed_until`, `silenced`, `verdict`. Bản thua vẫn upsert cuộc trò chuyện của nó (để tập cuộc trò chuyện không phụ thuộc thứ tự).
3. **`conversations.external_key` = HMAC(khóa nguồn)**; id cuộc trò chuyện = sha256("v1|conv|sourceId|HMAC"). Khóa toast suy từ tiêu đề thường là tên người → không để bản rõ/sha256 dò từ điển được. Hệ quả: `conversationId` khác nhau giữa hai kho có khóa khác (không ổn định qua wipe/mồ côi).
4. **Id khi không có externalId** = sha256("v1|sourceId|sender_key|HMAC_id(fold(matchText))|giây") — dùng HMAC thay vì chữ thô để id không lộ nội dung. ⚠️ Hai tin giống hệt, cùng đường, cùng giây, không externalId ⇒ cùng id ⇒ coi là phát lại (test ghi rõ). Nguồn nên luôn có externalId.
5. **`meta.key_check`** (blob seal "ok"): DEK mở được nhưng không khớp DB ⇒ mồ côi DB, giữ khóa. `meta.install_id` = salt HKDF.
6. **Thứ tự mở**: chiếm khóa DB TRƯỚC khi đọc/đổi tên khóa ⇒ tiến trình thứ hai không bao giờ mồ côi dữ liệu của tiến trình đầu.
7. **Mồ côi**: đổi tên `inbox.db(-wal,-shm)` → `inbox.db.orphan-<ts>(...)`; nếu unwrap lỗi thì cả `inbox.key` → `inbox.key.orphan-<ts>`. Không xóa. `store.orphanedTo` báo cho người tích hợp hiện thông báo.
8. **Nhạy cảm**: payload chỉ `{title:"",preview:"",deepLink,actions,extra:{app}}`; không `sender_key`, không cuộc trò chuyện; `ai_eligible=0` (CHECK); OTP trong `Map` RAM tới `sensitiveUntil` (mặc định nhận + 10 phút); `purge()` đặt `payload_enc=NULL` sau hạn; hàng hết hạn sau 24 h. `verifyInvariants` kiểm thêm "nhạy cảm không còn chữ/người gửi/cuộc trò chuyện".
9. **Bộ đếm**: I1 kiểm theo (nguồn, ngày nhận); I2/I3 kiểm theo ngày `captured_at` **cộng mọi nguồn** (gộp có thể đổi `source_id` của item sang bản thắng). Thêm số đo `evicted` (vượt `maxItems`) vào I3. `decided_*` chỉ tăng ở quyết định đầu tiên; `released` khi hold → show/inbox-only.
10. `recordDecision` ghi `items.priority/score = decision.priority/score` (mức đã quyết thắng mức gợi ý); gộp sau đó vẫn lấy MAX.
11. **Truy vấn**: thêm `idx_items_rank` (thay `idx_items_list` chưa phát hành); `PRAGMA cache_size=-8192` (8 MiB/kết nối). Đệm tên cuộc trò chuyện đã giải mã trong RAM (xóa khi wipe/đóng).
12. **API đồng bộ** (trừ `open`/`wipe`): `DatabaseSync` vốn đồng bộ; bench cho thấy mỗi thao tác ≲ 16 ms. Nếu chuyển worker thì bọc ở lớp service.

## Bằng chứng test ✅

`npx vitest run tests/inbox`: **6 file, 68 test qua** (+2 test bench chỉ chạy với `INBOX_BENCH=1`, đã chạy, qua). Toàn bộ dự án: `npx vitest run` 131 file / 1876 test qua, 5 bỏ qua; `npm run typecheck` sạch.

| Thuộc tính | Test |
| --- | --- |
| P1 bảo toàn (2 hạt giống × 5 000 sự kiện xáo trộn, trùng id, cặp khác-đường, cặp sinh đôi cùng đường, nhạy cảm, hỏng) | store-ingest |
| P2 sập giữa chừng: tiến trình con node `SIGKILL` sau 5–155 ms ngẫu nhiên, 4 hạt giống × 3 000 sự kiện; mọi ack còn; reconcile hết pending; catch-up ⇒ chữ ký bằng kho tham chiếu (4/4 lần kill trước DONE) | store-process |
| P3 lũy đẳng, P4 giao hoán (8 hoán vị), P5 con trỏ cùng giao dịch (RAM và đĩa + mở lại), P6 ngủ 8 giờ (đồng hồ tiêm) | store-ingest, store-durability |
| P7 ±90 s / 91 s, cùng đường không gộp, khác người không gộp, nhạy cảm không gộp, toast cắt "…", bắc cầu A–B–C; P8 không hồi sinh handled, remind không nhân đôi | store-ingest |
| P13 quét byte db/-wal/-shm/backups/key/orphan (UTF-8 + UTF-16LE; bộ quét tự kiểm) với tiêu đề, nội dung chỉ-ở-matchText, `sk-…`, JWT, tên, handle, cuộc trò chuyện, khóa cuộc trò chuyện, link, OTP | store-durability |
| P14 sửa từng byte blob, tráo blob giữa hàng/cột, sai khóa, mất khóa, unwrap lỗi, khóa bị thay, `available()=false` | store-crypto-migrations, store-durability |
| P15 hạn lưu (không xóa pending, expired/expired_unseen khớp, nhạy cảm 10 phút/24 h, trần maxItems + overCap) | store-durability |
| P16 hoãn/nhắc/im lặng/mute/con trỏ bền qua đóng-mở, takeDueSnoozes đúng một lần, đồng hồ lùi không nhả sớm | store-durability, store-ingest |
| P17 v1→v3 có dữ liệu + sao lưu, giữ 2 bản, lỗi giữa chừng rollback, hạ cấp bị chặn, checksum lệch (strict ném), checksum ghim | store-crypto-migrations, store-durability |
| P18 hai tiến trình thật trên Windows (con giữ ⇒ cha "locked"; cha giữ ⇒ con "locked"; con bị kill ⇒ mở lại sạch) | store-process |
| `verifyInvariants` (I1–I3, integrity_check, foreign_key_check, nhạy cảm) gọi cuối gần như mọi test | tất cả |

Ghi chú TDD trung thực: `store-sqlite`, `store-crypto-migrations`, `store-ingest` viết trước và chạy đỏ (thiếu module) rồi mới cài; `store-durability`, `store-process`, `store-bench` viết sau khi `store.ts` đã có nên xanh ngay lần đầu (riêng P2 đỏ lần đầu vì lệch `priority`, đã sửa test).

## Giới hạn / chưa làm

- ⚠️ ARM64 chưa kiểm. ⚠️ Chưa chạy trong main process thật với `safeStorage` thật (chỉ KeyWrapper giả).
- ⚠️ Dựng chỉ mục tìm kiếm 20 000 item mất ~0,96 s đồng bộ (bench). Chưa chia lô/worker.
- Gộp theo tiền tố 48 ký tự: toast bị cắt **trước** ký tự thứ 48 không gộp được với bản API (thiết kế chấp nhận).
- Chưa có: bảng `rules` dùng thật (chỉ có schema), xoay khóa (`keyId` có sẵn trong blob, chưa có quy trình), phát hiện ổ mạng/OneDrive, `maxMB`, giữ ≤ 20 dòng decisions đã có nhưng chưa có API `explain` (người tích hợp ghép từ `decisions(id)`).
- `ingest()` ném khi lỗi DB (đĩa đầy, I/O); dữ liệu hỏng thì trả `rejected`.
- Mỗi `query()` tính lại `counts()` (~6 ms ở 10 000 item).
- Chế độ RAM: `IngestResult.durable=false` ⇒ nguồn không nên xóa toast/tiến con trỏ phía nguồn ngoài.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **OWNERSHIP.md**: thêm `tests/inbox/store-*.ts` (helpers, child) vào vùng M2-store.
2. **KeyWrapper thật** (ở `src/main/inbox/service.ts`, không ở store): 
   ```ts
   import { safeStorage } from "electron";
   const keyWrapper: KeyWrapper = {
     available: () => safeStorage.isEncryptionAvailable(),
     wrap: (s) => safeStorage.encryptString(s).toString("base64"),
     unwrap: (b) => safeStorage.decryptString(Buffer.from(b, "base64")),
   };
   ```
   Mở kho SAU `app.whenReady()`.
3. **Mở kho**: `InboxStore.open({ persist: settings.inbox.persist, dir: join(DATA_DIR, "inbox"), keyWrapper, appVersion: app.getVersion(), retention: { messageDays, calendarDays }, maxItems })`. Sau khi mở:
   - `store.mode === "memory"` ⇒ hiện cảnh báo "tin sẽ mất khi tắt ứng dụng"; `memoryReason` ∈ `persist-off | key-unavailable | locked ("Hộp thư đang được bản Agent Island khác dùng") | db-error | downgrade ("dữ liệu từ bản mới hơn") | migration-failed` ⇒ `SourceHealth(inbox)`.
   - `store.orphanedTo` ⇒ thông báo hệ thống "Hộp thư cũ không đọc được trên tài khoản này".
   - `store.migrationWarnings` khác rỗng ⇒ log cảnh báo (checksum lệch).
   - Gọi `store.verifyInvariants()` (log nếu lỗi), `store.purge()`, rồi **reconcile**: với mỗi `store.listPending()` chạy `decide` (core) rồi `store.recordDecision(id, decision)` — TRƯỚC khi start nguồn.
4. **Ghép core → store** (`IngestInput`, trong `store.ts`):
   | Trường | Nguồn | Ghi chú |
   | --- | --- | --- |
   | `sourceId`, `channel`, `routeHint`, `externalId`, `kind`, `receivedAt`, `sourceTs` | `RawInboxItem` | `routeHint` = AUMID với toast |
   | `reliability` | `Source.reliability` | |
   | `logicalSource` | normalize (bảng ánh xạ AUMID → "zalo"/"gmail"…) | bắt buộc, không rỗng |
   | `accountId` | nguồn | store tự tạo dòng `accounts` |
   | `sender {name, handle?, vip?, aliasGroupId?}` | raw + vipMatch | store HMAC tên/handle đã fold |
   | `matchText` | `raw.title + " " + raw.body` (CHƯA cần fold) | chỉ dùng trong RAM để HMAC; không lưu |
   | `title`, `preview` | normalize: redact + cắt | store ép "" nếu nhạy cảm; cắt 200 |
   | `conversation {key, kind, keyQuality, title?}` | raw.conversationKey (toast: `aumid|fold(tiêu đề)`) | store HMAC `key` |
   | `deepLink`, `actions`, `extra` | normalize | `extra` không chứa token |
   | `priority`, `score` | decide sơ bộ / `hintPriority` | 0..4 |
   | `sensitivity`, `otpCode`, `sensitiveUntil?` | classify (detectOtp…) | OTP chỉ RAM |
   | `aiEligible?` | mặc định true khi không nhạy cảm | ép false khi nhạy cảm |
   | `alreadyReadAtSource` | raw | |
   Raw không chuẩn hóa được ⇒ `store.countRejected(sourceId, code)` (giữ I1).
5. **SourceContext → store**: `emit(raw)` = normalize → `store.ingest(input)` → ack `{durable, outcome, itemId}`; `emitBatch(raws,{cursor})` = `store.ingestBatch(sourceId, inputs, {cursor})` (con trỏ cùng giao dịch); `cursor` = `store.cursor(sourceId)`; `markReadAtSource(ids)` = `store.markReadAtSource(sourceId, ids)`; `reportHealth/touchSuccess` = `store.saveHealth(sourceId, {...})`. Sau ingest "stored": `decide` → `store.recordDecision` → `ctx.emit(Activity)` (không bao giờ emit item chưa qua ingest).
6. **Lịch**: `purge()` lúc khởi động + lớp idle; `expireSearchIndex()` mỗi ~30 s; `dropSearchIndex()` khi khóa máy/chia sẻ màn hình; `takeDueSnoozes()` khi khởi động, resume và theo timer (UTC); `dueReminders()` + `setRemind()` cho nhắc lại.
7. **IPC** (`inbox-ipc.ts`): `list` = `store.query(q)` rồi map `StoredItem` → `InboxView` (thêm `sourceLabel`, `sensitive = sensitivity !== "none"`, `state = snoozedUntil > now ? "snoozed" : state`); `mark` read/unread/handled/dismissed = `setState` ("unread" → "seen" là gợi ý), mute-conversation = `muteConversation`, pin = `setPinned`; `snooze` = `snooze(id, until)`; `explain` = `decisions(id)`; `wipe` = `await store.wipe()` (dừng nguồn trước); `health` = `getHealth(sourceId)`; "Xuất" = `exportAll()` (bản rõ — hộp thoại phải nói rõ).
8. **CI**: test inbox cần Node ≥ 22.16 (`backup()`); ma trận 22/24 hiện tại đủ. `store-process` cần `esbuild` (đã có qua vite) và chạy smoke Electron nếu có `node_modules/electron/dist/electron.exe`.
9. Chạy một lần trên ARM64 và trong main process thật (`electron . --smoke` hoặc thủ công).

### API công khai `InboxStore`

```ts
static open(o: InboxStoreOptions): Promise<InboxStore>
mode: "disk" | "memory"; memoryReason?: MemoryReason; orphanedTo?: string; migrationWarnings: number[]
ingest(d: IngestInput): IngestResult
ingestBatch(sourceId: string, inputs: IngestInput[], opts?: { cursor?: string }): IngestResult[]
countRejected(sourceId: string, code: string): void
cursor(sourceId: string): string | undefined
markReadAtSource(sourceId: string, externalIds: string[]): number
recordDecision(idOrAlias: string, d: Omit<Decision, "seq">): Decision
decisions(idOrAlias: string): Decision[]
listPending(): StoredItem[]
get(idOrAlias: string): StoredItem | undefined
query(q: InboxQuery): { items: StoredItem[]; total: number; counts: InboxCounts }
counts(): InboxCounts
search(text: string): string[]; dropSearchIndex(): void; expireSearchIndex(): boolean
otpCode(idOrAlias: string): string | undefined
conversation(id: string): Conversation | undefined
setState(id, state: ItemState): boolean; snooze(id, until: number | null): boolean; setSilenced(id, b): boolean
setRemind(id, { count, nextAt? }): boolean; dueReminders(): StoredItem[]; takeDueSnoozes(): StoredItem[]
muteConversation(convId, until: number | "forever" | null): boolean; setPinned(convId, b): boolean
setMute(scope, target, mode, until | null, reason?): void; clearMute(scope, target): void; activeMutes(at?): MuteEntry[]
deleteItem(idOrAlias): boolean
purge(): PurgeResult
counters(sourceId, day): HealthCounters; totals(): Omit<HealthCounters, "day">
saveHealth(sourceId, partial): void; getHealth(sourceId): SourceHealth | undefined
exportAll(opts?: { includeAliases?: boolean }): ExportRecord[]
integrityCheck(): string; verifyInvariants(): string[]
wipe(): Promise<void>; close(): void
db(), debugSetBeforeCommit(fn)   // CHỈ test/chẩn đoán
```
Hằng: `UNDECRYPTABLE_TITLE`, `DEFAULT_RETENTION` (tin 7 ngày, lịch 30, agent 7, nhạy cảm: nội dung 10 phút / hàng 24 h), `DB_FILE`, `KEY_FILE`, `BACKUP_DIR`.

Hợp đồng `src/core/inbox-types.ts`, `inbox-ipc.ts`, `source.ts` không bị sửa; không thiếu kiểu nào bắt buộc phải thêm.
