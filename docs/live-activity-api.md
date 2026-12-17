# Live Activity API (v1)

Tài liệu cho **nhà phát triển bên thứ ba**: cách đẩy "activity" (tiến độ build, đếm ngược, trạng thái, danh sách, cảnh báo) lên Agent Island từ script, CLI, công cụ CI hay một ứng dụng của bạn.

> English summary: Agent Island exposes a local-only (127.0.0.1) HTTP + WebSocket API. You POST a small JSON "activity" with a per-plugin Bearer token; the island validates it against a fixed schema and renders it as plain text. The API is data-only: it never executes anything, and it never runs your code. Field names, error codes and routes below are authoritative and covered by contract tests (`tests/la-contract`).

Phiên bản tài liệu này mô tả **API v1** (`LA_API_VERSION = 1`).

---

## 1. Mô hình

```
 script / CLI / CI / plugin của bạn            Agent Island (máy của người dùng)
 ─────────────────────────────────            ───────────────────────────────────
  JSON activity ── 127.0.0.1:47841 ──►  kiểm token + quyền → kiểm schema/giới hạn
                                          → chuẩn hóa (văn bản thuần) → viên thuốc / tab "Live"
  nút người dùng bấm  ◄── WebSocket ──   (chỉ khi có quyền actions.callback)
```

- Bạn chỉ gửi **dữ liệu hiển thị**. Island không chạy lệnh, không đọc tệp, không render HTML.
- Mỗi activity có `id` do bạn chọn (ổn định). **Cùng `id` = cập nhật**, không tạo thêm.
- Mỗi activity **bắt buộc** có `expiresIn` (giây). Hết hạn là tự biến mất; muốn giữ lâu hơn thì gửi lại (heartbeat).
- Cổng **mặc định tắt**. Người dùng bật và cấp token cho từng plugin.
- Mọi activity của Live Activity thuộc cùng một module nên chỉ một activity lên viên thuốc tại một thời điểm (theo ưu tiên); phần còn lại hiện ở chấm số và tab **Live**.

## 2. Bắt đầu nhanh

1. Mở **Cài đặt › Live Activity** và bật **Cổng cục bộ** (cổng mặc định `47841`, đổi được).
2. Trong mục **Plugin**, bấm **Tạo plugin**: đặt tên, chọn quyền (mặc định *không quyền nào*; cần ít nhất `liveActivity.write` để gửi activity), có thể nhập tên miền mạng (chỉ để ghi nhận).
   Hoặc **Nhập manifest**: chọn `manifest.json` của gói plugin, xem trước quyền rồi duyệt.
3. **Token chỉ hiện một lần** ngay sau khi tạo (dạng `ail_` + 43 ký tự). Hãy lưu vào trình quản lý bí mật của bạn. Island chỉ lưu băm SHA-256 và 8 ký tự đầu để nhận diện; mất token thì phải **Xoay token** (token cũ vô hiệu ngay).
4. Đặt token vào biến môi trường (không bao giờ commit vào repo):
   - PowerShell: `$env:ISLAND_TOKEN = "<token>"`
   - bash: `export ISLAND_TOKEN='<token>'`
5. Thử: `curl -s http://127.0.0.1:47841/v1/health`, rồi đẩy activity đầu tiên (mục 7).

> Tên nút có thể khác đôi chút theo bản island. Giao diện Cài đặt do bản phát hành chính nối vào; nếu mục chưa có trong bản bạn đang dùng, xem `NOTES/la-docs.md` (phần tình trạng).

## 3. Xác thực

- HTTP: header `Authorization: Bearer <token>` trên mọi request (trừ ghi chú về `health` ở mục 7).
- WebSocket: cùng header ở bước bắt tay, **hoặc** thông điệp đầu tiên `{"type":"auth","token":"<token>"}`.
- **Không** nhận token trong URL/query (tránh lọt vào log trình duyệt, proxy, lịch sử shell).
- Token sai/thiếu → `401 unauthorized`. Token đã bị thu hồi → `401 revoked`. Thân và thông điệp lỗi **không bao giờ** chứa token hay nội dung activity của bạn.
- Webhook của tích hợp CI (`POST /v1/webhook/:provider`) **không** dùng token plugin; nó xác thực bằng bí mật HMAC/token riêng của nhà cung cấp (xem [integrations/ci.md](integrations/ci.md)).

## 4. Schema của activity

Một activity là **một object JSON** (≤ 4096 byte khi tuần tự hóa). Khóa lạ bị từ chối.

<!-- contract:fields -->
| Trường | Kiểu | Bắt buộc | Mặc định | Ghi chú |
| --- | --- | --- | --- | --- |
| `v` | số | không | `1` | Phiên bản API. Khác `1` → `unsupported_version`. |
| `id` | chuỗi | có | — | `^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$` (≤ 64 ký tự, không khoảng trắng). |
| `kind` | chuỗi | có | — | `progress`, `timer`, `status`, `list`, `alert`. |
| `title` | chuỗi | có | — | Văn bản thuần, 1..120 ký tự. |
| `subtitle` | chuỗi | không | — | Văn bản thuần, ≤ 200 ký tự. |
| `icon` | chuỗi | không | icon mặc định | Tên icon (`^[a-z][a-z0-9-]{0,31}$`) hoặc chuỗi `<svg …>` (bị làm sạch, ≤ 2048 byte). |
| `progress` | số hoặc `null` | không | không xác định | `0..1` (kể cả hai biên). `null`/vắng = không xác định. |
| `endsAt` | số hoặc chuỗi | không (bắt buộc với `timer`) | — | Mốc kết thúc: epoch **mili giây** hoặc ISO-8601. |
| `items` | mảng | chỉ `list` (bắt buộc với `list`) | — | 1..8 phần tử `{label, value?}`. |
| `actions` | mảng | không | `[]` | ≤ 3 nút `{id, label}`; chỉ có tác dụng khi có quyền `actions.callback`. |
| `priority` | chuỗi | không | `normal` | `low`, `normal`, `high`. `high` cần quyền `priority.high`, nếu không bị hạ xuống `normal`. |
| `tone` | chuỗi | không | theo `kind` | `run`, `wait`, `done`, `warn`, `danger`, `info`. |
| `expiresIn` | số nguyên | **có** | — | Giây, `1..86400`. |
| `privacy` | chuỗi | không | `public` | `public` hoặc `private`. |
<!-- /contract:fields -->

Các trường lồng nhau:

| Đối tượng | Trường | Ghi chú |
| --- | --- | --- |
| `items[]` | `label` (bắt buộc, ≤ 80), `value` (tùy chọn, ≤ 80) | Khóa lạ bị từ chối (`field`: `items[2].foo`). |
| `actions[]` | `id` (bắt buộc, cùng mẫu với `id` activity, không trùng nhau), `label` (bắt buộc, ≤ 40) | Khóa lạ bị từ chối. |

### 4.1 Quy tắc kiểm tra và chuẩn hóa (hành vi thật của bộ kiểm)

Bộ kiểm chạy theo thứ tự này và **dừng ở lỗi đầu tiên**:

1. Plugin phải có quyền `liveActivity.write`, nếu không → `403 forbidden`.
2. Giá trị gửi phải là một object JSON thuần. Chỉ nhận kiểu JSON (không `NaN`, không vòng tham chiếu). Quá 4096 byte → `413 too_large`. Kích thước đo bằng độ dài UTF-8 của JSON gọn (ký tự có dấu/emoji nặng hơn 1 byte); activity bình thường chỉ vài trăm byte.
3. `v`: nếu có phải là số bằng `1`; khác → `unsupported_version` (kiểm **trước** khóa lạ, để payload của phiên bản tương lai không bị báo nhầm là khóa lạ).
4. **Khóa lạ bị từ chối** (`bad_schema`, `field` = tên khóa). Hệ quả: không thể "nhét thêm" trường tùy ý; muốn trường mới phải chờ phiên bản API mới.
5. `id`, `kind`, `title` (bắt buộc) rồi `subtitle`, `icon`, `progress`, `endsAt`, `items`, `actions`, `priority`, `tone`, `privacy`, `expiresIn`.

Các điểm cần biết:

- **Văn bản thuần, làm sạch, không cắt ngầm.** `title`, `subtitle`, nhãn, mục: bỏ ký tự điều khiển, ký tự đổi chiều chữ (bidi) và ký tự vô hình; xuống dòng/tab thành một khoảng trắng; chuẩn hóa NFC; cắt khoảng trắng hai đầu. Độ dài tính theo **điểm mã Unicode** (emoji tính 1). Quá dài → **lỗi** (`bad_schema` + `field`), không bị cắt âm thầm. HTML không bao giờ được diễn giải (`<b>` hiện nguyên chữ).
- **`progress`** phải nằm trong `0..1`; ngoài khoảng là lỗi, không tự kẹp.
- **`endsAt`**: số (epoch ms, `0..8.64e15`) hoặc ISO-8601 chặt: `2026-12-31` hoặc `2026-12-31T17:00:00+07:00` / `…Z`. Chuỗi ngày-giờ **bắt buộc** có `Z` hoặc `±hh:mm`. Epoch *giây* (ví dụ `1767225600`) vẫn là số hợp lệ nhưng sẽ rơi vào năm 1970, hãy nhân 1000.
- **`timer`** bắt buộc có `endsAt`. `list` bắt buộc có `items`; các `kind` khác mà có `items` → `bad_schema` (`field: "items"`).
- **`actions` khi thiếu quyền `actions.callback`:** danh sách vẫn được **kiểm hợp lệ** (sai là vẫn lỗi), nhưng sau đó **bị bỏ rỗng âm thầm** (activity nhận thành công, không hiện nút). Cần nút bấm → xin quyền `actions.callback`.
- **`priority: "high"` khi thiếu quyền `priority.high`:** **không lỗi**, bị **hạ xuống `normal`**. Plugin không bao giờ đạt mức khẩn của hệ thống (cuộc gọi, báo thức…).
- **`tone` mặc định theo `kind`:** `progress`→`run`, `timer`→`run`, `status`→`info`, `list`→`info`, `alert`→`warn`.
- **`expiresIn`** bắt buộc, **số nguyên** `1..86400`; thiếu/0/số thập phân/chuỗi → `bad_schema` (`field: "expiresIn"`).
- **`source`** (plugin sở hữu) do máy chủ gán từ token; bạn không gửi và không thể mạo danh plugin khác. Activity được định danh bằng cặp (plugin, `id`).
- **`icon`**: tên icon hoặc SVG. Tên không có trong bộ icon của island thì hiển thị icon mặc định. SVG chỉ giữ hình học cơ bản (`svg, g, path, circle, ellipse, rect, line, polyline, polygon` với thuộc tính trình bày cơ bản); script, `style`, `use`, `image`, `foreignObject`, hoạt hình, tham chiếu ngoài (`href`, `url(…)`, `data:`), thực thể XML, ký tự không phải ASCII… đều bị từ chối bằng `422 bad_icon`. SVG được **tuần tự hóa lại** chuẩn (không giữ chuỗi gốc).

## 5. Các kind

### 5.1 `progress` — tiến độ

<!-- contract:valid -->
```json
{
  "id": "build-42",
  "kind": "progress",
  "title": "Build #42",
  "subtitle": "bước 3/4: chạy test",
  "progress": 0.75,
  "expiresIn": 120
}
```

Tiến độ không xác định (thanh chạy vô hạn):

<!-- contract:valid -->
```json
{
  "id": "indexing",
  "kind": "progress",
  "title": "Đang lập chỉ mục",
  "progress": null,
  "expiresIn": 60
}
```

`progress` kèm `endsAt` cho phép island hiển thị đếm ngược bên cạnh thanh.

### 5.2 `timer` — đếm ngược

<!-- contract:valid -->
```json
{
  "id": "standup",
  "kind": "timer",
  "title": "Họp nhóm",
  "endsAt": "2026-12-31T17:00:00+07:00",
  "tone": "warn",
  "expiresIn": 3600
}
```

`endsAt` cũng có thể là epoch ms, ví dụ `"endsAt": 1798711200000`.

### 5.3 `status` — trạng thái

<!-- contract:valid -->
```json
{
  "id": "deploy",
  "kind": "status",
  "title": "Deploy xong",
  "subtitle": "production",
  "icon": "check",
  "tone": "done",
  "expiresIn": 30
}
```

### 5.4 `list` — danh sách (tối đa 8 dòng)

<!-- contract:valid -->
```json
{
  "id": "downloads",
  "kind": "list",
  "title": "Đang tải xuống",
  "items": [
    { "label": "setup.exe", "value": "12 MB/s" },
    { "label": "data.zip", "value": "đang chờ" },
    { "label": "Tổng cộng" }
  ],
  "expiresIn": 300
}
```

### 5.5 `alert` — cảnh báo, có nút bấm

<!-- contract:valid -->
```json
{
  "id": "disk-low",
  "kind": "alert",
  "title": "Ổ D: sắp đầy",
  "subtitle": "còn 2 GB",
  "tone": "danger",
  "priority": "high",
  "actions": [
    { "id": "open", "label": "Mở thư mục" },
    { "id": "snooze", "label": "Nhắc sau" }
  ],
  "privacy": "private",
  "expiresIn": 900
}
```

Ví dụ này dùng `priority: "high"` và `actions`: chúng chỉ có hiệu lực nếu plugin có quyền `priority.high` và `actions.callback` (mục 12). Nếu thiếu, bản vẫn được nhận, chỉ bị hạ mức/bỏ nút (mục 4.1).

### 5.6 Ví dụ **không hợp lệ** (để kiểm hợp đồng)

Thiếu `expiresIn`:

<!-- contract:invalid:bad_schema:expiresIn -->
```json
{ "id": "x", "kind": "status", "title": "Thiếu hạn" }
```

Khóa lạ (`color` không thuộc schema):

<!-- contract:invalid:bad_schema:color -->
```json
{ "id": "x", "kind": "status", "title": "Khóa lạ", "color": "red", "expiresIn": 30 }
```

Phiên bản chưa được hỗ trợ:

<!-- contract:invalid:unsupported_version:v -->
```json
{ "v": 2, "id": "x", "kind": "status", "title": "Phiên bản tương lai", "expiresIn": 30 }
```

`progress` ngoài `0..1`:

<!-- contract:invalid:bad_schema:progress -->
```json
{ "id": "x", "kind": "progress", "title": "Quá 100%", "progress": 1.5, "expiresIn": 30 }
```

`timer` không có `endsAt`:

<!-- contract:invalid:bad_schema:endsAt -->
```json
{ "id": "x", "kind": "timer", "title": "Thiếu mốc", "expiresIn": 30 }
```

SVG chứa script:

<!-- contract:invalid:bad_icon:icon -->
```json
{ "id": "x", "kind": "status", "title": "Icon xấu", "icon": "<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>", "expiresIn": 30 }
```

## 6. Cổng HTTP

Cơ sở: `http://127.0.0.1:<cổng>` (mặc định `47841`). Host **cố định** `127.0.0.1`; không nghe trên địa chỉ nào khác, không CORS. Nội dung: `application/json; charset=utf-8`. Thân tối đa **16384 byte** (lớn hơn → `413 too_large`, máy chủ không đọc hết).

<!-- contract:routes -->
| Route | Việc | Xác thực |
| --- | --- | --- |
| `POST /v1/activities` | Tạo hoặc cập nhật một activity (thân = activity). | Bearer |
| `DELETE /v1/activities/:id` | Gỡ activity của **chính plugin này** theo `id` (mã hóa `id` trong URL). | Bearer |
| `GET /v1/activities` | Liệt kê activity đang sống của **chính plugin này**. | Bearer |
| `GET /v1/health` | Kiểm cổng đang bật và phiên bản API. | xem ghi chú |
| `GET /v1/ws` | Nâng cấp lên WebSocket (mục 8). | Bearer hoặc thông điệp `auth` |
| `POST /v1/webhook/:provider` | Webhook của tích hợp CI (không dùng token plugin). | HMAC/token nhà cung cấp |
<!-- /contract:routes -->

> **Phản hồi (đã kiểm với máy chủ thật):** `POST /v1/activities` thành công trả `200 {"ok":true,"id":"<id>"}`; `DELETE /v1/activities/:id` trả `200 {"ok":true}` và **idempotent** (id không tồn tại vẫn 200); `GET /v1/activities` trả `{"activities":[…]}` chỉ gồm activity của chính plugin gọi; `GET /v1/health` (không cần token) trả `{"ok":true,"v":1}`. Lỗi luôn có dạng `{"error":{"code","message","field?","retryAfterSec?"}}`, riêng 429 có thêm header `Retry-After`. **`Content-Type: application/json` là bắt buộc** cho request có thân (thiếu → `bad_json`, 400). `Origin` có mặt (trình duyệt) hoặc `Host` không phải `127.0.0.1:<cổng>`/`localhost:<cổng>` → `forbidden`, 403.

### curl (bash / Git Bash)

```bash
export ISLAND_TOKEN='<token của bạn>'
curl -sS -X POST http://127.0.0.1:47841/v1/activities \
  -H "Authorization: Bearer $ISLAND_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"id":"build-42","kind":"progress","title":"Build #42","progress":0.4,"expiresIn":120}'

# liệt kê / gỡ
curl -sS http://127.0.0.1:47841/v1/activities -H "Authorization: Bearer $ISLAND_TOKEN"
curl -sS -X DELETE http://127.0.0.1:47841/v1/activities/build-42 -H "Authorization: Bearer $ISLAND_TOKEN"
```

Trên Windows `cmd`, dùng `curl.exe` và đặt JSON trong tệp: `-d "@activity.json"` (tránh rắc rối về dấu nháy).

### PowerShell

```powershell
$port = if ($env:ISLAND_PORT) { $env:ISLAND_PORT } else { 47841 }
$body = @{ id = "build-42"; kind = "progress"; title = "Build #42"; progress = 0.4; expiresIn = 120 } | ConvertTo-Json -Compress
# Gửi UTF-8 rõ ràng, nếu không PowerShell 5.1 có thể làm hỏng tiếng Việt.
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/v1/activities" `
  -Headers @{ Authorization = "Bearer $env:ISLAND_TOKEN" } `
  -ContentType "application/json; charset=utf-8" `
  -Body ([System.Text.Encoding]::UTF8.GetBytes($body))
```

### Python (chỉ thư viện chuẩn)

```python
import json, os, urllib.request

port = os.environ.get("ISLAND_PORT", "47841")
req = urllib.request.Request(
    f"http://127.0.0.1:{port}/v1/activities",
    data=json.dumps({"id": "build-42", "kind": "progress", "title": "Build #42",
                     "progress": 0.4, "expiresIn": 120}).encode("utf-8"),
    method="POST",
    headers={"Authorization": "Bearer " + os.environ["ISLAND_TOKEN"],
             "Content-Type": "application/json"},
)
with urllib.request.urlopen(req, timeout=5) as r:   # lỗi HTTP ném urllib.error.HTTPError
    print(r.status)
```

### Node.js (≥ 22, `fetch` toàn cục)

```js
const port = process.env.ISLAND_PORT ?? "47841";
const res = await fetch(`http://127.0.0.1:${port}/v1/activities`, {
  method: "POST",
  headers: { Authorization: `Bearer ${process.env.ISLAND_TOKEN}`, "Content-Type": "application/json" },
  body: JSON.stringify({ id: "build-42", kind: "progress", title: "Build #42", progress: 0.4, expiresIn: 120 }),
});
console.log(res.status, await res.text());
```

Ví dụ chạy được nằm ở `examples/live-activity/` (xem mục 14).

### Cập nhật liên tục

Gửi lại **cùng `id`** để đổi `progress`/`title`…; `createdAt` được giữ, hạn mới tính lại từ lúc nhận (`expiresIn` mới). Tối đa **2 lần/giây/plugin** (mục 11): đừng đẩy mỗi mili giây; 1 lần/giây là đủ mượt.

## 7. Quản lý vòng đời

- **Hết hạn:** mỗi activity có hạn `expiresIn`; hết hạn thì tự biến mất. Tác vụ dài: gửi lại cùng `id` định kỳ.
- **Gỡ chủ động:** `DELETE /v1/activities/<id>` khi tác vụ xong (hoặc gửi lại với `tone: "done"` và `expiresIn` ngắn để người dùng kịp thấy kết quả).
- **Người dùng đóng:** người dùng có thể đóng một activity trên island.
- **Thu hồi plugin/quyền:** activity của plugin biến mất **ngay** (mục 15).

## 8. WebSocket

`GET /v1/ws` (giao thức WebSocket chuẩn RFC 6455; chỉ khung **văn bản** JSON, mỗi khung tối đa 16384 byte; tối đa **16 kết nối** đồng thời cho cả máy chủ). Dùng khi bạn cần **nhận nút người dùng bấm** hoặc đẩy cập nhật dày mà không mở kết nối mới.

Quy trình:

1. Mở `ws://127.0.0.1:<cổng>/v1/ws`.
2. Xác thực: header `Authorization: Bearer …` ở bước bắt tay, hoặc gửi ngay thông điệp đầu tiên `{"type":"auth","token":"…"}` (Node `WebSocket` toàn cục không đặt được header, dùng cách này).
3. Máy chủ trả `ready` kèm phiên bản API. Thông điệp được xử lý **tuần tự**, nên gửi `auth` rồi `push` ngay nối tiếp vẫn an toàn.
4. Gửi/nhận các thông điệp dưới đây. Khi xong, đóng kết nối (activity **không** tự gỡ khi bạn ngắt; chúng sống tới `expiresIn`).

Thông điệp client → máy chủ:

<!-- contract:ws-client -->
```json
{ "type": "auth", "token": "<token của bạn>" }
```

<!-- contract:ws-client -->
```json
{ "type": "push", "ref": "r1", "activity": { "id": "build-42", "kind": "progress", "title": "Build #42", "progress": 0.5, "expiresIn": 120 } }
```

<!-- contract:ws-client -->
```json
{ "type": "remove", "ref": "r2", "id": "build-42" }
```

<!-- contract:ws-client -->
```json
{ "type": "ping" }
```

Thông điệp máy chủ → client:

<!-- contract:ws-server -->
```json
{ "type": "ready", "v": 1 }
```

<!-- contract:ws-server -->
```json
{ "type": "ack", "id": "build-42", "ref": "r1" }
```

<!-- contract:ws-server -->
```json
{ "type": "error", "ref": "r1", "error": { "code": "rate_limited", "message": "Gửi quá nhanh", "retryAfterSec": 1 } }
```

<!-- contract:ws-server -->
```json
{ "type": "action", "activityId": "disk-low", "actionId": "open", "at": 1798711200000 }
```

<!-- contract:ws-server -->
```json
{ "type": "revoked" }
```

<!-- contract:ws-server -->
```json
{ "type": "pong" }
```

- `ref` (tùy chọn) là chuỗi của bạn, được trả lại trong `ack`/`error` để khớp yêu cầu–phản hồi.
- `action` chỉ gửi cho plugin có quyền `actions.callback`, khi người dùng bấm một nút trên island. `activityId` là `id` của bạn, `actionId` là `actions[].id`, `at` là epoch ms. Island **chỉ báo lại nút nào được bấm**; việc phản hồi (hay không) là của bạn. Nếu plugin không đang kết nối, lần bấm đó không được gửi đi.
- `revoked` nghĩa là token vừa bị thu hồi: các activity của bạn đã bị gỡ và token không dùng được nữa (kết nối lại sẽ nhận `401 revoked`).
- Lỗi trong khi xử lý một thông điệp (`bad_schema`, `rate_limited`…) trả `error`; lỗi giao thức/xác thực có thể đóng kết nối.
- Mã lỗi giống bảng ở mục 10 (cột HTTP không áp dụng).

> **Chưa xác nhận (sẽ cập nhật theo bản phát hành):** thời điểm chính xác máy chủ gửi `ready` (ngay khi bắt tay hay sau `auth`) và mã đóng (close code) khi xác thực thất bại. Client nên coi `ready` là tín hiệu thông tin, không dựa vào thứ tự tuyệt đối.

Ví dụ Node (≥ 22): `examples/live-activity/ws-client.mjs`.

## 9. CLI `island`

CLI gọi chính API HTTP ở trên (host cố định `127.0.0.1`). **Cú pháp đầy đủ và cờ hiện hành: chạy `island help`** (bản trong tài liệu này có thể chậm hơn bản cài của bạn).

```
island push --title <văn bản> [tùy chọn]
island remove <id>
island list
island ping
island login            # đọc token từ stdin, lưu vào tệp cấu hình của bạn
island help | island version
```

Tùy chọn chính của `push` (đúng ở thời điểm viết, theo `NOTES/la-cli.md`):

| Cờ | Ý nghĩa |
| --- | --- |
| `--id <id>` | mặc định `cli`; cùng id = cập nhật |
| `--title` | bắt buộc |
| `--subtitle`, `--icon`, `--tone`, `--privacy`, `--priority` | như trường cùng tên |
| `--kind` | mặc định suy ra: `progress` nếu có `--progress`; `timer` nếu có `--ends-at`; `list` nếu có `--item`; ngược lại `status` |
| `--progress 0..1` | tiến độ |
| `--ends-at` | epoch mili giây hoặc ISO-8601 |
| `--expires <giây>` | hạn; mặc định 600 |
| `--action id:Nhãn` | lặp tối đa 3 lần |
| `--item "nhãn=giá trị"` | lặp tối đa 8 lần |
| `--json '<json>'` hoặc `--json -` | gửi nguyên một activity (stdin khi `-`) |

Kết nối: cổng theo `--port` > `ISLAND_PORT` > tệp cấu hình > `47841`; token theo `ISLAND_TOKEN` > tệp cấu hình. **CLI từ chối `--token`** (tránh lộ token trong lịch sử lệnh/tiến trình).

```powershell
"<token>" | island login
island push --title "Build" --progress 0.4 --expires 600
island push --id standup --title "Họp" --ends-at 2026-12-31T17:00:00+07:00 --tone warn
'{"id":"x","kind":"status","title":"Xong","expiresIn":30}' | island push --json -
island remove cli
```

Mã thoát: `0` thành công; `1` sai cú pháp/giá trị; `2` không kết nối được (island chưa chạy hoặc cổng tắt); `3` máy chủ trả lỗi (in HTTP + mã lỗi); `4` xác thực/quyền (401/403 hoặc chưa có token).

## 10. Bảng mã lỗi

Mọi lỗi có dạng `LaError`: `code`, `message` (câu chung, **không** chứa nội dung activity/token), `field?` (đường dẫn trường sai, ví dụ `actions[1].label`), `retryAfterSec?` (chỉ 429).

<!-- contract:errors -->
| Mã | HTTP | Ý nghĩa | Cách khắc phục |
| --- | --- | --- | --- |
| `bad_json` | 400 | Thân không phải JSON hợp lệ. | Kiểm tra dấu nháy/mã hóa; gửi UTF-8; dùng `--json` hoặc tệp thay vì chuỗi trong shell. |
| `unsupported_version` | 400 | `v` khác phiên bản được hỗ trợ. | Bỏ `v` hoặc đặt `1`. Cập nhật island nếu bạn cần phiên bản mới. |
| `unauthorized` | 401 | Thiếu/sai token. | Gửi `Authorization: Bearer <token>`; kiểm biến `ISLAND_TOKEN`; xoay token nếu đã mất. |
| `revoked` | 401 | Token đã bị thu hồi. | Người dùng đã thu hồi hoặc xoay token; xin token mới. |
| `forbidden` | 403 | Plugin thiếu quyền cần thiết (ví dụ `liveActivity.write`). | Người dùng cấp quyền ở Cài đặt › Live Activity, hoặc sửa `permissions` trong manifest rồi nhập lại. |
| `not_found` | 404 | Route hoặc activity không tồn tại. | Kiểm đường dẫn `/v1/...` và `id` khi gỡ. |
| `method_not_allowed` | 405 | Sai phương thức HTTP cho route. | Dùng đúng `POST`/`DELETE`/`GET` theo mục 6. |
| `too_large` | 413 | Activity > 4096 byte hoặc thân/khung > 16384 byte. | Rút ngắn văn bản, bớt `items`; icon SVG nhỏ hơn. |
| `bad_schema` | 422 | Sai schema: thiếu trường, sai kiểu, ngoài khoảng, khóa lạ. | Xem `field` để biết trường nào; đối chiếu bảng mục 4. |
| `bad_icon` | 422 | Icon sai tên hoặc SVG bị bộ lọc từ chối. | Dùng tên icon đơn giản hoặc SVG hình học thuần ≤ 2048 byte. |
| `rate_limited` | 429 | Quá 2 lần cập nhật/giây của plugin. | Chờ `retryAfterSec` giây; gộp cập nhật. |
| `quota_exceeded` | 429 | Quá 5 activity còn sống của plugin. | Gỡ activity cũ (`DELETE`) hoặc đợi hết hạn; tái dùng `id`. |
| `internal` | 500 | Lỗi nội bộ của island. | Thử lại sau; nếu lặp lại, báo lỗi (không đính kèm token). |
| `disabled` | 503 | Tính năng đang bị tắt. | Bật cổng ở Cài đặt › Live Activity. (Khi cổng tắt hẳn, không có gì nghe cổng nên bạn sẽ gặp lỗi kết nối thay vì mã này.) |
<!-- /contract:errors -->

> Ghi chú: `forbidden` ở bước kiểm schema chỉ xuất hiện khi thiếu `liveActivity.write`. Quyền khác (`actions.callback`, `priority.high`) **không** gây lỗi mà làm giảm hiệu lực như mục 4.1.

## 11. Giới hạn

<!-- contract:limits -->
| Giới hạn | Giá trị | Ý nghĩa |
| --- | --- | --- |
| `maxActivityBytes` | 4096 | Kích thước JSON tối đa của một activity (byte). |
| `maxBodyBytes` | 16384 | Thân HTTP / khung WebSocket tối đa (byte). |
| `maxPerPlugin` | 5 | Số activity còn sống tối đa của một plugin (cập nhật cái sẵn có luôn được). |
| `maxUpdatesPerSec` | 2 | Số lần cập nhật tối đa mỗi giây của một plugin (cửa sổ trượt 1 giây). |
| `maxWsConnections` | 16 | Số kết nối WebSocket đồng thời của cả máy chủ. |
| `maxExpiresInSec` | 86400 | `expiresIn` tối đa (24 giờ). |
| `minExpiresInSec` | 1 | `expiresIn` tối thiểu. |
| `maxActions` | 3 | Số nút tối đa. |
| `maxListItems` | 8 | Số dòng tối đa của `list`. |
| `idMax` | 64 | Độ dài `id`. |
| `titleMax` | 120 | Độ dài `title` (điểm mã). |
| `subtitleMax` | 200 | Độ dài `subtitle`. |
| `labelMax` | 40 | Độ dài nhãn nút. |
| `itemMax` | 80 | Độ dài `label`/`value` của mục danh sách. |
| `svgMaxBytes` | 2048 | SVG icon sau khi làm sạch (byte). |
| `sourceMax` | 64 | Độ dài định danh plugin. |
<!-- /contract:limits -->

Vượt giới hạn thì yêu cầu bị loại và (phía island) ghi log **không** chứa token hay nội dung. Island không bị treo vì một plugin gửi quá nhiều.

Các giới hạn khác:

- Manifest: tối đa 8 KB, ≤ 8 quyền, ≤ 8 tên miền.
- Kết nối: chỉ `127.0.0.1`; không có cách nào mở ra mạng LAN.

## 12. Quyền

Plugin **mặc định không có quyền nào**. Người dùng cấp từng quyền; thu hồi có hiệu lực ngay.

| Quyền | Mức | Cho phép |
| --- | --- | --- |
| `liveActivity.write` | cơ bản | Gửi/cập nhật/gỡ/liệt kê activity của chính plugin. **Thiếu quyền này mọi push bị `403 forbidden`.** |
| `notifications.write` | **nhạy cảm** | Dành cho thông báo (bản v1 chỉ khai báo quyền; xem giới hạn đã biết). |
| `network` | **nhạy cảm** | Khai báo plugin cần truy cập mạng tới các tên miền trong `network` của manifest. **Chỉ ghi nhận/hiển thị ở v1**: plugin dữ liệu thuần không có mạng trong island. |
| `actions.callback` | **nhạy cảm** | Nhận lại nút người dùng bấm (`action` qua WebSocket). Không có quyền này, `actions` bị bỏ khỏi activity. |
| `priority.high` | **nhạy cảm** | Cho phép `priority: "high"`. Không có quyền → hạ xuống `normal`. |

Quy tắc: xin **quyền tối thiểu**. Quyền nhạy cảm phải được người dùng bật riêng từng cái và được đánh dấu rõ khi duyệt manifest.

## 13. Gói plugin và `manifest.json`

Một "plugin" ở v1 là **dữ liệu thuần**: một tệp `manifest.json` khai tên và quyền, kèm (tùy ý) script của bạn chạy **bên ngoài** island và gọi API. Island **không** chạy mã của plugin.

<!-- contract:manifest-valid -->
```json
{
  "name": "build-status",
  "displayName": "Build status",
  "version": "1.0.0",
  "author": "Tên của bạn",
  "description": "Đẩy tiến độ build lên island.",
  "apiVersion": 1,
  "permissions": ["liveActivity.write"]
}
```

| Trường | Bắt buộc | Quy tắc |
| --- | --- | --- |
| `name` | có | Slug `^[a-z][a-z0-9-]{1,31}$`; thành `id` plugin. |
| `version` | có | Dạng `1.2.3` (có thể thêm `-beta`). |
| `author` | có | ≤ 80 ký tự. |
| `description` | có | ≤ 280 ký tự. |
| `displayName` | không | ≤ 48 ký tự. |
| `apiVersion` | không | Số nguyên dương; lớn hơn phiên bản island hỗ trợ → `unsupported_version`. |
| `permissions` | có | Mảng quyền trong mục 12; không trùng; ≤ 8. |
| `network` | không | Tên miền công khai (chữ thường, ≥ 2 nhãn; **không** IP, `localhost`, hậu tố nội bộ, wildcard, cổng, đường dẫn); ≤ 8. |

Khóa lạ trong manifest bị từ chối. Island **xem trước** quyền cho người dùng duyệt; chỉ sau khi duyệt mới tạo plugin và cấp token (hiện một lần). Gói mẫu: `examples/live-activity/plugin-build-status/`.

Manifest sai (khóa lạ):

<!-- contract:manifest-invalid:bad_schema -->
```json
{
  "name": "build-status",
  "version": "1.0.0",
  "author": "Tên của bạn",
  "description": "Có khóa lạ.",
  "permissions": ["liveActivity.write"],
  "scripts": { "start": "node run.js" }
}
```

## 14. Đường `island://`

Island đăng ký (tùy chọn, mặc định **tắt**, ở Cài đặt) giao thức `island://` để mở màn hình từ liên kết. Chỉ **mở/gợi ý**; không thực hiện hành động có hại, mọi hành động cần người dùng xác nhận trong island.

| URL | Việc |
| --- | --- |
| `island://open/<tab>` | Mở một tab đã biết (`<tab>`: `^[a-z][a-z0-9-]{0,31}$`). |
| `island://activity/<id>` | Trỏ tới activity có `id` đó. |
| `island://focus` | Đưa island lên (không tham số). |

Bị từ chối: ký tự khoảng trắng/không phải ASCII, `?`, `#`, `@`, `%`, `\`, đường dẫn rỗng hoặc thừa, đích lạ, dài hơn 200 ký tự.

## 15. Bảo mật

- Chỉ nghe **`127.0.0.1`**; không CORS (trình duyệt trong trang web khác không gọi được bằng `fetch` đọc kết quả); mặc định **tắt**.
- Token `ail_…` sinh ngẫu nhiên 32 byte; island chỉ lưu **băm SHA-256**, so sánh thời gian hằng. Không có token trong URL, log hay báo cáo.
- **Thu hồi tức thời:** thu hồi plugin = xóa token **và** activity của nó ngay; thu quyền `liveActivity.write` = activity biến mất ngay; xoay token = token cũ vô hiệu ngay; WebSocket đang mở nhận `revoked`.
- Văn bản luôn là **văn bản thuần**; SVG qua bộ lọc allowlist rồi tuần tự hóa lại; khóa lạ bị từ chối.
- Mọi hành động khác (chạy lệnh, mở tệp…) **không tồn tại** trong API.
- Giới hạn kích thước/tần suất/số lượng bảo vệ island khỏi plugin lỗi hoặc độc hại.
- Bí mật của tích hợp (token Jira/Linear/Home Assistant, mật khẩu OBS, bí mật webhook) lưu bằng `safeStorage` của hệ điều hành, không nằm trong tệp cài đặt.
- Bạn nên: giữ `ISLAND_TOKEN` trong biến môi trường/trình quản lý bí mật; dùng quyền tối thiểu; một token cho mỗi ứng dụng.

## 16. Privacy `private`

`"privacy": "private"` đánh dấu activity nhạy cảm. Khi island ở chế độ che nội dung riêng tư (ví dụ đang chia sẻ màn hình), `title`, `subtitle`, các `items` và nhãn nút được thay bằng `****` và icon SVG bị bỏ (icon theo tên được giữ). `public` (mặc định) hiển thị đầy đủ. Dù vậy, hãy **không đưa bí mật vào activity** — đây là dữ liệu hiển thị, không phải kênh an toàn.

## 17. Phiên bản API và tương thích ngược

- Số phiên bản hiện tại: **`v = 1`** (`LA_API_VERSION`). Đặt `"v": 1` hoặc bỏ trống.
- Đường dẫn có tiền tố `/v1/`. Khi có phiên bản chính mới (`v2`), island sẽ **giữ phiên bản cũ chạy song song ít nhất một phiên bản chính**: plugin viết cho `v1` tiếp tục chạy khi `v2` ra mắt.
- Trong cùng phiên bản chính: **chỉ thêm** (trường tùy chọn mới, mã/kind mới), **không** đổi nghĩa/xóa trường, không siết chặt thứ vốn hợp lệ. Vì khóa lạ bị từ chối ở `v1`, trường mới chỉ chấp nhận khi plugin gửi `v` tương ứng.
- `v` khác phiên bản island hỗ trợ → `400 unsupported_version`; đây là cách an toàn để phát hiện island quá cũ.
- Một bộ **contract test** (`tests/la-contract`) giữ đóng băng các activity hợp lệ/không hợp lệ của `v1`; thay đổi làm hỏng chúng là thay đổi phá vỡ tương thích và không được chấp nhận trong `v1`.

## 18. Giới hạn đã biết

Để không hiểu nhầm, những điều **chưa** có ở v1:

- **Plugin dữ liệu thuần.** Island **không chạy mã của plugin** (không sandbox, không tiến trình cách ly). "Gói plugin" chỉ là manifest khai tên/quyền; mã của bạn tự chạy ngoài island. Chưa có cách ly tiến trình cho mã bên thứ ba, vì vậy chưa có cơ chế tải/thực thi plugin trong island.
- **Quyền `network` và `notifications.write`** hiện chỉ được ghi nhận/hiển thị; plugin dữ liệu thuần không có đường mạng hay thông báo hệ thống riêng qua island ở v1.
- **Một chiều là chính:** island không gọi vào script của bạn; bạn chỉ nhận nút bấm qua WebSocket khi kết nối đang mở.
- **Chỉ cục bộ:** không có truy cập từ xa; webhook từ internet không tới được `127.0.0.1` (xem [integrations/ci.md](integrations/ci.md)).
- Chưa có phản hồi qua HTTP cho nút bấm (cần WebSocket), chưa có batch push, chưa có tải lên tệp/ảnh.
- Island có thể loại bỏ activity khi vượt giới hạn hoặc khi plugin bị tắt; hãy coi activity là **tạm thời**, không phải kênh giao hàng đảm bảo.

## 19. Ví dụ chạy được

`examples/live-activity/`: `push.ps1`, `push.sh`, `push.py`, `push.mjs`, `ws-client.mjs`, và gói mẫu `plugin-build-status/`. Tất cả đọc token từ `ISLAND_TOKEN`, cổng từ `ISLAND_PORT` (mặc định `47841`), host cố định `127.0.0.1`.

Tích hợp có sẵn và script người dùng tự viết (giao hàng, chuyến bay, tải xuống): xem thư mục [`docs/integrations/`](integrations/).
