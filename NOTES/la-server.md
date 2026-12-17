# la-server — máy chủ Live Activity, WebSocket, registry, supervisor, IPC (M9)

Vùng: `src/main/la/**`, `src/main/features/la.ts`, `tests/la-server/**`. Lõi dùng: `src/core/la-*.ts` (la-core, đã merge `origin/feat/la-core`).

## Kết quả
- ✅ `npx vitest run tests/la-server` → 11 file, 114 test xanh (HTTP/WS thật trên 127.0.0.1 cổng 0, đồng hồ giả cho hết hạn/backoff). ✅ `tests/rails` xanh (62 test, gồm ipc-registry). ✅ `tsc -p tsconfig.main.json` và `tsc -p tsconfig.renderer.json` sạch.
- ✅ Fuzz `tests/la-server/fuzz.test.ts`: 2000 request HTTP biến dị (seed cố định 0xc0ffee) + 300 phiên socket thô (chunk hỏng, header dang dở, Content-Length đôi/âm, header 20 KB, đóng giữa chừng) + 40 kết nối WS khung ngẫu nhiên. Máy chủ không sập; mọi lỗi đúng dạng `{error:{code,message}}` và mã HTTP khớp `LA_ERROR_HTTP`; không có 500; log/phản hồi không chứa token hay nội dung (đánh dấu `FUZZ-SECRET-CONTENT`); không prototype pollution; sau khi dọn: 0 socket, 0 kết nối WS, 0 timer của dịch vụ. Phân bố mã trong một lần chạy: `{200:26, 400:70, 401:101, 403:214, 404:392, 405:535, 413:6, 422:27, 429:20}`; ~1390/2000 request có phản hồi (phần còn lại là request cố ý đóng giữa chừng/client Node từ chối tạo).
- ✅ **Độ trễ** (`latency.test.ts`, một kết nối keep-alive, 180 mẫu, 30 plugin, máy dev Windows 11): từ lúc client gọi POST tới lúc `onChange` của dịch vụ chạy: **p50 ≈ 0,26–0,29 ms, p95 ≈ 0,54–0,60 ms, max ≈ 1,4–1,7 ms** (3 lần chạy). Đồng hồ trong dịch vụ (`service.stats().maxLatencyMs`, từ lúc request nhận tới `onChange`, gồm cả mẫu nguội đầu tiên) ≤ 2,4 ms. Ngưỡng test: p95 < 50 ms, max < 200 ms (`LA_PUSH_TO_SHOW_BUDGET_MS`). Chưa đo đoạn main → renderer → vẽ (việc của người tích hợp, E2E).
- ⚠️ Chưa chạy thật trong app Electron (chưa có người tích hợp nối); mọi thứ trên chạy trong Node. `island://` chưa đăng ký thật với Windows (chỉ test bằng `app` giả).

## API (đã khớp hợp đồng phản hồi của la-cli)
| Route | Thành công | Ghi chú |
| --- | --- | --- |
| `POST /v1/activities` | `200 { "ok": true, "id": "<id>" }` | `Content-Type: application/json` bắt buộc |
| `DELETE /v1/activities/:id` | `200 { "ok": true }` | idempotent: id không có cũng 200 |
| `GET /v1/activities` | `200 { "activities": [LiveActivity…] }` | chỉ của chính plugin gọi |
| `GET /v1/health` | `200 { "ok": true, "v": 1 }` | không token, không lộ gì thêm |
| `POST /v1/webhook/:provider` | `200 { "ok": true }` hoặc `{ "ok": true, "id" }` | không token plugin; xem dưới |
| `GET /v1/ws` | `101` WebSocket | token ở header hoặc thông điệp `auth` đầu tiên (≤ 5 s) |

Lỗi: `{ "error": { "code", "message", "field"?, "retryAfterSec"? } }`, mã HTTP theo `LA_ERROR_HTTP`; `429` kèm header `Retry-After`; `405` kèm `Allow`. Thông điệp lỗi không bao giờ có token/nội dung/stack. Không có header CORS; `OPTIONS` → 405.
Xác thực: `Authorization: Bearer ail_…` (chỉ header; token trong query bị bỏ qua → 401). Token không khớp/đã thu hồi → `401 unauthorized`; plugin đang tắt → `401 revoked`; thiếu quyền `liveActivity.write` → `403 forbidden`.

**Phòng thủ máy chủ**: chỉ nghe `127.0.0.1` (`createLaServer({host})` ném nếu host khác); `Host` phải đúng `127.0.0.1:<cổng>`/`localhost:<cổng>`; `Origin` không rỗng → 403; `Sec-Fetch-Site` khác `none` → 403; thân dừng đọc ngay khi vượt `maxBodyBytes` (16 KB; Content-Length lớn → 413 không đọc) và đóng kết nối; `requestTimeout` 10 s, `headersTimeout` 5 s, `maxHeaderSize` 8 KB, tối đa 64 kết nối HTTP; hạn mức tần suất theo plugin (`createRateLimiter`); nhật ký chỉ có `"<mã> <route cố định> <code>"` (không đường dẫn thô, không token, đều qua `redactTokens`).

**Webhook** (`/v1/webhook/:provider`, provider khớp `^[a-z][a-z0-9-]{0,31}$`): máy chủ tìm `LaConnector.webhooks[provider]` của connector **đang chạy** (`supervisor.findWebhook`, dùng `hasOwnProperty`); không có → 404. Trần thân riêng **64 KB** (`LA_WEBHOOK_MAX_BODY_BYTES`, vượt → 413), KHÔNG ép Content-Type. Handler chỉ trả `LaResult<LiveActivityInput|null>`: `ok:true,value:null` → 200 bỏ qua; `ok:true,value` → máy chủ tự `service.push("builtin:<connector>", value)` rồi 200 `{ok,id}`; `ok:false` → mã theo `LA_ERROR_HTTP` (ví dụ `unauthorized` → 401); handler ném → 500 `internal` (không lộ nội dung). Webhook có hạn mức riêng 10 lần/giây/provider (429) và cũng bị kiểm Host/Origin.

**Hạn mức (đã chốt với điều phối)**
- Plugin ngoài (HTTP/WS): `LA_LIMITS.maxUpdatesPerSec` = 2 lần/giây, `maxPerPlugin` = 5 activity.
- Connector nội bộ `builtin:<id>`: **10 lần/giây**, **8 activity đồng thời mỗi connector** (`LA_BUILTIN_LIMITS`). Vì kho lõi cố định mức 5/source, dịch vụ dùng kho ghép: 1 kho cho plugin + 2 kho con cho `builtin:*` (5+5, ép trần 8 ở dịch vụ). Quyền cố định `liveActivity.write` (không `actions.callback`, không `priority.high`: `high` bị hạ `normal`, nút bị bỏ).

**WebSocket** (`ws.ts`, RFC 6455 tự viết, không `ws`): chỉ khung văn bản + ping/pong/close; client PHẢI mask (không → 1002); RSV ≠ 0, opcode lạ, khung điều khiển phân mảnh/>125 byte, độ dài không tối thiểu → 1002; nhị phân → 1003; khung/thông điệp > `maxBodyBytes` → 1009 (chặn trước khi đọc thân, cả độ dài 64-bit); > 8 mảnh → 1009; UTF-8 sai → 1007; mã close sai → 1002; tối đa `maxWsConnections` = 16 (quá → HTTP 429 `quota_exceeded` trước khi nâng cấp); không xác thực trong 5 s → 1008; > 32 thông điệp lỗi → 1008; ping 30 s bằng MỘT `setInterval` dùng chung, tạo khi có kết nối đầu tiên và hủy khi hết kết nối; client không trả pong → ngắt. Giao thức: `LaWsClientMsg`/`LaWsServerMsg` (`ready`, `ack{id,ref}`, `error{error,ref}`, `action{activityId,actionId,at}`, `revoked`, `pong`). Thu hồi → `{type:"revoked"}` rồi đóng 1008; tắt/xoay token → đóng 1008 (không `revoked`). Plugin được kiểm lại còn `active` ở MỖI thông điệp.

## Hàm/kiểu xuất ra
- `src/main/la/server.ts`: `createLaServer(deps): { listen(): Promise<{port}>, close(), port(), listening(), connectionCount(), wsCount() }`, `LaServerDeps`, `LA_WEBHOOK_MAX_BODY_BYTES`. Tham số test: `maxBodyBytes`, `requestTimeoutMs`, `headersTimeoutMs`, `maxHttpConnections`, `maxWsConnections`, `authTimeoutMs`, `pingIntervalMs`…
- `ws.ts`: `createWsConn`, `createWsHub`, `wsAccept`, `isValidWsKey`, `encodeFrame`, `WS_CLOSE`.
- `registry.ts`: `createLaRegistry({file?, now?, rand?, log?})` → `create`, `importManifest(manifest, approvedPermissions)`, `authenticate(token)`, `rotate`, `revoke`, `setEnabled`, `setPermissions`, `touch`, `flush`, `list/get/views/view/state`, `setHooks`. Tệp `la-plugins.json` `{v:1,plugins:[…]}`: chỉ băm + 8 ký tự đầu, ghi nguyên tử, 0600; `touch` gộp ghi ≤ 1 lần/phút (không timer; `flush()` ghi phần còn lại); tối đa 32 plugin; tên/id không trùng (bản đã thu hồi cùng tên bị thay).
- `service.ts`: `createLaService({registry,now?,log?})` → `push(source,input,{t0?})`, `pushConnector(id,input)`, `remove`, `purgeSource`, `dismiss(activityId)`, `action(activityId,actionId)`, `views()`, `onChange`, `clear`, `timerArmed`, `stats()`, `dispose`; `wireRegistry(registry, service, onPluginsChanged)`; `LA_BUILTIN_LIMITS`. MỘT timer duy nhất tới `nextExpiry()` (sweep rồi đặt lại; không timer khi rỗng). `activityId` của `dismiss/action` chấp nhận `<source>:<id>`, `la:<source>:<id>` (khóa) hoặc id trần (lấy cái đầu nếu trùng) — **la-ui nên gửi `<source>:<id>`** (view có `source` và `id`).
- `supervisor.ts`: `createSupervisor({service,secrets,fetch,WebSocket?,now?,log?,backoffBaseMs?})` → `setConnectors`, `apply(settings)`, `retry(id)`, `stopAll`, `views()` (luôn đủ 6 connector), `findWebhook`, `onChange`. Lỗi (ném/reject/`deps.fail`) → dừng + gỡ activity `builtin:<id>` → khởi động lại tối đa `LA_CONNECTOR_MAX_RESTARTS`=3 lần, lùi 1 s/2 s/4 s (tối đa 30 s) → `stopped` + `reason` (đã `redactTokens`, ≤ 160 ký tự). `apply` lặp lại với cùng cài đặt KHÔNG làm sống lại connector đã `stopped` (phải tắt rồi bật lại, hoặc `retry`; `la:setSecret` tự gọi `retry`). `stop()` ném/treo > 5 s không làm sập. Callback của phiên cũ bị bỏ qua (generation). Số lần lỗi được đếm lại sau 10 phút ổn định.
- `module.ts`: `createLaModule(...)` → `MainModule` id `liveactivity` + `reconfigure(cfg)`, `serverStatus()`, `config()`, `server()`. Chỉ khi `la.enabled` mới mở cổng/chạy connector; tắt → đóng cổng, xóa activity, dừng connector. Mỗi lần kho đổi: `ctx.emit(toActivity(view))` cho cái mới/đổi (khóa `la:<source>:<id>`), `ctx.remove` cái mất, `ctx.setData({activities: LaActivityView[]})`. Activity `private` vẫn emit; `privacy` nằm trong `data` (và `view.privacy`) để la-ui che bằng `maskPrivate` (module KHÔNG tự che `summary.text` — Pill.tsx/la-ui phải che khi `data.privacy==="private"` và đang chia sẻ màn hình). Thao tác bật/tắt xếp hàng tuần tự (không để cổng mồ côi). Cổng bận → `status().error`, không sập.
- `runtime.ts`: `createLaRuntime(deps)` → `{ module, supervisor, service, registry, secrets, setSecrets, status(), pluginViews(), activityViews(), reconfigure(cfg), settings(), onPluginsChange, dispose() }`.
- `secrets.ts`: `createLaSecretStore(box, file?)`, `LaSecretBox {available, encrypt(s): Buffer|string, decrypt(b)}`, `LaSecretError`, `isLaSecretKey`, `unavailableSecretStore`. Khóa chỉ `la.<ci|downloads|obs|ha|jira|linear>.<[A-Za-z0-9_-]{1,64}>`; `available()` false → `set` ném `LaSecretError("encryption-unavailable")` (KHÔNG ghi gì ra đĩa); không bao giờ log giá trị.
- `protocol.ts`: `handleIslandUrl(url, {openTab, showActivity, startFocus, log})` (dùng `parseIslandUrl`; chỉ gọi dep, không import child_process/shell/fs — có test kiểm nguồn), `registerProtocol(app, handler, {execPath?, args?, log?})` → `{apply(enabled), handleArgv(argv), handleUrl(url), enabled}`, `extractIslandUrl(argv)`. Không đăng ký gì khi `protocol` tắt; chỉ xử lý URL khi đã bật.
- `features/la.ts`: `register(f)` (đủ 16 kênh `LA_CHANNELS`), `CHANNELS`, `getLaRuntime()`, `laModule` (module lười, import an toàn), `setLaPaths({pluginsFile,secretsFile})`, `setLaSecretStore(store)`, `setLaSecretBox(box,file?)`, `registerConnectors(list)`, `attachLaProtocol(app, deps, opts?)`, `createLaRuntime`, `resetLaRuntimeForTests`.

**Ghi chú kênh IPC**: lỗi người dùng → `throw Error` (renderer nhận reject; thông điệp không chứa bí mật). `manifestPreview` trả `LaResult`. `pluginImport` nhận chuỗi JSON (quyền nhạy cảm KHÔNG tự bật) hoặc `{ json, approved: LaPermission[] }` với `approved` = quyền nhạy cảm người dùng đã duyệt trong hộp xem trước. `pluginCreate` không cần quyền nào (mặc định không có quyền → 403 cho tới khi người dùng cấp). Sự kiện: `la:activities` (`f.send`), `la:plugins` và `la:connectors` (`f.broadcast`); `la:plugins` cũng phát khi số activity đổi (cập nhật `activeCount`). `dismiss/action` xem `activityId` ở trên. `setSecret` thành công → thử `supervisor.retry(connector)`. `status.enabled` = cài đặt `la.enabled`; `listening/port/error` lấy từ cổng thật.

## Thu hồi / quyền (hành vi đã test)
- Thu hồi token: xóa băm, `revokedAt`, purge activity của plugin NGAY (đồng bộ, trước khi `revoke()` trả về), WS nhận `revoked` rồi đóng. Tắt plugin: purge + đóng WS. Xoay token: token cũ vô hiệu ngay + đóng WS cũ (activity giữ).
- Đổi quyền: mất `liveActivity.write` **hoặc** `actions.callback` **hoặc** `priority.high` → purge activity của plugin ngay (vì activity đã lưu mang các thuộc tính đó); `action()` luôn kiểm quyền HIỆN TẠI lúc giao.

## Giới hạn / ghi chú
- **Plugin là dữ liệu thuần, CHƯA có cách ly tiến trình**: island không chạy mã của plugin. Plugin chạy ngoài và gọi API bằng token; quyền chỉ kiểm soát việc ghi/ưu tiên/nút. Mọi tiến trình cùng người dùng trên máy đều có thể thử gọi cổng (bảo vệ duy nhất là token + giới hạn); chưa có xác thực theo tiến trình/hạn mức theo IP. Không có giới hạn tần suất cho lần xác thực thất bại (token 256 bit nên brute-force vô nghĩa, nhưng chưa khóa tạm).
- `network` (quyền + `networkHosts`) chỉ ghi nhận/hiển thị.
- Hạn mức tần suất tính cả request lỗi schema (cùng plugin).
- `DELETE` id không tồn tại trả 200 (idempotent) thay vì 404.
- Nếu muốn chia sẻ màn hình an toàn: `data.privacy === "private"` phải được che ở renderer (xem trên); `summary.text` do `toActivity` giữ nguyên tiêu đề.
- Hàng đợi `reconfigure` tuần tự; nếu cổng bận, connector vẫn chạy (push vẫn đi vào kho, chỉ không có HTTP/WS).
- Không có timer nào khi `la.enabled=false`; khi bật: 1 timer hết hạn (chỉ khi kho có activity), 1 `setInterval` ping (chỉ khi có WS), timer xác thực 5 s mỗi WS chưa xác thực, timer backoff connector (chỉ lúc `retrying`), và các timer nội bộ của `node:http` (`connectionsCheckingInterval` 1 s, tự hủy khi `close()`).
- Lưu ý la-core (không sửa): không có lỗi nào phát hiện. `tests/la-core/smoke.test.ts` đã bị la-core xóa khi merge.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Module** — `src/main/modules/index.ts` (thêm vào `FEATURE_MODULES`) và `DEFAULTS.modules` trong `settings.ts` (`liveactivity: true` an toàn vì cổng bị chặn bởi `la.enabled` mặc định `false`; nếu để `false` thì phải bật cả hai):
   ```ts
   import { laModule } from "../features/la";
   { id: "liveactivity", owner: "integrator", mod: laModule },
   ```
   `laModule` lười: không tạo runtime cho tới khi start.
2. **Trước khi `registerFeatures`/start module** (trong `main/index.ts` hoặc `app/modules.ts`), một lần:
   ```ts
   import { setLaPaths, setLaSecretBox, registerConnectors, attachLaProtocol } from "./features/la";
   import { safeStorage } from "electron";
   setLaPaths({ pluginsFile: join(DATA_DIR, "la-plugins.json"), secretsFile: join(DATA_DIR, "la-secrets.json") }); // đây cũng là mặc định
   setLaSecretBox({
     available: () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } },
     encrypt: (s) => safeStorage.encryptString(s),   // trả Buffer
     decrypt: (b) => safeStorage.decryptString(b as Buffer),
   }); // mẫu: app/modules.ts đã có wrapper safeStorage cho clipboard
   registerConnectors([createCiConnector(() => cfg().integrations.ci), createDownloadsConnector(...), createObsConnector(...), createHaConnector(...), createJiraConnector(...), createLinearConnector(...)]);
   ```
   (mỗi `getConfig` đọc `fragmentOf(settings, laFragment).integrations.<id>`.) `setLaPaths` phải gọi TRƯỚC `getLaRuntime()`/register đầu tiên; `setLaSecretStore/Box` và `registerConnectors` gọi lúc nào cũng được.
3. **`island://` trên Windows** (`main/index.ts`): 
   ```ts
   const proto = attachLaProtocol(app, {
     openTab: (tab) => /* chỉ mở nếu tab có trong tabs-registry; bỏ qua nếu không */,
     showActivity: (id) => /* mở tab "live" và chọn activity */,
     startFocus: () => /* CHỈ mở hộp xác nhận "Bắt đầu phiên tập trung?" trong island, KHÔNG tự bắt đầu */,
   }, app.isPackaged ? {} : { execPath: process.execPath, args: [path.resolve(process.argv[1]!)] });
   proto.handleArgv(process.argv);                       // lần khởi chạy đầu bằng island://…
   app.on("second-instance", (_e, argv) => { proto.handleArgv(argv); /* + focus cửa sổ */ });
   app.on("open-url", (e, url) => { e.preventDefault(); proto.handleUrl(url); }); // macOS; vô hại trên Windows
   ```
   Cần `app.requestSingleInstanceLock()` (Windows chuyển `island://…` qua argv của tiến trình thứ hai). `attachLaProtocol` tự áp cài đặt `la.protocol` hiện tại và mỗi lần cài đặt đổi (qua `register`). Đăng ký ghi HKCU qua `setAsDefaultProtocolClient` — chỉ khi người dùng bật; electron-builder nên khai `protocols` nếu muốn có sẵn cho bản cài.
4. **Feature**: `features/la.ts` đã có trong `features/index.ts`; không cần đổi. `register` đăng ký nghe cài đặt và đẩy sự kiện `la:activities|plugins|connectors`.
5. **Renderer**: tab Live gọi `window.island.la.invoke("activities")`, `"dismiss"` với `<source>:<id>`, `"action"` với `{activityId:"<source>:<id>", actionId}`. Che `privacy:"private"` bằng `maskPrivate` khi chia sẻ màn hình.
6. **E2E cô lập**: bật `la.enabled` (cổng ngẫu nhiên không có trong settings: `port` hợp lệ 1024–65535; test của tôi dùng cổng 0 qua `reconfigure`), đẩy bằng CLI/HTTP thật, đo hiện trên island (< 200 ms). Phần main đã đo ≈ 0,3 ms.
7. **Package/`island` bin**, Settings trang Live Activity + plugin + tích hợp: ngoài vùng của tôi (xem m9-plan).
8. Tắt app: gọi `getLaRuntime().dispose()` (hoặc để `ModuleHost.stopAll()` dừng module) để đóng cổng và ghi `lastSeenAt` còn đệm (`registry.flush()`).
