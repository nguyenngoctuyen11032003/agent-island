# la-int-obs — connector OBS và Home Assistant (M9, Prompt 13.4)

Nhánh `feat/la-int-obs`. Hai connector nội bộ (`LaConnector`), mặc định TẮT, chỉ ĐỌC trạng thái, đi qua đúng đường `deps.push` như plugin.

## Đã làm
- **OBS** (obs-websocket v5, giao thức chính thức; đã đối chiếu `docs/generated/protocol.md` của obsproject/obs-websocket): Hello (op 0, có/không `authentication`) → Identify (op 1: `rpcVersion: 1`, `eventSubscriptions: 1<<6` = chỉ nhóm Outputs, `authentication = base64(sha256(base64(sha256(mật khẩu + salt)) + challenge))`) → Identified (op 2) → `GetRecordStatus`/`GetStreamStatus` (op 6/7, đọc `outputActive`, `outputPaused`, `outputReconnecting`, `outputDuration`) + sự kiện `RecordStateChanged`/`StreamStateChanged` (op 5). Đóng mã 4009 = sai mật khẩu.
  - Hiển thị: ghi hình → `obs:record` status tone `danger` "Đang ghi hình" (subtitle `00:12:34`); tạm dừng → tone `wait` "Tạm dừng ghi hình"; phát trực tiếp → `obs:stream` tone `danger` (kết nối lại → `warn`); dừng → gỡ ngay. `expiresIn` = 30 s, làm mới mỗi 5 s CHỈ khi đang ghi/phát (connector chết thì activity tự biến mất). Mất kết nối → gỡ activity ngay.
  - Một sự kiện đổi trạng thái chỉ gây MỘT lần đẩy (đợi phản hồi trạng thái để có thời lượng); phản hồi cũ đến muộn sau sự kiện dừng bị bỏ (không "ma"). Connector tự giữ ≤ 2 lần đẩy/giây (đẩy hoãn được bù ở lần hẹn giờ kế tiếp).
  - Sai mật khẩu → `deps.fail("OBS: sai mật khẩu")` và dừng thử lại. OBS chưa chạy/mất kết nối → lùi dần 5, 10, 20, 40, 60 s (trần 60 s), reset về 5 s khi Identified. Hạn bắt tay 15 s.
  - **Timer**: MỘT ô `timer` duy nhất, dùng lần lượt cho hạn bắt tay → lùi dần thử lại → nhịp 5 s. **Điểm duy nhất "poll rảnh" của connector khi bật là chu kỳ thử lại kết nối (5–60 s) lúc OBS chưa chạy**; khi đang kết nối mà không ghi/phát thì KHÔNG có timer nào. Tắt connector (hoặc chưa `start`) = không timer, không socket.
  - Host kiểm lại trong connector (`^[A-Za-z0-9.-]{1,253}$`, cổng 1..65535) như mảnh cài đặt; sai → `fail` và không mở socket.
- **Home Assistant** (WebSocket API chính thức): `auth_required` → `{type:"auth", access_token}` → `auth_ok` → `get_states` (id 1) rồi `subscribe_events` `state_changed` (id 2). `auth_invalid` → `fail("Home Assistant: token không hợp lệ")`, dừng thử lại. Chỉ theo dõi `entities` người dùng liệt kê; danh sách rỗng → KHÔNG kết nối, không timer, không đẩy (settings hiện "chưa chọn thiết bị").
  - Hiển thị: `ha:entities` kind `list`, ≤ 8 dòng `{label: tên thân thiện, value: trạng thái [+ đơn vị]}`; thực thể chưa thấy → "không tìm thấy". Cảnh báo kind `alert` (tone `danger`, priority `high` — chỉ là đề nghị): `alarm_control_panel` ở `triggered`; `binary_sensor` có `device_class` smoke/gas/moisture/safety ở `on`; id `ha:alert:<entity_id>` (băm ngắn nếu > 64 ký tự). Tối đa 4 cảnh báo + 1 danh sách = 5 (hạn mức `maxPerPlugin`); cảnh báo vượt 4 vẫn thấy trong danh sách. Mọi activity `privacy: "private"`.
  - Gộp thay đổi: hàng đợi (`lai-ha-queue.ts`) debounce 500 ms, cùng id lấy bản mới nhất, bỏ bản trùng nội dung, cách ≥ 600 ms giữa hai lần đẩy (mọi cửa sổ 1 giây ≤ 2 lần), cảnh báo đi trước danh sách.
  - **CHỈ ĐỌC**: khung gửi đi chỉ do `buildHaAuth/buildHaGetStates/buildHaSubscribe` dựng; không có đường nào dựng `call_service` (test kiểm).
  - Mất kết nối → gỡ mọi activity, lùi dần như OBS. Timer: ô thử lại/hạn bắt tay + timer hàng đợi (chỉ khi có thay đổi chờ).
- **Giao diện cài đặt**: `ObsSettings`, `HaSettings` (props `{ vi, settings, onSettings, secretApi? }`; `settings` là CẢ nhóm `la`, `onSettings` nhận CẢ nhóm `la` vì gộp nông). Bí mật qua `window.island.la.invoke("setSecret"|"hasSecret"|"clearSecret", {connector, name, …})`; ô nhập luôn rỗng, chỉ hiện "đã lưu/chưa lưu". HA: textarea entity (mỗi dòng một `domain.object_id`, kiểm hợp lệ, ≤ 32, báo dòng sai), kiểm URL ws/wss, nhắc `ws://` không mã hóa. Cảnh báo "chỉ kết nối tới địa chỉ bạn nhập, chỉ đọc trạng thái". i18n tự chứa vi+en, CSS `lio-` (`src/renderer/styles/la-int-obs.css`, tự nạp bằng glob).

## Đã chạy thật
- ✅ `npx vitest run tests/la-int-obs`: 110 test (obs-proto 16, obs-connector 35, ha-map + hàng đợi 18, ha-connector 25, settings-ui 16) — máy chủ giả là `FakeWebSocket` có kịch bản (`tests/la-int-obs/fakes.ts`) + vitest fake timers.
- ✅ `npm run typecheck` sạch; ✅ `tests/design-gates tests/a11y tests/integrate`: 13 tệp, 190 test qua.
- Vector băm: tính độc lập trong test (từng bước trên Buffer) + một giá trị ghim. LƯU Ý: giá trị ghim do chính tôi tính bằng `node:crypto`, KHÔNG phải vector công bố của OBS (không lấy được vector chính thức từ tài liệu).
- ⚠️ **CHƯA thử với OBS thật và Home Assistant thật** (không có, không dùng token thật). Mọi hành vi mạng mới chỉ chứng minh bằng máy chủ giả.

## Thử tay (người dùng cần cung cấp OBS/HA)
OBS: (1) OBS 28+ (obs-websocket 5 có sẵn) → Tools › WebSocket Server Settings → bật server, cổng 4455, đặt mật khẩu thử. (2) Island: bật Live Activity API, bật OBS (host 127.0.0.1, cổng 4455), nhập mật khẩu → Lưu. (3) Bấm Start Recording trong OBS: trong ≲ 1 s thấy "Đang ghi hình 00:00:0x", đếm tiếp mỗi 5 s; Pause → "Tạm dừng ghi hình"; Stop → biến mất. (4) Tương tự Start Streaming. (5) Nhập sai mật khẩu → connector tắt với lý do "OBS: sai mật khẩu". (6) Thoát OBS giữa lúc ghi → activity biến mất; mở lại OBS → tự nối lại trong ≤ 60 s.
HA: (1) tạo token dài hạn (hồ sơ › Bảo mật). (2) Island: bật HA, URL `ws://<máy>:8123/api/websocket`, nhập token → Lưu, liệt kê vài `entity_id` (ví dụ `light.x`, `binary_sensor.khoi`). (3) Đổi trạng thái đèn → danh sách cập nhật sau ~0,5 s. (4) Bật cảm biến khói/`alarm_control_panel` triggered (hoặc đặt trạng thái giả bằng Developer Tools › States) → thấy alert; trả lại → biến mất. (5) Token sai → "Home Assistant: token không hợp lệ".

## Giới hạn
- Connector đọc cấu hình lúc `start()` (HA) hoặc mỗi lần kết nối (OBS); đổi cài đặt khi đang chạy cần supervisor `stop()`/`start()` lại (xem yêu cầu 2).
- HA: không gửi ping/pong giữ nhịp; kết nối "nửa mở" (mạng rớt không đóng socket) chưa tự phát hiện. Activity HA có `expiresIn` 86400 s (tối đa) và không tự làm mới → dựa vào việc gỡ khi `close`/`stop`.
- HA `deps.remove(id)` được gọi cả cho id có thể chưa từng được đẩy (đang chờ trong hàng đợi): la-server cần coi gỡ id không tồn tại là no-op.
- `get_states` tải toàn bộ thực thể của nhà (HA không cho lọc) rồi bỏ phần không theo dõi; giới hạn khung 8 MB.
- Chuỗi hiển thị trong activity (tiếng Việt cố định: "Đang ghi hình"…) chưa theo ngôn ngữ giao diện.
- OBS chỉ nối `ws://` (không `wss://`, theo giao thức mặc định của obs-websocket).
- Chưa chạy trên Node `WebSocket` toàn cục thật (undici); connector chỉ dùng `addEventListener("message"|"close"|"error")`, `send`, `close`.

## API xuất ra
- `src/core/lai-obs-proto.ts`: `obsAuthString`, `buildIdentify`, `buildRequest`, `parseObsMessage`, `applyObsEvent`, `applyObsStatus`, `obsActivity`, `fmtHms`, `obsUrl/obsHostOk/obsPortOk`, hằng `OBS_SUB_OUTPUTS`, `OBS_CLOSE_AUTH_FAILED`, `OBS_TICK_MS`, `OBS_EXPIRES_IN_SEC`.
- `src/core/lai-obs-retry.ts`: `backoffMs(attempt)` (5→60 s). `src/core/lai-ha-map.ts`: `parseEntitiesText`, `isEntityId`, `haUrlOk`, `parseHaState`, `parseHaMessage`, `buildHa*`, `haListActivity`, `haAlerts/haAlertActivity/haAlertId`. `src/core/lai-ha-queue.ts`: `createPushQueue`.
- `src/main/la-int/obs/connector.ts`: `createObsConnector(getConfig, hash?)`, `OBS_SECRET_KEY = "la.obs.password"`. `src/main/la-int/ha/connector.ts`: `createHaConnector(getConfig)`, `HA_SECRET_KEY = "la.ha.token"`.
- `src/renderer/la-int/obs/`: `ObsSettings`, `SecretField`, `createSecretApi`. `src/renderer/la-int/ha/`: `HaSettings`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Đăng ký connector** (supervisor của la-server): `createObsConnector(() => getSettings().features.la.integrations.obs)` và `createHaConnector(() => …integrations.ha)`; chỉ `start(deps)` khi `la.enabled && integrations.<id>.enabled`. `deps.WebSocket` = `globalThis.WebSocket`. `deps.push` phải gán `source = "builtin:obs"` / `"builtin:ha"`; hạn mức `maxPerPlugin` 5 áp theo source (HA dùng tối đa 5, OBS 2).
2. **Khởi động lại khi đổi cài đặt**: khi `integrations.obs`/`integrations.ha` hoặc bí mật (`la.obs.password`, `la.ha.token`) đổi, gọi `stop()` rồi `start()` (HA chỉ đọc cấu hình lúc start; danh sách entity rỗng→có cần start lại).
3. **`fail(reason)`**: dừng connector, hiện `reason` ở `connectors` (không tự restart khi là sai mật khẩu/token — hoặc cho restart tối đa 3 lần như hợp đồng; connector tự dừng trước khi báo).
4. **Bí mật**: `LaSecretStore` khóa `la.obs.password`, `la.ha.token`; kênh `la:setSecret|hasSecret|clearSecret` nhận `{connector:"obs"|"ha", name:"password"|"token", value?}` → khóa `la.<connector>.<name>` (kiểm `connector ∈ LA_CONNECTOR_IDS`, name theo whitelist, độ dài giá trị ≤ 1000). `hasSecret` trả boolean, không có kênh đọc giá trị.
5. **`deps.remove(id)`** với id không tồn tại phải là no-op.
6. **Trang Cài đặt** (Live Activity › Tích hợp): thêm
   ```tsx
   import { ObsSettings } from "../la-int/obs";
   import { HaSettings } from "../la-int/ha";
   <ObsSettings vi={vi} settings={features.la} onSettings={(n) => setFeature("la", n)} />
   <HaSettings  vi={vi} settings={features.la} onSettings={(n) => setFeature("la", n)} />
   ```
   (`features.la` là cả nhóm `LaSettings`; CSS `src/renderer/styles/la-int-obs.css` tự nạp bằng glob.)
7. **Trọng tài/la-core**: activity HA `privacy:"private"` phải bị ẩn nội dung khi chế độ riêng tư; `priority:"high"` của cảnh báo HA bị hạ về `normal` nếu connector nội bộ không có quyền `priority.high` — nếu muốn cảnh báo khói/báo động thật sự nổi, cấp quyền này cho `builtin:ha` khi người dùng bật connector.
