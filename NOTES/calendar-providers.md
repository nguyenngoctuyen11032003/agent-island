# M3-providers: nhà cung cấp lịch và việc có tài khoản (Google, Microsoft Graph, CalDAV)

Vùng: `src/main/calendar/**`, `tests/calendar-providers/**`, file này. Không sửa file chung. Mọi thứ ELECTRON-FREE: HTTP, kho khóa, mở trình duyệt, đồng hồ, ngẫu nhiên, log đều được tiêm.

## Đã làm

| File | Nội dung |
|---|---|
| `types.ts` | `SecretBox`, `HttpClient`, `ProviderError` (mã `ProviderErrorCode` của hợp đồng + `detail` ngắn, không bao giờ chứa nội dung phản hồi), `DeltaResult`, hằng số cửa sổ đồng bộ (7 ngày qua, 14 ngày tới). |
| `http.ts` | `HostPolicy` (chỉ https tới host đã biết; loopback http chỉ khi cờ test), `withPolicy`, `createNodeHttp` (timeout, giới hạn kích thước, tối đa 3 chuyển hướng, chuyển hướng sang host ngoài chính sách bị từ chối, bỏ `Authorization` khi đổi origin), `parseRetryAfter`. |
| `oauth.ts` | PKCE S256, loopback `127.0.0.1:<cổng ngẫu nhiên>/callback` (kiểm `state` hằng thời gian, kiểm `Host`, chỉ GET `/callback`, đúng một lần, trang tĩnh có CSP, timeout 3 phút, hủy được), đổi code, làm mới, thu hồi, `createTokenManager` (một request làm mới tại một thời điểm, dùng chung giữa các lời gọi đồng thời). Scope mặc định chỉ đọc; bộ scope ghi riêng. |
| `tokens.ts` | Kho tài khoản mã hóa bằng `SecretBox` trong MỘT tệp JSON, ghi tmp rồi rename (mode 0o600). Phần rõ chỉ có `id` và `provider`; nhãn email, danh sách lịch, token, mật khẩu ứng dụng đều nằm trong khối mã. `available()` false thì `put` ném `TokenStoreError("encryption-unavailable")`, không ghi gì. |
| `authed.ts` | `createAuthedFetch`: gắn `Authorization`, 401 thì làm mới đúng một lần rồi thử lại, 429 (và Google 403 `rateLimitExceeded`) chờ theo `Retry-After` nếu ≤ 30 s (tối đa 2 lần) nếu không ném `rate-limit` kèm `retryAfterMs`, 5xx thì `http`. |
| `google.ts` | `calendarList`, `events.list` tăng dần bằng `syncToken` (`singleEvents=true`, lần đầu `timeMin/timeMax`, phân trang, 410 thì đồng bộ lại toàn bộ), ánh xạ `CalItem`, Google Tasks (danh sách, việc chưa xong, PATCH hoàn thành). |
| `graph.ts` | `me/calendars`, `calendarView/delta` (`Prefer: outlook.timezone="UTC"`, `nextLink`/`deltaLink` chỉ cùng origin, `@removed`/`isCancelled`, 410/`syncStateNotFound` thì đồng bộ lại), ánh xạ `CalItem`, Microsoft To Do. |
| `xml.ts`, `caldav.ts` | Bộ đọc XML tự viết (không DOCTYPE/ENTITY, giới hạn độ sâu và số nút), khám phá principal → calendar-home-set → lịch, `REPORT calendar-query` có `time-range`, `calendar-data` qua `parseIcs` + `expand` + `toItems`. |
| `engine.ts` | `createAccountEngine(deps)`: `connect`, `disconnect`, `syncAccount`, `accounts`, `toggleCalendar`, `completeTask`, `tasks`. Một lần đồng bộ tại một thời điểm mỗi tài khoản, cursor mỗi lịch, backoff mũ có jitter, `needs-auth` không thử lại, cache mã hóa trên đĩa, `offline-cache` khi mất mạng. |

Ánh xạ `CalItem` (cả hai API): `provider`, `alarms` (phút, bỏ trùng, tăng dần), `attendees` (không tính mình), `response`, `tentative`, `busy` (Google `transparency`, Graph `showAs`), `physicalLocation`, `join` qua `findMeetingLink` (Google: `conferenceData.entryPoints` rồi `hangoutLink`, `location`, `description`; Graph: `onlineMeeting.joinUrl`, `onlineMeetingUrl`, `location`, `bodyPreview`). Mô tả sự kiện chỉ dùng để tìm link họp, KHÔNG được lưu.

## Trạng thái

Quy ước: ✅ = đã chạy thật trong test với máy chủ giả `node:http` trên 127.0.0.1 (không mạng thật, không tài khoản thật). ⚠️ = mã đã viết nhưng chưa thử với dịch vụ/tài khoản thật. ❌ = chưa làm.

| Hạng mục | Trạng thái | Ghi chú |
|---|---|---|
| PKCE S256 đúng RFC 7636 (vectơ phụ lục B) | ✅ | |
| Loopback: state sai, thiếu state, timeout, hủy, từ chối, gọi lại lần hai, sai Host/đường dẫn/phương thức, không phản chiếu tham số | ✅ | |
| Đổi code, làm mới (giữ/xoay vòng refresh token), `invalid_grant` → `revoked` | ✅ | |
| Làm mới đồng thời chỉ một request; 401 → làm mới → thử lại | ✅ | |
| Kho token mã hóa, ghi nguyên tử, từ chối khi không có kho khóa | ✅ | Dùng hộp AES-GCM giả. |
| Quét tệp và log không có token/mật khẩu/tiêu đề/nhãn | ✅ | |
| Google: đồng bộ tăng dần, phân trang, 410, cancelled, ánh xạ, Tasks | ✅ | Máy chủ giả mô phỏng theo tài liệu API. |
| Graph: delta, `@removed`, 429 `Retry-After`, 410, link lạ origin, ánh xạ, To Do | ✅ | Như trên. |
| CalDAV: khám phá, REPORT, mở rộng sự kiện lặp, 401, XXE bị chặn | ✅ | |
| Engine: nhiều tài khoản/nhà cung cấp, backoff, needs-auth bền qua khởi động lại, offline cache, disconnect | ✅ | |
| Chặn chuyển hướng sang host lạ, giới hạn kích thước, timeout | ✅ | |
| OAuth với Google thật (consent, refresh, revoke) | ⚠️ | Chưa thử với tài khoản thật. |
| OAuth với Microsoft thật | ⚠️ | Chưa thử với tài khoản thật. Xem rủi ro `127.0.0.1` ở dưới. |
| `events.list`/`calendarView/delta` với dữ liệu thật (sự kiện lặp, ngoại lệ, phòng họp, lịch chia sẻ) | ⚠️ | Chưa thử với tài khoản thật. |
| iCloud, Nextcloud, Fastmail thật | ⚠️ | Chưa thử với tài khoản thật; đường dẫn khám phá có thể khác nhau từng máy chủ. |
| `safeStorage` thật của Electron làm `SecretBox` | ⚠️ | Người tích hợp nối. |
| Mở trình duyệt thật bằng `shell.openExternal` | ⚠️ | Người tích hợp nối. |
| Cập nhật tức thời trong 60 giây (mục 7.7) | ❌ | Engine không có bộ hẹn giờ; người tích hợp gọi `syncAccount` định kỳ. Chưa có push notification/webhook. |
| Trả lời lời mời (chấp nhận/từ chối) | ❌ | Mới có bộ scope ghi và đánh dấu xong việc; chưa có hàm PATCH attendee. |
| Thu hồi token Microsoft | ❌ | Microsoft Identity Platform v2 không có endpoint thu hồi cho client công khai; `disconnect` chỉ xóa cục bộ. Người dùng thu hồi ở trang tài khoản Microsoft. |
| CalDAV tăng dần (`ctag`/`sync-collection`) | ❌ | Luôn lấy lại cả cửa sổ. |
| Việc đã hoàn thành gần đây | ❌ | Chỉ lấy việc chưa xong (cả Google và To Do). |
| Proxy hệ thống Windows | ⚠️ | `createNodeHttp` không đọc proxy hệ thống. Nếu cần, tiêm `http` dựa trên `net.fetch` của Electron (xem yêu cầu cho người tích hợp). |

## Số đo

- `tests/calendar-providers/`: 8 file, **153 test** (tokens 9, authed 9, graph 16, google 22, http 14, caldav 14, oauth 34, engine 35), chạy ổn định 4 lần liên tiếp, khoảng 2 đến 2,7 giây cả bộ.
- Viết test trước và thấy đỏ (thiếu module) rồi mới viết mã, theo từng lớp: http/oauth/tokens/authed, google/graph, caldav, engine.
- Thử đột biến: bỏ kiểm `state`, cho phép DOCTYPE, bỏ single-flight, cho ghi bản rõ, bỏ chặn needs-auth, log thêm nhãn tài khoản. Mỗi đột biến làm đỏ ít nhất một test.
- `npm run typecheck` sạch. Mã nguồn khoảng 1660 dòng, test khoảng 1610 dòng. Không thêm gói npm.
- Lỗi thật tìm được nhờ test:
  1. `parseRetryAfter("-5")` trả về một mốc năm 0 (do `Date.parse`) thay vì bỏ qua.
  2. Một lịch chung trả 403 làm cả tài khoản bị đẩy vào `needs-auth`. Nay chỉ lịch đó giữ cache; nếu MỌI lịch đều 403 (thiếu scope) thì mới `needs-auth`.

## Quyết định thiết kế cần biết

- **Cache trên đĩa** giữ cả cửa sổ 7 ngày qua đến 14 ngày tới (một ngày trước hiện tại trở đi), không chỉ 7 ngày tới, để delta (Google `syncToken`, Graph `deltaLink`) ghép đúng sau khi khởi động lại. Mã hóa bằng `SecretBox`; chỉ có tiêu đề, giờ, địa điểm, link họp, không có mô tả.
- **`syncAccount` luôn trả bản đã ghép đầy đủ** (`items` là toàn bộ sự kiện của lịch, `full: true`), kể cả khi nhà cung cấp trả delta. Lý do: `ProviderSyncResult` của hợp đồng không có danh sách xóa, nên người tích hợp chỉ có thể thay thế. Danh sách xóa nằm ở `DeltaResult.removed` (nội bộ).
- **Mã định danh**: `accountId` khớp `/^[a-f0-9]{16}$/`; `calId` (cũng là khóa của `ProviderSyncResult` và `toggleCalendar`) có dạng `<accountId>:<12 hex>` (băm id lịch ở nhà cung cấp); `TaskItem.id` là `<listId>/<taskId>`. Không có ký tự `|`.
- **Google `workingLocation`** bị bỏ (không phải cuộc họp). Sự kiện `transparent` vẫn có, `busy: false`.
- **`response`**: lấy từ attendee `self`; không có thì `"none"` (ví dụ sự kiện cá nhân không có người tham dự).
- **Lịch mặc định bật**: Google chỉ bật lịch chính và lịch `selected`; Graph và CalDAV bật hết. Người dùng đổi bằng `toggleCalendar`, giữ qua các lần đồng bộ.
- **Lỗi từng phần**: lỗi Tasks không làm hỏng đồng bộ lịch; lỗi `http`/`invalid-response` của một lịch giữ cache lịch đó và đi tiếp.
- **CalDAV**: máy chủ phải là `https` (loopback chỉ khi cờ test). Host được thêm vào chính sách theo "site" (hai nhãn cuối) để iCloud chuyển `caldav.icloud.com` sang `pNN-caldav.icloud.com` được; xấp xỉ này lỏng với các miền như `co.uk`.
- **Log**: chỉ có mã (`sync google ok`, `error google rate-limit`, ...). Không có id tài khoản, nhãn, tiêu đề, URL hay token.

## Việc cần bạn làm

Không bước nào dưới đây được tự động hóa; mã không chứa client ID hay khóa nào.

### Google (OAuth client loại Desktop)

1. Vào Google Cloud Console, tạo (hoặc chọn) một project.
2. Bật hai API: **Google Calendar API** và **Google Tasks API**.
3. Màn hình đồng ý OAuth: chọn User type **External**, điền tên ứng dụng, email hỗ trợ; thêm scope `.../auth/calendar.readonly` và `.../auth/tasks.readonly` (và `calendar.events`, `tasks` nếu muốn tính năng ghi).
4. Trong lúc ở trạng thái **Testing**: thêm email của bạn vào "Test users". Lưu ý: refresh token của ứng dụng ở trạng thái Testing hết hạn sau 7 ngày, và tối đa 100 người dùng thử. Muốn dùng lâu dài phải xin xác minh ứng dụng (scope lịch là nhạy cảm), hoặc dùng mô hình "người dùng tự mang client ID".
5. Credentials, Create credentials, OAuth client ID, Application type **Desktop app**. Sao chép Client ID và Client secret (với ứng dụng máy tính, secret không thực sự bí mật nhưng endpoint token của Google vẫn đòi).
6. Dán vào Cài đặt Lịch: `googleClientId`, `googleClientSecret`. Google tự cho phép redirect loopback `127.0.0.1` với cổng bất kỳ cho client Desktop.

### Microsoft (app Azure, public client)

1. Vào Azure Portal, Microsoft Entra ID, App registrations, New registration.
2. Supported account types: **Accounts in any organizational directory and personal Microsoft accounts** (endpoint `common`).
3. Redirect URI: nền tảng **Mobile and desktop applications**, giá trị `http://127.0.0.1` (không cổng; Entra bỏ qua cổng với địa chỉ loopback). Rủi ro: tài liệu Microsoft khuyên dùng `http://localhost`, và có phiên bản cổng đăng ký từ chối `127.0.0.1`. Nếu bị từ chối, báo lại để đổi redirect của app sang `localhost` (cần sửa `oauth.ts`, chưa làm vì chưa thử được).
4. Authentication, bật **Allow public client flows** = Yes.
5. API permissions, Microsoft Graph, Delegated: `Calendars.Read`, `Tasks.Read`, `User.Read`, `offline_access` (thêm `Calendars.ReadWrite`, `Tasks.ReadWrite` chỉ khi muốn tính năng ghi).
6. Sao chép **Application (client) ID** vào Cài đặt Lịch: `msClientId`. Không cần client secret.

### Thử với tài khoản thật (mục 7.7)

Sau khi nối: kết nối một tài khoản Google và một tài khoản Microsoft, tạo/sửa/xóa sự kiện, đo thời gian island cập nhật, thử thu hồi quyền từ trang tài khoản (kỳ vọng `needs-auth`), thử tắt mạng (kỳ vọng `offline-cache` và vẫn nhắc), thử một lịch chia sẻ chỉ đọc và một lịch Ngày lễ.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

### Chữ ký

```ts
import { createAccountEngine } from "../calendar/engine";

const engine = createAccountEngine({
  dataDir: DATA_DIR,                                   // tạo calendar-accounts.json và calendar-accounts-cache.json
  box: {                                               // SecretBox
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (s) => safeStorage.encryptString(s).toString("base64"),
    decrypt: (s) => safeStorage.decryptString(Buffer.from(s, "base64")),
  },
  openExternal: (url) => void shell.openExternal(url), // chỉ nhận URL https của Google/Microsoft; nên kiểm https ở đây
  now: Date.now,
  clients: () => ({ googleClientId, googleClientSecret, msClientId }), // từ CalendarM3Settings, đọc MỖI lần gọi
  log: (m) => {/* chỉ mã lỗi, an toàn để ghi */},
  // Tùy chọn: http (xem dưới), sleep, random, authTimeoutMs, requestTimeoutMs, maxResponseBytes, localZone.
  // Chỉ cho test: endpoints, allowLoopbackForTests.
});
```

Các phương thức:

- `connect(provider: "google" | "graph" | "caldav", opts?)` trả `{ ok: true, accountId } | { ok: false, error }`. `error` là `ProviderErrorCode | "not-configured" | "encryption" | "bad-input"`. `opts`: `scopes?: "read" | "write"`, `signal?` (nối vào nút Hủy), `timeoutMs?`, `accountId?` (kết nối lại tài khoản có sẵn: dùng khi `needs-auth` hoặc nâng lên quyền ghi), `caldav?: { server, username, password, label? }`. Có `CALDAV_PRESETS` trong `caldav.ts`. Kết nối lại cùng nhà cung cấp và cùng nhãn dùng lại `accountId`.
- `syncAccount(accountId, { force? })` trả `{ calendars: Record<calId, ProviderSyncResult>, tasks, summary, error? }`. Không ném (trừ id lạ: `ProviderError("auth","unknown-account")`). Khi lỗi, vẫn trả dữ liệu cache kèm `error` và `summary.status` (`error`, `offline-cache`, `needs-auth`).
- `disconnect(accountId)`, `accounts()`, `toggleCalendar(accountId, calId, enabled)`, `completeTask(accountId, taskId)` (cần scope `write` và `tasks`, nếu không trả `false`), `tasks()`.

### Điều người tích hợp phải làm

1. **Lập lịch**: engine không có bộ hẹn giờ. Gọi `syncAccount` cho mỗi tài khoản định kỳ (gợi ý 5 đến 15 phút, ngắn hơn khi tab Lịch/Hôm nay đang mở), khi máy thức dậy, khi mạng trở lại. Backoff tự bảo vệ: gọi sớm hơn hạn chỉ trả cache (dùng `force: true` cho nút "Làm mới" của người dùng). Với `needs-auth`, đừng gọi lại; hiện nút "Đăng nhập lại" gọi `connect(provider, { accountId })`.
2. **Gộp vào `CalendarState.items`**: mỗi `ProviderSyncResult.items` là TOÀN BỘ sự kiện của lịch đó (thay thế, không cộng dồn). `calId` của item = khóa trong `calendars`. Áp `applyPrivacy`, bỏ lịch tắt (engine đã bỏ lịch `enabled: false` khỏi kết quả).
3. **`toItems` của CalDAV**: engine gọi `toItems(occ, calId, color)` rồi chỉ gán `provider: "caldav"` và `physicalLocation`. Khi agent iCal thêm `VALARM`/`ATTENDEE`/`PARTSTAT` vào `Occurrence`, `toItems` (vùng người tích hợp) cần chép sang `alarms`, `attendees`, `response`, `tentative` thì CalDAV mới có các trường này.
4. **IPC `connect`**: `opts` đến từ renderer, phải kiểm kiểu và độ dài (đặc biệt `caldav.server`). Không trả mật khẩu về renderer. Nút "Hủy" phải gọi `AbortController.abort()` (đóng cổng loopback ngay).
5. **`SecretBox` không dùng được** (`safeStorage` không có): `connect` trả `"encryption"` trước khi mở trình duyệt; các tài khoản đã lưu không đọc được nên `accounts()` rỗng cho tới khi dùng được.
6. **Client secret của Google** nằm trong settings thường (hợp đồng ghi "không phải bí mật"); nếu muốn, mã hóa nó bằng cùng `SecretBox` ở lớp settings.
7. **HTTP tiêm vào** (tùy chọn, ví dụ để dùng proxy hệ thống bằng `net.fetch`): engine luôn bọc bằng chính sách host nên URL ban đầu bị kiểm, nhưng chuyển hướng do máy khách đó tự xử lý. Máy khách tiêm phải KHÔNG theo chuyển hướng (trả 3xx nguyên trạng, engine sẽ coi là lỗi `http`) hoặc tự kiểm host đích và bỏ `Authorization` khi đổi origin.
8. **Hợp đồng**: không cần đổi `calendar-types.ts`. Hai điểm tùy ý người tích hợp cân nhắc: (a) thêm `removed` vào `ProviderSyncResult` nếu sau này muốn truyền delta qua IPC; (b) `CalendarAccountSummary` có thể thêm cờ `writable` nếu UI cần biết có hiện nút trả lời lời mời hay không (hiện suy ra từ `scopes.includes("write")`).
9. **Chưa có**: trả lời lời mời (cần thêm hàm PATCH attendee ở `google.ts`/`graph.ts`; scope ghi đã có sẵn), thu hồi Microsoft, CalDAV tăng dần.
