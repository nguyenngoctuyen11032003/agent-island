# Thiết kế hộp thư hợp nhất (Inbox) — Gói 2

Trạng thái: THIẾT KẾ, chưa có mã. Ngày viết: 2026-12-17. Nguồn yêu cầu: Prompt mục 3.1(3), 6.1–6.9, 14.4–14.5, 15.2, 19, 20.1–20.2; Đặc tả mục 6.
Quy ước độ tin: **[đã kiểm]** = tôi tự kiểm bằng mã/binary/tài liệu trong phiên này; **[chưa kiểm chứng]** = suy luận hoặc nhớ từ tài liệu, lượt code phải kiểm trước khi dựa vào.

---

## 0. Tóm tắt quyết định

| Hạng mục | Chọn |
| --- | --- |
| Thư viện SQLite | `node:sqlite` (có sẵn trong Node của Electron), bọc sau adapter mỏng `SqliteDb` để đổi được |
| Mã hóa | Khóa dữ liệu (DEK) ngẫu nhiên 32 byte, bọc bằng `safeStorage`; mã hóa **theo cột** bằng AES-256-GCM (`node:crypto`); khóa gộp trùng dùng HMAC; **không** có FTS5 trên nội dung |
| Tìm kiếm | Chỉ mục trong RAM dựng lười từ nội dung đã giải mã (FTS5 chỉ là tùy chọn sau, tắt mặc định) |
| Độ bền | WAL + `synchronous=FULL`; ghi vào DB **trước** khi `arbiter` quyết định hiển thị; con trỏ đồng bộ nguồn cập nhật **cùng giao dịch** với item |
| Khóa file | `locking_mode=EXCLUSIVE` + `busy_timeout` ngắn (cần test 2 tiến trình; dự phòng: file khóa) |
| Vị trí | `<DATA_DIR>/inbox/inbox.db`, `<DATA_DIR>/inbox/inbox.key`; `DATA_DIR` = `AGENT_ISLAND_HOME` hoặc `~/.agent-island` |
| Migration | Danh sách migration nhúng trong mã TS (tsc không chép file `.sql`), chỉ tiến, trong giao dịch, sao lưu trước khi nâng |

---

## 1. Hiện trạng đã đọc (căn cứ để tương thích ngược)

- `src/main/modules/notifications.ts`: `NotificationCenter` chỉ trong RAM, tối đa `MAX_ITEMS = 50`, id `w1`, `w2`… (đếm tăng, **không ổn định qua lần chạy**), "nhắc lại" bằng `setTimeout` (mất khi tắt app), OTP giữ trong `Entry.code` với `CODE_TTL_MS = 10 phút`. Tiến trình PowerShell đọc `UserNotificationListener` mỗi ~1,5 s; lần đầu chỉ lấy "đường cơ sở" (`$known`) nên toast đã có lúc bật **không** thành tin mới; sự kiện `NotificationChanged` không dùng được (0x80070490). Cần: id ổn định + nhập idempotent để catch-up sau ngủ không nhân đôi tin.
- `src/core/notif-rules.ts`: `fold`, `vipMatch`, `detectOtp`, `maskOtp`, `MissedTracker` (đếm "N tin trong DND", không giữ nội dung). Giữ nguyên, **tái dùng** `fold` cho chuẩn hóa và `detectOtp` cho phân loại nhạy cảm.
- `src/core/activity.ts`: `Priority = 0|1|2|3|4`, `Activity`; `src/core/arbiter.ts`: `arbitrate()` thuần, chỉ lọc hoạt động đang sống. Inbox **không** thay arbiter: inbox ghi trước, rồi phát `Activity` cho arbiter như hiện nay (`ctx.emit`).
- `src/main/modules/host.ts`: `ModuleHost`/`ModuleContext` (emit/remove/setData/setDnd). Giao diện `Source` mới (mục 11) nằm **dưới** một module `inbox`, không đổi `host.ts` (file chung).
- `src/core/redact.ts`: `redact()` + `shorten(text, max)`; chưa che OTP, thẻ (Luhn), số tài khoản (Prompt 14.4 yêu cầu mở rộng; việc đó thuộc `redact.ts`, ngoài phạm vi tài liệu này nhưng là **điều kiện** của mục 4).
- `src/main/store.ts`: `SessionStore` ghi JSON bằng `writeFileSync` trễ 1 s: **không** đủ cho "không mất tin". Mẫu `safeStorage` có sẵn ở `assistant.ts` (`encryptString` → base64 vào `secrets.json`) và `calendar.ts` (`available/encrypt/decrypt` tiêm vào).
- `src/main/paths.ts`: `DATA_DIR = join(homedir(), ".agent-island")` cứng; `hook/hook.js` (độc lập, không import) cũng tự tính `~/.agent-island`. Chưa có `AGENT_ISLAND_HOME`. Hiện có `~/.agent-island/{config.json,sessions.json,conversations.json,schedules.json,token,logs,...}`; **chưa có dữ liệu hộp thư nào trên đĩa** → không có gì để di chuyển, chỉ cần không phá file cũ.
- CI `.github/workflows/ci.yml`: ma trận `node: ["20", "24"]` chạy vitest. **`node:sqlite` không có trên Node 20** (thêm ở 22.5.0) → xem mục 2.4. `release.yml` dùng Node 22. Cài đặt hiện tại: NSIS, `release/Agent-Island-Setup-0.1.0.exe` = 104.697.825 byte (≈ 99,9 MiB), `asar: true`, `files: dist/**`. Chưa có mục tiêu portable trong `electron-builder.yml`.
- Quy tắc sở hữu file (`OWNERSHIP.md`): file mới được thêm tự do; sửa `paths.ts` (không thuộc ai = chung), `host.ts`, `index.ts`, `package.json`, `ci.yml`, `electron-builder.yml` phải đi qua mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP".

---

## 2. Chọn thư viện SQLite

### 2.1 Bằng chứng về `node:sqlite` trong Electron 38

| Sự kiện | Nguồn / cách kiểm | Độ tin |
| --- | --- | --- |
| `node_modules/electron` = **38.8.6** | `node_modules/electron/package.json` | đã kiểm |
| Electron 38.0 công bố Node 22.18.0 (trang blog có chỗ ghi 22.16.0 ở đoạn mở đầu, 22.18.0 ở mục Stack Changes), Chromium 140, V8 14.0 | electronjs.org/blog/electron-38-0 | đã kiểm (blog tự mâu thuẫn nhẹ) |
| **Binary thực tế `electron.exe` 38.8.6 nhúng Node `v22.22.0`** (chuỗi `node-v22.22.0` / `v22.22.0` trong binary) | `grep -a` trên `node_modules/electron/dist/electron.exe` (đọc file, không chạy) | đã kiểm (x64) |
| Binary chứa chuỗi `node:sqlite`, `DatabaseSync`, `DatabaseSync::LoadExtension` → module có biên dịch vào | cùng cách | đã kiểm |
| Binary chứa danh sách tùy chọn biên dịch SQLite: `ENABLE_FTS3`, `ENABLE_FTS3_PARENTHESIS`, **`ENABLE_FTS5`**, `ENABLE_RTREE`, `ENABLE_GEOPOLY`, `ENABLE_SESSION`, `ENABLE_DBSTAT_VTAB`, `ENABLE_MATH_FUNCTIONS`, `ENABLE_COLUMN_METADATA`, `ENABLE_PREUPDATE_HOOK`, `ENABLE_RBU` — khớp đúng `deps/sqlite/sqlite.gyp` của Node v22.18.0 | `grep -a`; so với `raw.githubusercontent.com/nodejs/node/v22.18.0/deps/sqlite/sqlite.gyp` | đã kiểm (khớp danh sách; không có `SQLITE_OMIT_*`) |
| Binary có source-id SQLite ngày `2025-07-30` (và một cái `2025-05-29`, nhiều khả năng là bản SQLite riêng của Chromium) | `grep -a` | đã kiểm. Gán `2025-07-30` = SQLite 3.50.4 là **suy luận** (chưa kiểm chứng); `sqlite3.h` của Node v22.18.0 ghi 3.50.2 |
| `node:sqlite` hết cần cờ từ Node **v22.13.0** nhưng vẫn "Stability: 1.1 – Active development" | nodejs.org/docs/latest-v22.x/api/sqlite.html | đã kiểm |
| `DatabaseSync` option `timeout` (busy timeout) từ v22.16.0; `backup()` từ v22.16.0; `allowExtension` mặc định false | cùng trang | đã kiểm |
| Không có `serialize/deserialize`, không có `db.pragma()`, không có `db.transaction()`; `@types/node` 22.20.8 (đã cài) khai báo: `exec, prepare, close, open, function, aggregate, loadExtension, enableLoadExtension, location, createSession, applyChangeset` | `node_modules/@types/node/sqlite.d.ts` | đã kiểm → ta tự viết `tx()` và dùng `PRAGMA` qua `exec`/`prepare` |
| Chạy thật trong tiến trình main của Electron 38.8.6 trên Windows x64 **và** ARM64 | — | **chưa kiểm chứng**: tôi không được chạy app. Bước 0 của lượt code: in `process.versions.node`, `select sqlite_version()`, `pragma compile_options` trong main, trên x64 và ARM64 |

### 2.2 So sánh

| Tiêu chí | `node:sqlite` | `better-sqlite3` | `sql.js` (WASM) |
| --- | --- | --- | --- |
| Chi phí bộ cài | **0 byte** (đã nằm trong Electron) | Thêm 1 file `.node` mỗi kiến trúc (kích thước **chưa đo**); cần `asarUnpack` | WASM + JS (kích thước **chưa đo**) |
| Biên dịch / ABI | Không. Đi theo Node của Electron, không có ABI riêng | Native addon: phải khớp ABI Electron. Có prebuild, nếu thiếu thì `electron-rebuild`/node-gyp cần Python + Visual Studio Build Tools | Không |
| ARM64 | Cùng cơ chế với Electron ARM64 (chưa kiểm chạy) | Cần prebuild `win32-arm64` hoặc tự build. Trang release v13.1.0 ghi "Windows Arm64 build is currently failing, stay on v13.0.3" (đã kiểm, qua WebFetch; lúc nào đã sửa: chưa kiểm chứng) | Chạy mọi nơi |
| Mỗi lần nâng Electron | Chạy lại test | Có thể phải chờ/ép rebuild; từng có issue prebuild Electron mới | Không |
| FTS5 | Có (bằng chứng ở 2.1) | Có (`docs/compilation.md`: FTS5 bật mặc định) | Không thấy nói trong README; **chưa kiểm chứng** |
| Độ bền ghi | Ghi trực tiếp file, WAL, fsync | Như vậy | **Cơ sở dữ liệu nằm trong RAM; muốn lưu phải `db.export()` cả file** (README) → mỗi lần ghi là chép toàn bộ DB hoặc chấp nhận mất tin khi crash: **vi phạm "ghi trước hiển thị"** |
| API đồng bộ trên main | Có (`DatabaseSync`) | Có | Có |
| Ổn định API | "Active development" (1.1); nhưng Electron ghim Node theo major | Ổn định lâu năm | Ổn định |
| Giấy phép | Node: MIT; SQLite: public domain | MIT | MIT |
| Tính năng thiếu | Không `transaction()`, `pragma()`, `serialize` | Đủ | Không file thật |
| Mã hóa cả file | Không | Không (cần bản fork SQLCipher/multiple-ciphers: thêm native build) | Không |

### 2.3 Quyết định: `node:sqlite`

Lý do theo thứ tự trọng lượng: (1) bộ cài +0 MB trong khi đang 99,9 MiB so với mục tiêu ≤ 85 MB, mỗi MB đều quý; (2) không biên dịch, không ABI, không rủi ro ARM64 riêng của addon; (3) FTS5 sẵn dù ta chưa dùng; (4) sql.js loại vì độ bền; (5) better-sqlite3 là phương án lùi khi `node:sqlite` hỏng trên một kiến trúc.
Giảm rủi ro "Active development": mọi truy cập qua `SqliteDb` (≤ ~120 dòng) với đúng các hàm `exec/run/get/all/tx/close/backup`; kiểu trả về do ta định nghĩa, không để `node:sqlite` rò vào phần còn lại. Đổi sang `better-sqlite3` = viết lại 1 file.

```ts
// src/main/inbox/sqlite.ts
export interface SqliteDb {
  exec(sql: string): void;
  run(sql: string, ...p: SqlValue[]): { changes: number; lastInsertRowid: number | bigint };
  get<T>(sql: string, ...p: SqlValue[]): T | undefined;
  all<T>(sql: string, ...p: SqlValue[]): T[];
  /** BEGIN IMMEDIATE … COMMIT; lỗi → ROLLBACK; lồng nhau → SAVEPOINT. */
  tx<T>(fn: () => T): T;
  backup(dest: string): Promise<void>;
  close(): void;
}
export type SqlValue = string | number | bigint | null | Uint8Array;
```
Cache `prepare()` theo chuỗi SQL (Map) vì `node:sqlite` không có sẵn cache.

### 2.4 Hệ quả cho dự án (cần người tích hợp làm)

- **CI**: ma trận Node `["20","24"]` sẽ làm test inbox lỗi trên Node 20. Đề xuất bỏ `"20"`, thay bằng `["22","24"]` (22 = cùng dòng với Node trong Electron). Hôm nay là 2026-12-17; Node 20 đã hết hỗ trợ (ngày kết thúc LTS **chưa kiểm chứng** trong phiên này). Phương án tối thiểu nếu không muốn đổi CI: test inbox dùng `describe.skipIf(!hasNodeSqlite)`; nhưng khi đó Node 20 không bảo vệ gì cho lõi quan trọng nhất, nên không khuyến nghị.
- `vitest` chạy dưới Node thường (máy dev: v24.19.0), **không** phải dưới Electron → phải kiểm thêm ít nhất một lần trong Electron thật (bước 0). Khác biệt phiên bản SQLite giữa Node dev/CI và Electron chấp nhận được vì chỉ dùng SQL chuẩn (STRICT, partial index, `ON CONFLICT … DO UPDATE`, WAL: đều có từ SQLite ≤ 3.37).
- `safeStorage` (module `electron`) **không** được import trong lõi inbox; tiêm qua `KeyWrapper` để test không cần binary Electron (mục 9).

---

## 3. Mô hình dữ liệu (TypeScript)

Đặt tại `src/core/inbox-types.ts` (thuần, không import `electron`/`node:*`).

```ts
import type { Priority } from "./activity";

export type InboxKind = "message" | "mention" | "email" | "invite" | "reminder" | "agent" | "system" | "missed-call";
export type CaptureChannel = "windows-toast" | "api" | "imap" | "ical" | "hook" | "browser-ext" | "internal" | "plugin";
export type Reliability = "high" | "medium" | "best-effort";
/** Thứ hạng khi gộp: kênh giàu thông tin hơn thắng. api > imap > hook > plugin > ical > browser-ext > windows-toast > internal. */
export const CHANNEL_RANK: Record<CaptureChannel, number> = { api: 7, imap: 6, hook: 5, plugin: 4, ical: 3, "browser-ext": 2, "windows-toast": 1, internal: 0 };

export type Sensitivity = "none" | "otp" | "bank" | "credential" | "health" | "user-marked";
/** Trạng thái xử lý do NGƯỜI DÙNG điều khiển. "Hoãn" và "im lặng" là hai thuộc tính riêng (snoozedUntil, silenced), không phải giá trị state, để khôi phục được trạng thái trước đó. */
export type ItemState = "new" | "seen" | "read" | "handled" | "dismissed";
export type EffectiveState = ItemState | "snoozed";           // tính bằng effectiveState(item, now), không lưu

export type DeepLink =
  | { kind: "aumid"; aumid: string }                          // mở app qua shell:AppsFolder (validAumid trong notifications.ts)
  | { kind: "uri"; uri: string }                              // chỉ scheme trong danh sách cho phép (https, mailto, tg, ms-teams, slack, discord…); cấm file:, javascript:, data:
  | { kind: "none" };

export interface InboxItem {
  /** Ổn định qua lần chạy: sha256("v1|"+sourceId+"|"+externalId) cắt 128 bit hex; không có externalId → xem 6.2. */
  id: string;
  /** Nguồn thực (một instance, vd "windows-toast", "gmail:acc_k3x9"). */
  sourceId: string;
  /** Nguồn LOGIC dùng để gộp trùng: "gmail" | "zalo" | "telegram" | "teams" | "calendar" | "agent" | … (toast Chrome của trang Gmail → "gmail"). */
  logicalSource: string;
  accountId?: string;
  /** "Đường nhận" = sourceId (+ AUMID với toast). Gộp trùng chỉ xảy ra giữa HAI đường khác nhau (6.3). */
  route: string;
  /** Mọi kênh đã thấy tin này (sau gộp). */
  channels: CaptureChannel[];
  reliability: Reliability;
  externalId?: string;

  kind: InboxKind;
  conversationId?: string;
  sender?: SenderRef;
  /** Đã qua redact + cắt; rỗng ("") khi sensitivity != "none". */
  title: string;
  /** Đã qua redact, ≤ 200 ký tự; rỗng khi nhạy cảm (UI hiện "Tin từ <app>"). */
  preview: string;
  deepLink: DeepLink;
  actions: Array<"open" | "reply" | "mark-read" | "snooze" | "mute-conversation" | "to-task" | "to-event" | "copy-code">;

  priority: Priority;               // 0..4, cùng thang với activity.ts
  score: number;                    // điểm cộng dồn trước khi quy về mức
  state: ItemState;
  stateChangedAt: number;
  snoozedUntil?: number;            // epoch ms
  silenced: boolean;                // im lặng (do mute/luật); vẫn nằm trong hộp thư
  remind: { count: number; nextAt?: number };   // chính sách nhắc lại tin khẩn (6.4: 15', 30', tối đa 3)

  decision: DecisionSummary;        // bản mới nhất; chuỗi đầy đủ ở bảng decisions

  sensitivity: Sensitivity;
  /** false = TUYỆT ĐỐI không đưa vào prompt/tóm tắt AI, không gửi ra ngoài máy. Luôn false khi sensitivity != "none". */
  aiEligible: boolean;
  /** OTP: thời điểm phải xóa nội dung (mặc định receivedAt + CODE_TTL_MS). Mã nằm RAM, KHÔNG nằm DB. */
  sensitiveUntil?: number;

  receivedAt: number;               // epoch ms UTC, đã kẹp ≤ now + 60 s
  sourceTs?: number;                // giờ nguồn tự khai (không tin để sắp xếp)
  capturedAt: number;               // lúc ghi DB
  expiresAt: number;                // hạn lưu (mục 7)
}

export interface SenderRef {
  /** HMAC-SHA256(khóa phụ, fold(tên)+"|"+handle) — để so khớp/đếm mà DB không lộ tên. */
  key: string;
  name: string;                     // hiển thị; nằm trong payload mã hóa
  handle?: string;                  // email/@user/số điện thoại; payload mã hóa
  vip: boolean;
  aliasGroupId?: string;            // cùng một người trên nhiều nền tảng (6.4)
}

export type ConversationKind = "dm" | "group" | "channel" | "thread" | "email-thread" | "calendar" | "agent-session" | "unknown";
export interface Conversation {
  id: string;                       // sha256(sourceId|externalKey) cắt 128 bit
  sourceId: string;
  accountId?: string;
  externalKey: string;
  /** "exact": id cuộc trò chuyện từ API. "derived": suy ra từ (AUMID + tiêu đề toast) — có thể gộp nhầm/tách nhầm. */
  keyQuality: "exact" | "derived";
  kind: ConversationKind;
  title?: string;
  lastItemAt: number;
  mutedUntil?: number;              // null/undefined = không im; Infinity không lưu: dùng mutedForever
  mutedForever: boolean;
  pinned: boolean;
}

/** Lý do hiển thị/ẩn: dùng để trả lời "vì sao tin này bị chặn/được bung". Mã ổn định, câu chữ do i18n. */
export type ReasonCode =
  // Tăng/giảm mức
  | "vip" | "keyword" | "mention" | "repeat-sender" | "missed-call" | "call" | "calendar-soon" | "agent-permission"
  | "noise-aumid" | "promo" | "low-engagement"
  // Ngữ cảnh đang giữ/ẩn
  | "dnd" | "meeting" | "focus" | "fullscreen" | "screen-share" | "locked" | "profile:quiet"
  // Im lặng/hoãn
  | "muted-conversation" | "muted-source" | "muted-account" | "muted-app" | "snoozed" | "user-rule"
  // Chống bão / gộp
  | "storm-throttle" | "conversation-cooldown" | "grouped"
  // Riêng tư / sức khỏe nguồn
  | "sensitive-redacted" | "source-unreliable" | "source-degraded"
  // Mặc định
  | "default-show" | "default-inbox-only";

export interface DecisionReason { code: ReasonCode; ruleId?: string; weight?: number; params?: Record<string, string | number> }

/** Verdict KHÔNG BAO GIỜ xóa item; chỉ quyết định bề mặt hiển thị. */
export type Verdict =
  | "pending"      // đã ghi, chưa quyết (chỉ tồn tại giữa 2 giao dịch hoặc sau crash; bước reconcile xử lý)
  | "show"         // hiện trên island (surface: notice | compact | chip)
  | "hold"         // giữ lại vì ngữ cảnh (DND/họp/phim…); sẽ vào "Bạn đã bỏ lỡ" khi hết
  | "inbox-only"   // chỉ vào hộp thư + huy hiệu, không bung
  | "silent";      // im lặng theo mute/luật; vẫn trong hộp thư (mục "Đã im lặng") và vẫn được đếm

export interface DecisionContext {          // ảnh chụp đầu vào của quyết định (để tái hiện/giải thích, test tính xác định)
  at: number; dnd: boolean; dndOwners: string[]; profileId?: string; locked: boolean; screenShare: boolean; fullscreen: boolean;
  storm?: { conversationCount1m: number; sourceCount1m: number };
  rulesVersion: number; builtinRulesVersion: number;
}
export interface Decision {
  seq: number;                              // 1,2,3… theo item
  at: number;
  verdict: Verdict;
  surface?: "notice" | "compact" | "chip" | "badge";
  priority: Priority;
  score: number;
  reasons: DecisionReason[];                // verdict != show ⇒ ít nhất 1 lý do; verdict == show ⇒ ít nhất 1 lý do (kể cả "default-show")
  ctx: DecisionContext;
}
export type DecisionSummary = Pick<Decision, "seq" | "verdict" | "surface" | "reasons" | "at">;

/** Phần MÃ HÓA trong DB (cột payload_enc), JSON rồi AES-256-GCM. */
export interface InboxPayload {
  v: 1;
  sender?: { name: string; handle?: string; aliasGroupId?: string };
  conversationTitle?: string;
  title: string;
  preview: string;
  deepLink: DeepLink;
  actions: InboxItem["actions"];
  /** Chỉ có ở nguồn đã chuẩn hóa; không bao giờ chứa token/khóa. */
  extra?: Record<string, string>;
}

// ---------------- Sức khỏe nguồn ----------------
export type SourceStatus = "starting" | "ok" | "degraded" | "failing" | "needs-auth" | "disabled";
export type HealthReason =
  | "permission-revoked" | "app-notifications-off" | "source-app-not-running" | "token-expired" | "offline" | "rate-limited"
  | "helper-died" | "unsupported-os" | "sync-stalled" | "no-data-24h" | "bad-config" | "unknown";

export interface SourceHealth {
  sourceId: string;
  status: SourceStatus;
  reason?: HealthReason;
  /** Văn bản ngắn cho người dùng, ĐÃ che bí mật, KHÔNG chứa nội dung tin. */
  detail?: string;
  /** "Cách kết nối đang dùng" + độ trễ ước tính (Prompt 19.4). */
  connectionMode: string;           // vd "Gmail API (OAuth)", "Thông báo Windows", "iCal"
  estLatencyMs?: number;
  reliability: Reliability;
  lastEventAt?: number;             // lần cuối có DỮ LIỆU (tin) từ nguồn
  lastSuccessAt?: number;           // lần cuối kết nối/đồng bộ thành công (kể cả không có tin mới)
  lastErrorAt?: number;
  consecutiveFailures: number;
  nextRetryAt?: number;
  counters: HealthCounters;         // của ngày hôm nay (giờ máy)
}

/** "X tin vào, X tin ra". Mọi số tăng TRONG CÙNG giao dịch với thao tác DB tương ứng. */
export interface HealthCounters {
  day: string;                      // "YYYY-MM-DD" giờ địa phương
  received: number;                 // nguồn đã giao cho Inbox (kể cả trùng/hỏng)
  storedNew: number;                // tạo item mới
  merged: number;                   // gộp vào item có sẵn (đường khác, trong ±90 s)
  replayed: number;                 // cùng id/alias đã có (catch-up, đọc lại Action Center)
  rejected: number;                 // hỏng/không hợp lệ; chi tiết theo lý do ở rejected:<code>
  decidedShow: number; decidedHold: number; decidedInboxOnly: number; decidedSilent: number;   // verdict ĐẦU TIÊN của item mới
  released: number;                 // hold → show/inbox-only khi hết ngữ cảnh
  expired: number; expiredUnseen: number;     // hết hạn lưu (unseen = còn state "new" mức ≥3)
  purgedByUser: number;
}
/** Bất biến (kiểm bằng verifyInvariants, chạy cuối mỗi test và mỗi lần mở app):
 *  I1  received = storedNew + merged + replayed + rejected
 *  I2  storedNew = decidedShow + decidedHold + decidedInboxOnly + decidedSilent + COUNT(items captured trong ngày, verdict='pending')
 *  I3  COUNT(items captured trong ngày) = storedNew − (item của ngày đó đã expired/purged)
 */

// ---------------- Dữ liệu thô từ nguồn ----------------
export interface RawInboxItem {
  sourceId: string;
  channel: CaptureChannel;
  /** AUMID với toast; "" với nguồn khác. Ghép vào route. */
  routeHint?: string;
  externalId?: string;              // id ổn định phía nguồn. Toast: `${aumid}|${winId}|${creationTimeMs}` (winId một mình KHÔNG đủ: Windows tái dùng số)
  kind: InboxKind;
  logicalSource?: string;           // không có → Inbox suy từ sourceId/AUMID bằng bảng ánh xạ
  receivedAt: number;
  sourceTs?: number;
  senderName?: string; senderHandle?: string;
  conversationKey?: string; conversationKind?: ConversationKind; conversationTitle?: string;
  title?: string; body?: string;     // CHỮ THÔ: chỉ tồn tại trong RAM đến hết bước normalize
  mentionsMe?: boolean; isCall?: boolean; alreadyReadAtSource?: boolean;
  hintPriority?: Priority;           // nguồn gợi ý (vd lời mời lịch sắp diễn ra); không ràng buộc
  deepLink?: DeepLink;
}
```

`effectiveState(item, now)`: `snoozedUntil > now` ⇒ `"snoozed"`, ngược lại `state`. Thuần, nằm trong core.

---

## 4. Luồng nhập (ghi trước, hiển thị sau)

```
Source.emit(raw) ──► normalize+classify (thuần, RAM) ──► TXN A [BEGIN IMMEDIATE]
                         │                                 counters.received++
                         │                                 dedupe/insert/merge/alias
                         │                                 counters.storedNew|merged|replayed|rejected++
                         │                                 (nếu có) sources.cursor = …   ← cùng giao dịch
                         │                               COMMIT (fsync, synchronous=FULL)
                         ▼                                     │
                  emit() trả Promise<Ack> ◄────────────────────┘   (chỉ resolve SAU commit)
                                                                │
                              decide(item, ctx) (thuần) ──► TXN B: items.verdict, decisions row,
                                                              counters.decided*  ──► arbiter/ctx.emit(Activity)
```

Quy tắc cứng:
1. **Không có đường nào đến `ctx.emit` mà chưa qua TXN A.** Test kiểm bằng cách tiêm `Surface` giả và assert `surface.show` chỉ được gọi với id đã có trong DB.
2. **Ack sau commit.** Nguồn chỉ được xóa toast khỏi Action Center (`remove:<id>` ở `notifications.ts`), hoặc tiến con trỏ (`historyId`, `deltaLink`, `syncToken`), sau khi `emit()` resolve. Tiến con trỏ đi **cùng** TXN A qua `emitBatch(items, { cursor })`.
3. **Chết giữa A và B**: item còn `verdict='pending'`. Lúc khởi động `reconcile()` quyết định lại mọi item pending (và đưa vào "Bạn đã bỏ lỡ" nếu quá cũ), rồi mới mở nguồn.
4. **Phân loại nhạy cảm TRƯỚC redact, TRƯỚC khi ghi.** `classify(raw)` dùng `detectOtp` (đã có) + từ khóa ngân hàng/mật khẩu tiếng Việt và Anh ("otp", "mã xác thực", "số dư", "giao dịch", "mật khẩu"…, danh sách người dùng sửa được). Nếu `sensitivity != none`: `title=""`, `preview=""`, payload chỉ giữ tên app + cờ; mã OTP nằm trong `Map<id, {code, until}>` ở RAM (như `Entry.code` hiện nay), hết hạn `CODE_TTL_MS`. Với nguồn không phải toast (email, v.v.) chạy cùng bộ phân loại.
5. Văn bản thô (`raw.title/body`) không được log, không được ghi, không rời hàm `normalize`.
6. Mất DB/khóa: Inbox chuyển **chế độ RAM** (`:memory:`, cùng mã) và đặt `SourceHealth.reason` cho nguồn `inbox`; island phải hiện "tin sẽ mất khi tắt ứng dụng". Không bao giờ rơi về ghi plaintext.
7. Hiệu năng: nhập theo lô (một TXN cho tối đa ~100 item hoặc 50 ms). Với ~500 tin/phút (bão) và `synchronous=FULL`, số commit/giây thấp; **chưa đo** độ trễ fsync trên HDD/laptop cũ → đo ở bước 0, nếu > 20 ms/commit thì tăng kích thước lô, **không** hạ `synchronous`.
8. Toàn bộ DB chạy trên luồng main (đồng bộ, mỗi thao tác ≲ vài ms). Nếu đo thấy > 8 ms chặn (ngân sách khung hình) thì chuyển `InboxStore` vào `worker_threads` — API `InboxStore` đã bất đồng bộ nên đổi không lan ra ngoài.

---

## 5. Schema SQLite

`PRAGMA` mở kết nối (theo thứ tự; `auto_vacuum` phải đặt **trước** khi tạo bảng đầu tiên):

```sql
PRAGMA locking_mode = EXCLUSIVE;       -- đặt trước journal_mode; khóa độc quyền kể từ lần đọc/ghi đầu (xem 10.4)
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;             -- bền cả khi mất điện; KHÔNG hạ xuống NORMAL (NORMAL có thể mất giao dịch đã commit khi mất điện)
PRAGMA foreign_keys = ON;              -- node:sqlite mặc định bật; đặt lại cho chắc
PRAGMA trusted_schema = OFF;
PRAGMA secure_delete = ON;             -- xóa bằng cách ghi đè; hợp với "xóa theo hạn" và "xóa toàn bộ"
PRAGMA auto_vacuum = INCREMENTAL;      -- chỉ có hiệu lực nếu đặt trước khi tạo bảng (migration 0001)
PRAGMA wal_autocheckpoint = 1000;
PRAGMA journal_size_limit = 8388608;   -- 8 MiB
PRAGMA temp_store = MEMORY;
```
`DatabaseSync` mở với `{ timeout: 2000, enableForeignKeyConstraints: true, allowExtension: false }`. Sau khi mở: `BEGIN IMMEDIATE; COMMIT;` ngay để chiếm khóa độc quyền (nếu `SQLITE_BUSY` ⇒ bản khác đang dùng, mục 10.4).

Migration `0001_init` (nhúng trong `src/main/inbox/migrations.ts` dưới dạng chuỗi; mọi bảng `STRICT`, cần SQLite ≥ 3.37 — có ở mọi bản liên quan):

```sql
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL,
  app_version TEXT NOT NULL, checksum TEXT NOT NULL
) STRICT;

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
-- khóa dùng: install_id, key_id, builtin_rules_version, rules_version, last_purge_at, created_by_app_version

CREATE TABLE accounts (
  id          TEXT PRIMARY KEY,                       -- "acc_" + 10 ký tự ngẫu nhiên
  provider    TEXT NOT NULL,                          -- gmail | graph | telegram | windows | ical | …
  label_enc   BLOB,                                   -- AES-GCM: tên hiển thị / email (PII)
  color       TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at  INTEGER NOT NULL
) STRICT;

CREATE TABLE sources (
  id          TEXT PRIMARY KEY,                       -- "windows-toast", "gmail:acc_k3x9"
  type        TEXT NOT NULL,
  account_id  TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  channel     TEXT NOT NULL,
  reliability TEXT NOT NULL CHECK (reliability IN ('high','medium','best-effort')),
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  cursor      TEXT,                                   -- historyId / deltaLink / syncToken. KHÔNG chứa token đăng nhập (token ở safeStorage riêng)
  cursor_at   INTEGER,
  created_at  INTEGER NOT NULL
) STRICT;

CREATE TABLE source_health (
  source_id            TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
  status               TEXT NOT NULL CHECK (status IN ('starting','ok','degraded','failing','needs-auth','disabled')),
  reason               TEXT,
  detail               TEXT,                          -- đã che bí mật; không chứa nội dung tin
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
  external_key TEXT NOT NULL,                         -- toast: sha256(aumid|fold(tiêu đề)) → keyQuality 'derived'
  key_quality  TEXT NOT NULL CHECK (key_quality IN ('exact','derived')),
  kind         TEXT NOT NULL,
  title_enc    BLOB,
  last_item_at INTEGER NOT NULL,
  muted_until  INTEGER,                               -- NULL = không im theo giờ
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
  channels      TEXT NOT NULL,                        -- JSON mảng đã sắp xếp: ["api","windows-toast"]
  reliability   TEXT NOT NULL CHECK (reliability IN ('high','medium','best-effort')),
  external_id   TEXT,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('message','mention','email','invite','reminder','agent','system','missed-call')),
  sender_key    TEXT,                                 -- HMAC (không đảo ngược)
  dedupe_key    TEXT NOT NULL,                        -- HMAC(logical_source|sender_norm|text_norm) — xem 6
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
  payload_enc   BLOB,                                 -- NULL sau khi hết hạn nhạy cảm / hỏng khóa
  payload_ver   INTEGER NOT NULL DEFAULT 1,
  received_at   INTEGER NOT NULL,
  source_ts     INTEGER,
  captured_at   INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  CHECK (sensitivity = 'none' OR ai_eligible = 0)     -- ràng buộc cứng: nhạy cảm ⇒ không vào AI
) STRICT;
CREATE UNIQUE INDEX uq_items_ext     ON items(source_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX idx_items_open          ON items(priority DESC, received_at DESC) WHERE state IN ('new','seen');
CREATE INDEX idx_items_conv          ON items(conversation_id, received_at DESC);
CREATE INDEX idx_items_dedupe        ON items(dedupe_key, received_at);
CREATE INDEX idx_items_source        ON items(source_id, received_at DESC);
CREATE INDEX idx_items_expires       ON items(expires_at);
CREATE INDEX idx_items_snooze        ON items(snoozed_until) WHERE snoozed_until IS NOT NULL;
CREATE INDEX idx_items_remind        ON items(next_remind_at) WHERE next_remind_at IS NOT NULL;
CREATE INDEX idx_items_pending       ON items(captured_at) WHERE verdict = 'pending';
CREATE INDEX idx_items_hold          ON items(received_at) WHERE verdict = 'hold';
CREATE INDEX idx_items_captured      ON items(captured_at);

-- Một item có nhiều id có thể đã thấy (item A từ toast, sau đó API gửi cùng tin với id khác → gộp vào A).
-- Bảng này giữ id của bản gộp để lần phát lại (catch-up) KHÔNG tạo item mới.
CREATE TABLE item_aliases (
  alias_id TEXT PRIMARY KEY,
  item_id  TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  route    TEXT NOT NULL,
  seen_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_alias_item ON item_aliases(item_id);

-- Chuỗi quyết định (giải thích "vì sao"). Giữ tối đa 20 dòng/ item; xóa theo item.
CREATE TABLE decisions (
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  at         INTEGER NOT NULL,
  verdict    TEXT NOT NULL,
  surface    TEXT,
  priority   INTEGER NOT NULL,
  score      INTEGER NOT NULL,
  reasons    TEXT NOT NULL,                           -- JSON DecisionReason[]
  ctx        TEXT NOT NULL,                           -- JSON DecisionContext
  PRIMARY KEY (item_id, seq)
) STRICT, WITHOUT ROWID;

CREATE TABLE rules (
  id          TEXT PRIMARY KEY,
  origin      TEXT NOT NULL CHECK (origin IN ('builtin','user','learned')),   -- thắng: user > builtin > learned (Prompt 20.2)
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  position    INTEGER NOT NULL,
  cond_json   TEXT NOT NULL,                          -- RuleCondition (có validate như settings-fragments/validate.ts)
  action_json TEXT NOT NULL,                          -- RuleAction: {priority?|boost?|verdict?|silence?|vip?|alert?}
  hits        INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL, updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_rules_pos ON rules(origin, position);

-- Im lặng/hoãn ở mức CUỘC TRÒ CHUYỆN đã nằm ở conversations.muted_*; bảng này cho mức NGUỒN/TÀI KHOẢN/ỨNG DỤNG và hoãn có hẹn giờ.
-- Hoãn từng item nằm ở items.snoozed_until (một nguồn sự thật duy nhất cho mỗi mức).
CREATE TABLE mutes (
  id          INTEGER PRIMARY KEY,
  scope       TEXT NOT NULL CHECK (scope IN ('source','account','app','logical_source')),
  target      TEXT NOT NULL,                          -- sourceId | accountId | AUMID | logicalSource
  mode        TEXT NOT NULL CHECK (mode IN ('snooze','mute')),
  until       INTEGER,                                -- NULL = vĩnh viễn
  reason      TEXT,
  created_at  INTEGER NOT NULL,
  UNIQUE (scope, target)
) STRICT;
CREATE INDEX idx_mutes_until ON mutes(until) WHERE until IS NOT NULL;

-- Bộ đếm vào/ra theo nguồn × ngày × số đo (EAV: thêm số đo không cần migration).
CREATE TABLE health_counters (
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  day       TEXT NOT NULL,                            -- "YYYY-MM-DD" giờ địa phương
  metric    TEXT NOT NULL,                            -- received | stored_new | merged | replayed | rejected | rejected:<code> | decided_show | … | expired | expired_unseen | released | purged_user
  value     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (source_id, day, metric)
) STRICT, WITHOUT ROWID;
```
Nhập một số đo: `INSERT INTO health_counters VALUES (?,?,?,1) ON CONFLICT(source_id,day,metric) DO UPDATE SET value = value + 1;` — luôn nằm trong TXN của thao tác tạo ra nó.
Giữ bộ đếm 90 ngày (xóa theo `day`).

Ghi chú:
- **Không dùng trigger** (khó test, ẩn logic). Mọi ràng buộc nghiệp vụ ở `InboxStore` + `CHECK`.
- `items.channels` là JSON vì chỉ đọc cả mảng; không truy vấn theo kênh.
- Không có cột `unread_count`: tính bằng `COUNT(*)` trên `idx_items_open` (tránh lệch số).
- 10.000 item truy vấn "hộp thư mở" (`ORDER BY priority DESC, received_at DESC LIMIT 100`) đi qua `idx_items_open` → kỳ vọng < 50 ms (mục 6.9); **chưa đo**, thành bài bench ở mục 12.

---

## 6. Khử trùng và gộp (Prompt 20.2: cùng tin, hai đường, ±90 s)

### 6.1 Khóa gộp

```
sender_norm = fold(tên hiển thị) + "|" + fold(handle ?? "")            // fold của notif-rules.ts
text_norm   = fold(title + " " + body)  → bỏ "…"/"..." cuối → gộp khoảng trắng → lấy 48 ký tự đầu
dedupe_key  = HMAC-SHA256(K_dedupe, logicalSource + "\0" + sender_norm + "\0" + text_norm)  → hex 32 ký tự
```
- Lấy **tiền tố** 48 ký tự vì toast thường bị cắt ("…") còn API có đủ.
- `K_dedupe` = HKDF(DEK, "inbox-dedupe"): DB không cho phép dò từ điển nội dung tin. Hệ quả: đổi DEK = đổi mọi `dedupe_key` (khi xoay khóa phải tính lại hoặc chấp nhận mất khả năng gộp với tin cũ; dùng `key_id` trong `meta`).
- Item nhạy cảm không có văn bản: `text_norm` = `"[sensitive]"+app`; **không** gộp item nhạy cảm với nhau (nếu không, hai OTP khác nhau cùng ngân hàng sẽ bị gộp thành một). Với item nhạy cảm chỉ gộp theo `externalId`/id.

### 6.2 Id ổn định (idempotent)

- Có `externalId`: `id = sha256("v1|"+sourceId+"|"+externalId)[0:32]`.
- Toast: `externalId = aumid|winId|creationTimeMs` (Windows có thể tái dùng `winId`; thời điểm tạo làm khóa duy nhất). Đọc lại Action Center sau ngủ → cùng id → `replayed++`, không nhân đôi.
- Không có `externalId`: `id = sha256("v1|"+sourceId+"|"+sender_key+"|"+text_norm+"|"+floor(receivedAt/1000))[0:32]`.
- Lưu ý với helper hiện có: `notifications.ts` bỏ qua toast đã tồn tại lúc bật/lúc đọc đầu. Thiết kế mới yêu cầu helper phát **toàn bộ** Action Center khi (re)start và khi resume, nhận `replayed` là hợp lệ. (Thay đổi helper là việc của lượt code gói 1/2, không làm ở đây.)

### 6.3 Thuật toán nhập một item đã chuẩn hóa `d`

```
TXN A:
  received++
  if invalid(d)                         → rejected++ (+ rejected:<code>); COMMIT; return
  a = SELECT item_id FROM item_aliases WHERE alias_id = d.id
  if a or EXISTS items.id = d.id        → replayed++; (cập nhật nhẹ: read-at-source, channels); COMMIT; return
  cand = SELECT * FROM items
         WHERE dedupe_key = d.dedupe_key AND received_at BETWEEN d.receivedAt-90000 AND d.receivedAt+90000
           AND route <> d.route AND sensitivity = 'none'
         ORDER BY received_at ASC LIMIT 1                       -- so với item SỚM nhất ⇒ không bắc cầu vô hạn
  if cand                               → merge(cand, d): channels ∪= d.channel;
                                          nếu rank(d.channel) > rank(cand kênh tốt nhất): thay payload/externalId/title/preview/deepLink/kind-giàu-hơn
                                          (hòa hạng: giữ bản có external_id; hòa tiếp: id nhỏ hơn thắng → giao hoán),
                                          INSERT item_aliases(d.id → cand.id); merged++; COMMIT; return
  INSERT items(…)                       → storedNew++
  upsert conversation, cập nhật last_item_at
  COMMIT
```
Bất biến cần giữ:
- **Chỉ gộp giữa hai đường khác nhau** (`route <>`). Hai tin "ok" y hệt, cùng người, cùng một đường trong 90 s là **hai tin thật** → không gộp (nếu không sẽ vi phạm "mất tin = 0"). Trùng cùng đường chỉ được nhận ra qua id/alias.
- Gộp là **giao hoán**: thứ tự đến của hai đường không đổi tập item cuối (test mục 12, P4).
- Tin đã `handled/dismissed` mà bản gộp đến sau: **không** hồi sinh trạng thái `new` (giữ state người dùng đã đặt); chỉ cộng `channels`.
- Bắc cầu: A→B 80 s, B→C 80 s, A→C 160 s: so với item sớm nhất nên C **không** gộp vào A (nếu B chưa phải item riêng thì C có thể là item mới). Hành vi này được ghi vào test để không đổi ngầm.

---

## 7. Hạn lưu, xóa, giới hạn dung lượng

- `expires_at = received_at + retention(kind)`: mặc định tin 7 ngày; lịch/`invite`/`reminder` 30 ngày; `agent` 7 ngày (Prompt 6.1). Cấu hình ở fragment cài đặt mới `features.inbox` (do người tích hợp thêm): `persist` (mặc định **false** cho đến khi onboarding bật — Prompt 6.1), `retentionDays.message`, `retentionDays.calendar`, `maxItems` (mặc định 20 000), `maxMB`.
- Nhạy cảm: `sensitive_until` (mặc định nhận + 10 phút = `CODE_TTL_MS`): sau đó `payload_enc = NULL`, `title/preview` mất; hàng còn (để đếm "đã bắt được") đến `expires_at` ngắn hơn (mặc định 24 h).
- **Purge** chạy ở lớp lập lịch `idle` (Prompt 5.4) + một lần lúc khởi động: `DELETE FROM items WHERE expires_at <= ? LIMIT`-bằng-`rowid IN (SELECT … LIMIT 500)`, lặp từng lô trong TXN riêng để không giữ khóa lâu; sau đó `PRAGMA incremental_vacuum(200)`. Mỗi lô tăng `expired` (và `expired_unseen` nếu `state='new' AND priority>=3`). `ON DELETE CASCADE` dọn `decisions` và `item_aliases`.
- Vượt `maxItems`/`maxMB`: xóa theo thứ tự `handled/dismissed` cũ nhất → `read` → `seen` → không bao giờ xóa `new` mức ≥ 3 trước khi quá hạn; nếu vẫn vượt, ghi `SourceHealth` của nguồn `inbox` = `degraded` (lý do "đầy").
- **Xóa toàn bộ dữ liệu của tôi**: (1) dừng nguồn; (2) xóa bản ghi `items…` + `wal_checkpoint(TRUNCATE)` + `VACUUM`; (3) đóng DB, xóa `inbox.db`, `-wal`, `-shm`, `*.bak-*`; (4) **xóa `inbox.key` và tạo DEK mới** (crypto-shred: dù còn mảnh byte trong đĩa/sao lưu vẫn không giải mã được). Có thứ tự này vì `VACUUM` không bảo đảm xóa vật lý trên SSD.
- **Xuất dữ liệu**: giải mã và ghi JSON (mặc định bỏ `preview` của mục nhạy cảm; hộp thoại nói rõ file xuất là plaintext). Sao lưu/chuyển máy (Prompt 20.1 #10) **không** gồm hộp thư, chỉ cấu hình/luật/VIP.

---

## 8. Tìm kiếm (Prompt 20.1 #9)

**Quyết định: không FTS5 trên nội dung trong chế độ mặc định.** Lý do: FTS5 lưu token ở dạng bản rõ trong bảng bóng (`*_data`, `*_idx`); đặt chỉ mục lên nội dung đã mã hóa theo cột sẽ làm mất toàn bộ lợi ích mã hóa (mục 9.3). FTS5 **có sẵn** trong binary (đã kiểm) nên đây là lựa chọn chính sách, không phải giới hạn kỹ thuật.

Thay thế:
- Bộ lọc theo cột bản rõ chạy trong SQL: nguồn, tài khoản, khoảng thời gian, `state`, `priority`, `kind`, người gửi (so `sender_key` với HMAC của chuỗi nhập), cuộc trò chuyện.
- Tìm chữ: dựng **chỉ mục trong RAM lười** khi người dùng mở ô tìm: giải mã `payload_enc` của các item còn hạn (tối đa `maxItems`), lưu `Map<id, fold(title+" "+preview+" "+senderName)>`; tìm bằng token-prefix / chứa chuỗi trên chữ đã `fold` (không dấu, đ→d: khớp tiếng Việt). Hủy chỉ mục sau 60 s không dùng hoặc khi khóa máy/chia sẻ màn hình. Ước lượng bộ nhớ: 20 000 item × ≲ 300 ký tự ≈ ≲ 12 MB (JS dùng 1–2 byte/ký tự; **chưa đo**); chi phí dựng ≈ giải mã 20 000 blob nhỏ (**chưa đo**, kỳ vọng vài trăm ms → làm theo lô nhỏ để không chặn UI).
- Tùy chọn sau (tắt mặc định, ghi vào "Câu hỏi mở"): "Tìm kiếm nhanh (chỉ mục không mã hóa)": bảng `items_fts` FTS5 `tokenize='unicode61 remove_diacritics 2'`, nạp chữ đã `fold` trước (vì `đ` không phải dấu phụ rời), có cảnh báo rõ ràng.

---

## 9. Mã hóa lưu trữ

### 9.1 Quyết định

**Mã hóa theo cột bằng AES-256-GCM với DEK ngẫu nhiên, DEK được bọc bằng `safeStorage` (DPAPI).** Không mã hóa cả file.

Phương án đã cân:

| Phương án | Đánh giá |
| --- | --- |
| A. Mã hóa cả file DB (SQLCipher/SEE/multiple-ciphers) | Cần build native khác (thêm kích thước, ARM64, ABI) hoặc bản trả phí; `node:sqlite` stock không hỗ trợ. **Loại.** |
| B. Giữ DB trong RAM (`:memory:`), định kỳ xuất bản mã hóa ra đĩa | Mất độ bền giữa hai lần xuất → vi phạm ghi-trước-hiển-thị. Xuất sau mỗi commit là O(kích thước DB). **Loại.** |
| C. DB bản rõ + mã hóa bằng BitLocker/NTFS EFS | Phụ thuộc người dùng bật; EFS không có ở Windows Home; không kiểm soát được. Chỉ nói như lớp bổ sung trong tài liệu người dùng. |
| **D. Mã hóa cột + DEK bọc bằng safeStorage** | Chạy trên `node:sqlite` stock, mọi kiến trúc, 0 phụ thuộc; ghi trước vẫn bền; lộ rõ ranh giới cái gì bản rõ. **Chọn.** |

### 9.2 Cơ chế

- **DEK**: `crypto.randomBytes(32)` lần đầu bật lưu bền. Lưu ở `<DATA_DIR>/inbox/inbox.key` dạng JSON `{ "v":1, "keyId":1, "wrapped":"<base64 safeStorage.encryptString(base64(DEK))>" }`, ghi nguyên tử (ghi `inbox.key.tmp` rồi `renameSync`), cùng kiểu `assistant.ts`. Chỉ giữ DEK trong RAM của tiến trình main; không log.
- **Khóa phụ** bằng `crypto.hkdfSync("sha256", DEK, salt=installId, info, 32)`: `K_enc` ("inbox-enc"), `K_dedupe` ("inbox-dedupe"), `K_sender` ("inbox-sender").
- **Định dạng blob** (`payload_enc`, `label_enc`, `title_enc`): `[0x01 phiên bản][1 byte keyId][12 byte nonce ngẫu nhiên][ciphertext][16 byte tag GCM]`. **AAD** = `"<bảng>.<cột>|<id hàng>|v1"` → không hoán đổi blob giữa hàng/cột được (test P14). Nonce ngẫu nhiên 96 bit an toàn đến ~2³² blob cho mỗi khóa; xa hơn mức dự án (≤ vài chục nghìn item).
- **`KeyWrapper` tiêm vào** (không import `electron` trong lõi):
  ```ts
  export interface KeyWrapper { available(): boolean; wrap(secret: string): string; unwrap(blob: string): string }
  ```
  Bản thật dùng `safeStorage` (như `calendar.ts` đã làm). `safeStorage` chỉ dùng được sau sự kiện `ready` → mở inbox sau `app.whenReady()`. (Tài liệu Electron mới ghi `isEncryptionAvailable`/`encryptString` là **deprecated**, ưu tiên `encryptStringAsync`; chưa kiểm chứng API async có trong 38.8.6. Giữ API đồng bộ nhất quán với `assistant.ts`/`calendar.ts` và gói trong `KeyWrapper` để đổi một chỗ.)
- **Chưa có khóa / không giải mã được** (đổi người dùng Windows, đặt lại mật khẩu kiểu bị mất DPAPI master key, chép DB sang máy khác — **hành vi chính xác khi đặt lại mật khẩu: chưa kiểm chứng**): `unwrap` ném lỗi → đổi tên `inbox.db` thành `inbox.db.orphan-<ngày>` (không xóa), tạo DEK mới + DB mới, hiện một thông báo hệ thống "Hộp thư cũ không đọc được trên tài khoản này". Item không giải mã được từng dòng (hỏng/giả mạo): hiện `title="(không giải mã được)"`, cột bản rõ vẫn dùng bình thường, không crash.
- **Nếu `safeStorage` không khả dụng** (`available()` false): không bật lưu bền; chạy chế độ RAM. Không có đường lui sang plaintext.

### 9.3 Cái gì bản rõ, cái gì mã hóa (nói thẳng với người dùng)

| Mã hóa (AES-GCM) | Bản rõ (cần để truy vấn) |
| --- | --- |
| tên/handle người gửi, tiêu đề, nội dung xem trước, deep link, tên cuộc trò chuyện, nhãn tài khoản | id, nguồn, kênh, loại, mức ưu tiên, trạng thái, mọi mốc thời gian, `sender_key`/`dedupe_key` (HMAC, không đảo ngược), cờ nhạy cảm, bộ đếm |

Hệ quả trung thực: người có file DB nhưng **không** có phiên Windows của bạn biết được "bạn nhận bao nhiêu tin, từ ứng dụng nào, lúc nào", không biết ai gửi/gì. **DPAPI không chống mã độc chạy cùng tài khoản Windows** (tiến trình cùng người dùng gọi được `CryptUnprotectData`). Mục tiêu bảo vệ: máy bị mất/ổ đĩa bị tháo, người dùng Windows khác, sao lưu/đồng bộ đám mây thư mục dữ liệu, pháp y sau khi xóa.
Đánh đổi với tìm kiếm: nêu ở mục 8 (chỉ mục RAM thay FTS5). Đánh đổi với hiệu năng: giải mã mỗi item khi hiển thị (AES-GCM trên blob < 1 KiB: nhỏ; **chưa đo**) → danh sách ảo hóa chỉ giải mã trang đang hiện (+ đệm), có LRU 500 mục.

---

## 10. Đặt dữ liệu, migration, portable

### 10.1 Vị trí

- Tương lai `paths.ts`: `DATA_DIR = process.env.AGENT_ISLAND_HOME?.trim() || join(homedir(), ".agent-island")`. **`hook/hook.js` cũng tự tính `~/.agent-island`** và `src/cli/*` import `DATA_DIR` → phải đồng bộ cả ba nơi, nếu không hook gửi sự kiện/spool sai thư mục. (File chung: ghi vào "YÊU CẦU CHO NGƯỜI TÍCH HỢP".)
- Inbox dùng thư mục con riêng: `<DATA_DIR>/inbox/inbox.db` (+ `-wal`, `-shm`), `inbox.key`, `backups/inbox.db.bak-v<N>`. Lý do: dọn/xuất/xóa trọn thư mục bằng một thao tác và không lẫn với JSON hiện có.
- Chưa có dữ liệu inbox cũ ⇒ không có migration dữ liệu; **không đụng** `sessions.json`, `conversations.json` (chat trợ lý — tên trùng chữ "conversations" nhưng khác nghĩa), `schedules.json`.

### 10.2 Migration có phiên bản

```ts
interface Migration { version: number; name: string; sql?: string; up?(db: SqliteDb): void }   // chỉ tiến
export const MIGRATIONS: Migration[] = [ { version: 1, name: "init", sql: INIT_SQL }, … ];
```
- Mở DB: đọc `schema_migrations` (hoặc `PRAGMA user_version` khi bảng chưa tồn tại). Nếu có migration chờ và DB không rỗng: **sao lưu trước** bằng `backup()` (API đã kiểm có từ Node 22.16) vào `backups/`, giữ 2 bản gần nhất.
- Mỗi migration chạy trong `BEGIN IMMEDIATE … COMMIT` cùng việc ghi `schema_migrations` và `PRAGMA user_version = N`; lỗi ⇒ rollback + chuyển chế độ RAM + `SourceHealth(inbox)=failing` (**không** xóa DB).
- Chặn hạ cấp: `user_version > MAX` ⇒ không mở (bản cũ không hiểu bản mới); chạy chế độ RAM và báo "dữ liệu từ bản mới hơn".
- Checksum SQL của migration đã áp lệch với mã: ở bản phát hành chỉ ghi cảnh báo log; ở test thì thất bại (chống sửa migration cũ).
- Thay đổi cột: ưu tiên thêm cột có `DEFAULT`; đổi kiểu = tạo bảng mới + chép + đổi tên (trong TXN). Luôn có test migration từ **mọi** phiên bản cũ (mục 12, P17).
- Quy tắc nội dung: seed luật `builtin` (danh sách AUMID nhiễu mặc định) bằng bước **đồng bộ** theo `meta.builtin_rules_version` mỗi lần mở (không bằng migration) để cập nhật danh sách mà không ép migration; luật `user` không bị chạm.

### 10.3 Tương thích ngược

- Đường công khai cho renderer (`IslandNotification`, `notifList`, `pushNotification`, `notifDismiss`, `notifSnooze`, `notifCode`, `notifOpen`) giữ nguyên chữ ký; bên dưới chuyển dần sang Inbox. `NotificationCenter` (RAM, 50 mục) trở thành **lát cắt hiển thị** của Inbox, không phải kho.
- `MissedTracker` giữ như hiện nay giai đoạn đầu; về sau tóm tắt "Bạn đã bỏ lỡ" lấy từ `verdict='hold'`. Hai nguồn đếm không được cùng hiển thị (tránh số lệch) → chuyển một lần, có test.
- `settings.features.notifications` giữ nguyên (VIP, mutedApps, mirrorWindows…). Cài đặt mới ở `features.inbox` có mặc định an toàn: `persist=false`.
- Nâng cấp từ bản đang chạy (không có inbox): lần đầu bật lưu bền ⇒ tạo thư mục + DEK + DB; tắt ⇒ giữ DB (người dùng chọn "Xóa" riêng).

### 10.4 Bản cài vs bản portable vs hai tiến trình

- Mỗi dạng một `DATA_DIR`: bản cài dùng `~/.agent-island`; bản portable (chưa có trong `electron-builder.yml`) đặt `AGENT_ISLAND_HOME=<thư mục của exe>\data` khi khởi động (electron-builder portable có đặt biến môi trường `PORTABLE_EXECUTABLE_DIR` — **chưa kiểm chứng**). Khi cả hai cùng dùng một thư mục (người dùng tự trỏ), khóa bảo vệ.
- **Khóa**: `app.requestSingleInstanceLock()` (đã có ở `index.ts`) khóa theo `userData`, không theo `DATA_DIR`, nên **không đủ**. Khóa mức DB: `PRAGMA locking_mode=EXCLUSIVE` + ghi giao dịch rỗng ngay sau khi mở ⇒ tiến trình thứ hai nhận `SQLITE_BUSY` sau `timeout` 2 s ⇒ báo "Hộp thư đang được bản Agent Island khác dùng" và chạy RAM, không ghi gì. Hệ quả: tiến trình ngoài (CLI) không đọc trực tiếp được DB; chúng đi qua `server.ts`/IPC của main. Sao lưu bằng `backup()` (không chép file). **Cần test hai tiến trình thật** (P18); nếu `EXCLUSIVE`+WAL không cho hành vi mong muốn trên Windows thì phương án dự phòng là file khóa `inbox.lock` (`open(..., "wx")` ghi pid + thời điểm, kiểm pid còn sống như `pidAlive` ở `store.ts`).
- DEK gắn với tài khoản Windows + máy (DPAPI). Chép thư mục portable sang máy khác ⇒ `unwrap` thất bại ⇒ luồng "hộp thư cũ không đọc được" (9.2). Nói rõ trong tài liệu người dùng: **hộp thư không di chuyển theo ổ USB**; chỉ cấu hình/luật/VIP di chuyển được (Prompt 20.1 #10).
- Khi thư mục dữ liệu nằm trên ổ mạng/đồng bộ (OneDrive/Dropbox): WAL không an toàn trên hệ thống tệp mạng; phát hiện `DATA_DIR` thuộc đường dẫn mạng (`\\…`) hoặc OneDrive ⇒ cảnh báo, mặc định RAM. (Danh sách phát hiện OneDrive **chưa kiểm chứng**.)

---

## 11. Giao diện `Source` (chỉ giao diện)

`src/main/inbox/source.ts`. Mọi nguồn tương lai (toast, Gmail, Graph, lịch, Telegram, hook agent…) cài giao diện này. Prompt 5.5 yêu cầu định nghĩa `Source` dùng chung; mục này là bản cụ thể cho inbox.

```ts
export type StopReason = "app-quit" | "disabled" | "restart" | "suspend" | "lock";
export type WakeReason = "startup" | "resume" | "unlock" | "network-back" | "manual" | "timer";

export interface EmitAck {
  /** Đã COMMIT xuống DB (hoặc RAM nếu chế độ RAM) — an toàn để xóa toast/tiến con trỏ. */
  durable: boolean;
  outcome: "stored" | "merged" | "replayed" | "rejected";
  itemId?: string;
}

export interface SourceContext {
  readonly sourceId: string;
  readonly now: () => number;                                  // tiêm được để test dừng/đẩy đồng hồ
  /** Ghi một tin. Resolve SAU commit. Không ném: lỗi dữ liệu → outcome "rejected" (đã đếm). */
  emit(raw: RawInboxItem): Promise<EmitAck>;
  /** Ghi một lô và (tùy chọn) con trỏ đồng bộ trong CÙNG giao dịch. */
  emitBatch(raws: RawInboxItem[], opts?: { cursor?: string }): Promise<EmitAck[]>;
  /** Tin đã bị xóa/đã đọc phía nguồn (toast biến khỏi Action Center, Gmail đánh dấu đã đọc). */
  markReadAtSource(externalIds: string[]): Promise<void>;
  readonly cursor: string | undefined;                         // con trỏ đã lưu (rỗng = chưa từng đồng bộ)
  reportHealth(h: Partial<Pick<SourceHealth, "status" | "reason" | "detail" | "connectionMode" | "estLatencyMs" | "nextRetryAt">>): void;
  /** Gọi sau mỗi lần kết nối/đồng bộ thành công dù không có tin mới (cập nhật lastSuccessAt). */
  touchSuccess(): void;
  log(msg: string): void;                                      // phải là siêu dữ liệu, KHÔNG chứa nội dung tin
  readonly signal: AbortSignal;                                // hủy khi stop()
}

export interface CatchUpRequest {
  reason: WakeReason;
  /** Gợi ý: lần cuối nguồn chắc chắn đã đủ dữ liệu. Nguồn nên lùi thêm ≥ 5 phút làm lề; trùng không sao vì nhập idempotent. */
  since?: number;
  /** Máy đã ngủ/khóa bao lâu (ms), nếu biết. */
  idleMs?: number;
}
export interface CatchUpResult { fetched: number; complete: boolean; error?: HealthReason }

export interface SelfTestResult { ok: boolean; latencyMs?: number; reason?: HealthReason; detail?: string }

export interface BackoffPolicy {
  baseMs: number;              // vd 2_000
  capMs: number;               // vd 300_000 (nền) / 60_000 (đang dùng)
  jitter: "full";              // delay = random(0, min(cap, base * 2^attempt))
  resetAfterSuccess: true;
  /** Tôn trọng Retry-After/rate-limit từ nguồn (nếu lớn hơn). */
  honorRetryAfter: boolean;
}

export interface Source {
  readonly id: string;                       // "windows-toast", "gmail:acc_k3x9"
  readonly type: string;
  readonly accountId?: string;
  readonly channel: CaptureChannel;
  readonly reliability: Reliability;
  readonly backoff: BackoffPolicy;
  /** Cần quyền/đồng ý (hiện ở "Dữ liệu của bạn"), giống MainModule.requiredPermissions. */
  readonly requiredPermissions: string[];

  /** Idempotent: gọi hai lần = một lần. Không ném nếu thiếu quyền → reportHealth("needs-auth"/"failing"). */
  start(ctx: SourceContext): Promise<void>;
  /** Idempotent. Hủy timer/backoff/tiến trình con; không emit sau khi resolve. */
  stop(reason: StopReason): Promise<void>;
  /** Đồng bộ, rẻ, không I/O: ảnh chụp trạng thái nội bộ. Host hợp nhất với bộ đếm trong DB. */
  health(): Omit<SourceHealth, "counters" | "sourceId">;
  /** Bù tin đã lỡ. Phải idempotent và tự tiến con trỏ qua emitBatch. Host gọi sau startup/resume/unlock/network-back. */
  catchUp(req: CatchUpRequest): Promise<CatchUpResult>;
  /** Tự kiểm đầu cuối ("Gửi thông báo thử", Prompt 6.3 #2). Tùy chọn. */
  selfTest?(): Promise<SelfTestResult>;
  /** Host báo trạng thái nguồn điện/mạng để nguồn đổi chu kỳ hỏi (không bắt buộc). */
  onEnvironment?(e: { onBattery: boolean; online: boolean; screenOn: boolean; expanded: boolean }): void;
}
```
`SourceHost` (không viết ở lượt này, chỉ mô tả hợp đồng): đăng ký nguồn; gọi `start` song song nhưng lỗi một nguồn không kéo nguồn khác (như `ModuleHost.guard`); nối `powerMonitor` (`resume`, `unlock-screen`, `suspend`, `lock-screen`) → `catchUp({reason})`; nối mạng trở lại; nếu `health().status` ở `failing/degraded` thì dùng `backoff` để gọi lại `start`/`catchUp`; cập nhật `source_health`; phát hiện "không có dữ liệu 24 h" (`no-data-24h`, Prompt 20.1 #13) từ `lastEventAt`.
Ràng buộc: nguồn **không** truy cập DB trực tiếp, không import `electron` ngoài phần dành riêng (để test hợp đồng chạy trong Node thuần).

---

## 12. Test cần có (lượt sau)

Chạy dưới vitest (Node thuần). Bộ sinh dữ liệu ngẫu nhiên: PRNG có hạt giống (`mulberry32`), in hạt giống khi thất bại; **không** thêm thư viện `fast-check` (ít phụ thuộc hơn; nếu muốn thu gọn phản ví dụ thì thêm làm devDependency, quyết sau). `KeyWrapper` giả (XOR/AES với khóa cố định) và đồng hồ giả.
Mọi test property gọi `verifyInvariants(db)` ở cuối: I1–I3 (mục 3) + `PRAGMA integrity_check` = `ok` + `PRAGMA foreign_key_check` rỗng.

**Mất tin = 0**
- P1 *Bảo toàn*: sinh N (1 000 → 10 000) sự kiện từ nhiều nguồn, trộn thứ tự, nhân đôi ngẫu nhiên cùng-id, thêm cặp khác-đường trong ±90 s, trễ ngẫu nhiên. Kết quả: mỗi sự kiện logic có mặt **đúng một lần** trong `items` hoặc `item_aliases`; `received = storedNew + merged + replayed + rejected`.
- P2 *Sập giữa chừng*: chạy `InboxStore` trong tiến trình con, `SIGKILL` tại điểm ngẫu nhiên (trước/sau TXN A, giữa A và B); mở lại: mọi sự kiện đã `await emit()` đều có mặt; sự kiện chưa ack được phát lại bởi nguồn (mô phỏng catch-up) và kết quả cuối giống P1; không item `pending` tồn tại sau `reconcile()`.
- P3 *Lũy đẳng*: nhập luồng S hai lần ⇒ trạng thái `items/aliases/conversations` giống hệt một lần (chỉ `replayed` tăng).
- P4 *Giao hoán*: mọi hoán vị của cùng tập sự kiện cho cùng tập item và cùng nội dung hợp nhất (bản kênh giàu hơn thắng, hòa hạng xử lý xác định).
- P5 *Con trỏ cùng giao dịch*: giả lỗi ngay trước COMMIT của `emitBatch(items,{cursor})` ⇒ con trỏ **không** tiến, item **không** có; sau lỗi, cả hai cùng có hoặc cùng không.
- P6 *Ngủ 8 giờ*: đồng hồ giả nhảy 8 h, `catchUp` trả cùng tập tin hai lần ⇒ một lần ghi; "Bạn đã bỏ lỡ" đếm đúng.

**Khử trùng**
- P7 Cặp khác-đường cách ≤ 90 s ⇒ gộp, 91 s ⇒ không; cùng đường cùng chữ không `externalId` ⇒ **không** gộp (hai tin "ok"); khác người gửi ⇒ không; tin nhạy cảm không bao giờ gộp với nhau; toast bị cắt "…" gộp được với bản API đủ chữ; hành vi bắc cầu A–B–C như mục 6.3.
- P8 Bản gộp đến sau không hồi sinh item đã `handled/dismissed`; `channels` hợp nhất; không nhắc hai lần (`remind_count` không nhân đôi).

**Giải thích quyết định**
- P9 Với mọi item sinh ngẫu nhiên: chuỗi `decisions` không rỗng, `seq` liên tục; `verdict ≠ show` ⇒ có ≥ 1 `reason`; mọi `reason.code ∈ ReasonCode`; tái chạy `decide(item, decision.ctx)` thuần cho **cùng** verdict + reasons (tính xác định); `explain(id)` trả đủ chuỗi và không chứa nội dung tin.
- P10 *Ẩn nhưng không mất*: với bất kỳ tổ hợp DND/họp/phim/khóa/chia sẻ màn hình/mute/luật, item luôn có trong `items`; `hold` → hết ngữ cảnh → đúng một lần trong tóm tắt, `released` khớp; luật `user` thắng `builtin`, `builtin` thắng `learned`.
- P11 *Bão*: 500 tin/phút một cuộc trò chuyện ⇒ số lần `show` ≤ trần cấu hình, 500 item đều có trong DB, được gom ("grouped"/"storm-throttle" trong reasons).

**Riêng tư / mã hóa**
- P12 *Nhạy cảm*: sinh tin OTP/ngân hàng (vi + en, thư viện mẫu của `detectOtp` + mẫu mới) ⇒ `sensitivity≠none`, `ai_eligible=0` (ràng buộc `CHECK` chặn cả khi lỗi mã), `title/preview` rỗng, không có chuỗi nội dung hay mã trong bất kỳ byte nào của `inbox.db`/`-wal`; `aiView()` (bộ lọc tại biên AI) trả 0 item nhạy cảm; hết `sensitive_until` ⇒ `payload_enc NULL`.
- P13 *Không bản rõ*: gieo các chuỗi dấu (`sk-…`, JWT, tên người gửi, chữ "SECRET-MARKER-…") rồi quét toàn bộ byte `inbox.db`, `-wal`, `-shm`, `.bak`, `inbox.key` ⇒ 0 lần xuất hiện; payload giải mã không còn khớp mẫu của `redact`.
- P14 *Mã hóa*: sửa 1 byte blob ⇒ giải mã lỗi có kiểm soát (item "không giải mã được", không crash, cột bản rõ vẫn dùng được); tráo blob giữa hai hàng ⇒ lỗi (AAD); mất `inbox.key`/`unwrap` lỗi ⇒ DB cũ đổi tên `.orphan-*`, DB mới tạo, không rơi về plaintext; `available()=false` ⇒ chế độ RAM.

**Hạn lưu / lưu bền / di chuyển**
- P15 *Hạn lưu*: purge chỉ xóa `expires_at ≤ now`; không xóa item `pending`; `expired`/`expired_unseen` khớp số xóa; sau purge quét byte không còn mảnh nội dung (đã mã hóa nên chủ yếu kiểm `secure_delete`+`incremental_vacuum` không làm hỏng DB).
- P16 *Hoãn/im lặng bền*: tắt/mở app giữa lúc hoãn ⇒ item xuất hiện lại đúng **một** lần ở ≥ `snoozed_until`; mute theo cuộc trò chuyện/nguồn còn hiệu lực sau khởi động; đồng hồ giả nhảy lùi/tiến (`WM_TIMECHANGE`) ⇒ tính theo UTC, không nhắc sớm hai lần.
- P17 *Migration*: với mỗi phiên bản cũ `v` (fixture sinh từ migration 1..v + dữ liệu ngẫu nhiên): nâng lên mới nhất, dữ liệu giữ nguyên, `integrity_check`/`foreign_key_check` sạch; giả lỗi giữa migration ⇒ rollback, DB còn nguyên; `user_version` > mã ⇒ không mở; checksum lệch ⇒ test thất bại.
- P18 *Hai tiến trình*: tiến trình thứ hai mở cùng DB ⇒ `SQLITE_BUSY` rõ ràng sau `timeout`, chuyển RAM, không hỏng dữ liệu của tiến trình thứ nhất. (Kiểm `EXCLUSIVE`+WAL trên Windows thật; chạy trên runner `windows-latest`.)

**Sức khỏe nguồn**
- P19 Giả 5 kiểu hỏng (quyền bị thu hồi, app tắt thông báo, token hết hạn, mất mạng, helper chết) ⇒ `status`/`reason` đúng, `consecutiveFailures`, `nextRetryAt` theo backoff; `no-data-24h` sau 24 h giả; "X vào = X ra" đúng theo ngày/nguồn.
- P20 *Hợp đồng nguồn* `runSourceContract(factory)` chạy cho **mọi** nguồn sau này: `start/stop` lũy đẳng; không `emit` sau `stop`; `catchUp` hai lần liên tiếp cùng kết quả; `delay ∈ [0, min(cap, base·2^n)]`, đặt lại sau thành công; `stop` trong lúc đang backoff hủy timer (không rò handle); `health()` không I/O.

**Hiệu năng (bench, không phải property)**: 10 000 item truy vấn hộp thư mở < 50 ms (Prompt 6.9); độ trễ `emit→commit` p95 và p99 theo loại ổ; dựng chỉ mục tìm kiếm 20 000 item; bộ nhớ chỉ mục. Ghi số đo vào `NOTES/inbox-bench.md` (đừng ước lượng).

---

## 13. Bố cục file đề xuất (tất cả là file MỚI)

```
src/core/inbox-types.ts        kiểu ở mục 3 (thuần)
src/core/inbox-normalize.ts    fold/sender/convKey/text_norm/classify sensitivity (thuần)
src/core/inbox-decide.ts       decide(item, ctx) + explain (thuần; tái dùng vipMatch)
src/core/inbox-invariants.ts   verifyCounters (thuần, nhận số liệu)
src/main/inbox/sqlite.ts       SqliteDb (node:sqlite)
src/main/inbox/migrations.ts   MIGRATIONS (SQL nhúng)
src/main/inbox/crypto.ts       KeyWrapper, DEK, seal/open, hmac
src/main/inbox/store.ts        InboxStore (ingest, query, state, purge, wipe, export)
src/main/inbox/search.ts       chỉ mục RAM
src/main/inbox/source.ts       giao diện Source (mục 11)
src/main/inbox/source-host.ts  (lượt sau) giám sát nguồn, backoff, power
tests/inbox/*.test.ts
```
Sửa file chung cần qua người tích hợp: `paths.ts` (+`hook/hook.js`, CLI) cho `AGENT_ISLAND_HOME`, `ci.yml` (Node 22/24), `index.ts` (khởi tạo sau `ready`), `settings-fragments/index.ts` (`features.inbox`), `package.json` (không cần thêm phụ thuộc runtime).

---

## 14. Rủi ro và câu hỏi còn mở

Rủi ro:
1. **`node:sqlite` chưa chạy thử trong Electron 38.8.6** (chỉ đọc binary). ARM64 chưa kiểm. → Bước 0 ở lượt code; nếu hỏng, lùi `better-sqlite3` (đổi `sqlite.ts`), chấp nhận +X MB (chưa đo) và gánh ARM64/ABI.
2. API "Active development" có thể đổi khi nâng Electron major (Node đổi). → adapter + test chạy lại mỗi lần nâng; ghim Electron theo major.
3. `locking_mode=EXCLUSIVE` + WAL trên Windows chưa kiểm; ảnh hưởng đọc từ tiến trình khác (CLI, công cụ chẩn đoán).
4. `synchronous=FULL` có thể chậm trên HDD/laptop cũ (chưa đo). Có lô hóa; không hạ mức bền.
5. **Metadata bản rõ** (nguồn/thời gian/mức ưu tiên/số lượng) lộ nếu lấy được file; DPAPI không chống mã độc cùng tài khoản. Phải nói thẳng trong trang "Riêng tư và dữ liệu".
6. Tìm kiếm bằng chỉ mục RAM tốn bộ nhớ và CPU lúc dựng (chưa đo); ngân sách RAM idle 150 MB đang áp dụng.
7. Cuộc trò chuyện từ toast chỉ có `keyQuality="derived"` (AUMID + tiêu đề): có thể tách/gộp nhầm; tính năng "im cuộc này" kém chính xác với nguồn toast. Phải hiển thị rõ.
8. Gộp trùng theo tiền tố 48 ký tự có thể gộp nhầm hai tin khác nhau chỉ khác phần sau (hiếm; chỉ khi khác đường, cùng người, trong 90 s). Chấp nhận, ghi test, đo trên dữ liệu thật.
9. Helper đọc toast hiện tại phải đổi hành vi (phát lại toàn bộ Action Center khi resume, chờ ack mới `remove`). Chưa thử nghiệm trên Windows 10 1809.
10. `redact.ts` chưa che OTP/thẻ/số tài khoản (Prompt 14.4); inbox phụ thuộc phần mở rộng này để P12–P13 có nghĩa đầy đủ.
11. Test CI trên Node 22/24 không phải Node 22.22.0 của Electron → khác biệt nhỏ về SQLite có thể lọt; cần một test smoke chạy trong Electron thật (thủ công hoặc `electron . --smoke` do người tích hợp).
12. Hai nguồn đếm "tin lỡ" (`MissedTracker` và `verdict='hold'`) tồn tại song song trong giai đoạn chuyển.

Câu hỏi còn mở (cần người dùng):
- Q1. Chấp nhận bỏ Node 20 khỏi ma trận CI (đổi thành 22 + 24)?
- Q2. Mặc định lưu bền: giữ "tắt đến khi onboarding bật" (đúng Prompt 6.1) hay bật sẵn cho người dùng đã cho phép đọc thông báo Windows?
- Q3. Có cho tùy chọn "tìm kiếm nhanh, chỉ mục không mã hóa" (FTS5) không, hay chỉ chỉ mục RAM?
- Q4. Hạn lưu mặc định: tin 7 ngày, lịch 30 ngày, nhạy cảm 10 phút nội dung / 24 giờ siêu dữ liệu — có đồng ý? Trần mặc định 20 000 item?
- Q5. Bản portable có thật sự sẽ phát hành? Nếu có, thống nhất "hộp thư không di chuyển theo USB".
- Q6. Khi DEK không giải mã được (đổi máy/mật khẩu) chấp nhận mất hộp thư cũ (đổi tên `.orphan`, bắt đầu mới)?
- Q7. Giữ mã OTP trong RAM bao lâu (hiện 10 phút) và có bao giờ cho ghi mã ra đĩa không (mặc định: không).
- Q8. Có chấp nhận `locking_mode=EXCLUSIVE` (CLI không đọc trực tiếp DB) hay muốn file khóa riêng?

---

## 15. Quyết định tôi (agent) tự chốt, kèm lý do

| # | Quyết định | Lý do |
| --- | --- | --- |
| D1 | `node:sqlite` thay `better-sqlite3`/`sql.js` | +0 MB bộ cài; không native/ABI/ARM64 riêng; FTS5 sẵn (đọc binary); sql.js không bền. Phương án lùi sẵn nhờ adapter |
| D2 | Mã hóa theo cột + DEK bọc safeStorage, không mã hóa cả file | Chỉ cách khả thi trên SQLite stock không thêm native; giữ ghi-trước bền; chấp nhận metadata bản rõ |
| D3 | Không FTS5 trên nội dung mặc định; tìm bằng chỉ mục RAM lười | FTS5 lưu token bản rõ, phá mã hóa; quy mô ≲ 20 000 item đủ nhỏ để quét RAM |
| D4 | `synchronous=FULL` | Tin là dữ liệu không tái tạo được; khối lượng ghi nhỏ; NORMAL có thể mất giao dịch đã commit khi mất điện |
| D5 | Con trỏ đồng bộ + item cùng giao dịch; ack sau commit | Chặn cửa sổ mất tin giữa "đã nhận" và "đã lưu" |
| D6 | Id ổn định + `item_aliases` | Catch-up/phát lại phải lũy đẳng; gộp khác-đường vẫn nhận ra bản phát lại |
| D7 | Chỉ gộp trùng giữa hai **đường** khác nhau | Gộp cùng-đường sẽ nuốt hai tin giống hệt thật (vi phạm mất tin = 0) |
| D8 | "Hoãn" và "im lặng" là thuộc tính riêng, không phải giá trị `state` | Khôi phục được trạng thái trước; mỗi mức một nguồn sự thật |
| D9 | Verdict gồm `show/hold/inbox-only/silent`; không có verdict "xóa" | Bảo đảm "ẩn mà không mất"; mọi thứ giải thích được qua `decisions` |
| D10 | Bộ đếm EAV theo (nguồn, ngày, số đo) tăng trong cùng giao dịch | Thêm số đo không cần migration; chứng minh "X vào = X ra" không lệch khi crash |
| D11 | Migration nhúng trong TS, chỉ tiến, sao lưu trước, chặn hạ cấp | `tsc` không chép `.sql`; an toàn dữ liệu |
| D12 | DB trong `<DATA_DIR>/inbox/`, tôn trọng `AGENT_ISLAND_HOME` (sẽ thêm) | Dọn/xóa/xuất nguyên thư mục; hook/CLI phải cùng thư mục |
| D13 | Khóa hai tiến trình bằng `locking_mode=EXCLUSIVE` (kèm test, dự phòng file khóa) | Không thêm file/pid-reuse; nhưng chưa kiểm trên Windows nên có đường lùi |
| D14 | `safeStorage` bọc sau `KeyWrapper` tiêm vào | Test không cần binary Electron; đổi sang API async chỉ sửa một chỗ |
| D15 | Không thêm phụ thuộc runtime mới; test dùng PRNG tự viết | Giữ bộ cài nhỏ; `fast-check` là tùy chọn devDependency sau |
| D16 | Đề xuất đổi CI Node 20 → 22 | `node:sqlite` chỉ có từ 22.5; Node 22 cùng dòng với Electron 38 |
| D17 | Item nhạy cảm: không lưu chữ, mã OTP chỉ RAM, `CHECK (sensitivity='none' OR ai_eligible=0)` | Prompt 3.1(3), 6.8, 14.4; ràng buộc ở mức DB để lỗi mã không làm rò vào AI |
| D18 | Chế độ RAM dùng cùng mã (`:memory:`) khi tắt lưu bền hoặc lỗi DB/khóa | Một đường mã, không có nhánh plaintext; khớp Prompt 6.1 "tắt thì chỉ RAM + cảnh báo" |
