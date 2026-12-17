# sec-privacy (M10, Prompt 14.5): trang Riêng tư, kiểm kê/xuất/xóa dữ liệu, rà soát bí mật

Nhánh `feat/sec-privacy`. Mọi ✅ dưới đây là thứ đã **chạy và thấy đúng** trong phiên này; ⚠️ là chưa làm, chưa kiểm được, hoặc phụ thuộc người khác.

## Đã làm

| # | Việc | Tệp | Trạng thái |
|---|---|---|---|
| 1 | `describeConnections` thuần, 23 dòng kết nối, miền thật rút từ mã; test quét mã báo đỏ khi có kết nối mới chưa khai báo | `src/core/priv-connections.ts`, `tests/priv/connections.test.ts`, `tests/priv/net-scan.test.ts`, `tests/priv/net-scan-lib.ts` | ✅ |
| 2 | `dataInventory`, `exportData`, `wipePreview`, `wipeData`; fs/dataDir/secretStore truyền vào; thử bằng thư mục tạm thật, gồm `..`, junction, đường dẫn tuyệt đối lạ | `src/core/priv-data.ts`, `src/main/priv/{fs,inventory,export,wipe,ipc,index}.ts`, `tests/priv/{catalog,export-wipe,helpers}` | ✅ |
| 3 | 5 kênh `priv:*` nối thật trong `features/priv.ts` (hộp thoại chọn thư mục thật, cài đặt đã lọc, khởi động lại sau xóa) | `src/main/priv/ipc.ts`, `src/main/features/priv.ts`, `tests/priv/{ipc,feature}.test.ts` | ✅ (electron giả; chưa chạy app thật, xem mục "Chưa làm") |
| 4 | Giao diện `PrivacyCenter` + CSS `prv-` + i18n tự chứa vi/en | `src/renderer/priv/**`, `src/renderer/styles/priv.css`, `tests/priv/ui.test.ts` | ✅ dựng tĩnh (renderToStaticMarkup); ⚠️ chưa nhìn bằng mắt trong app |
| 4c | Tóm tắt từng nguồn dữ liệu (đọc gì, lưu đâu, bao lâu) lấy từ cài đặt thật | `src/core/priv-sources.ts`, `tests/priv/sources.test.ts` | ✅ |
| 5 | Rà soát bí mật (bảng dưới) | NOTES | ✅ (đọc mã + đo ACL trên tệp tạm) |
| 6 | Chính sách riêng tư vi + en | `docs/privacy.md` | ✅ viết; ⚠️ cần pháp lý + đối chiếu lại tài liệu Google/Microsoft |

Số test: `tests/priv` **107 test, 8 tệp, xanh** (connections 18, net-scan 8, catalog 12, export-wipe 25, ipc 9, feature 6, sources 6, ui 23). `tests/design-gates tests/a11y tests/integrate tests/rails`: **260 test, 20 tệp, xanh** (chạy sau khi có giao diện + CSS). `npm run typecheck` (main + renderer): sạch.

Kiểm đột biến: thêm tạm `src/main/zz-mutation-probe.ts` có `fetch("https://telemetry.example-analytics.test/…")` → 2 test của `net-scan` ĐỎ (đúng tên tệp và tên miền), xóa tệp → xanh lại (đã xóa, `git status` sạch).

## API đã xuất

Lõi thuần (`src/core`, không electron/node, import được ở renderer):
- `priv-connections.ts`: `describeConnections(snap, rt?)`, `countActiveOutbound`, `hostOnly`, `hostsForRow`, `NET_HOST_REGISTRY`, `NET_CALL_SITES`, `CONN_ROW_SLUGS`, `ON_DEMAND_ROWS`; kiểu `NetConnectionViewX` (thêm `local?`, `onDemand?`), `ConnSettingsSnapshot`, `ConnRuntime`.
- `priv-data.ts`: `classifyData`, `DATA_RULES`, `dataDirProblem`, `sanitizeForExport`, `exportDirName`, `externalLocations`, `isInside`, `isAbsolutePath`, `hasDotDot`, `shortPath`, `relInside`; kiểu `PrivDataItemX` (thêm `action`, `exportable`, `dir`, `files`, `note`).
- `priv-sources.ts`: `describeSources(snap)`, `DATA_SOURCE_IDS`, `NS_NOT_A_SOURCE`; kiểu `DataSourceView`, `KeepKind`.

Main: `src/main/priv/index.ts` xuất `nodePrivFs`, `dataInventory`, `exportData`, `wipePreview`, `wipeData`, `registerPrivChannels`, `parseExportArg`, `parseWipeArg`, kiểu `PrivEnv`, `PrivDeps`, `PrivFs`.

Renderer: `src/renderer/priv/index.ts` xuất `PrivacyCenter` (props `{ vi, settings: PrivSettings, onSettings, snapshot?, onGoto?, api? }`), `PrivacyCenterView` (thuần), các phần con, `createPrivApi`, `privDict`, `makePrivTp`.

Hành vi chính:
- `exportData`: tạo **thư mục con mới** `agent-island-export-YYYYMMDD-HHMMSS` trong thư mục người dùng chọn (không ghi đè; từ chối đích nằm trong thư mục dữ liệu, `..`, không tuyệt đối). Có `data/`, `README.md`, `manifest.json` (tệp đã xuất, tệp bỏ qua kèm lý do, số giá trị bị che). **Bí mật, token, khóa, tệp mã hóa không bao giờ vào bản xuất**; `config.json` chỉ xuất qua danh sách cho phép của `exportConfig`.
- `wipeData` yêu cầu `confirm === true` đúng kiểu boolean. Từ chối nếu thư mục dữ liệu là gốc ổ đĩa, thư mục nhà (hoặc tổ tiên), `~/.claude`, `~/.codex`, không tuyệt đối, có `..`, hoặc không có dấu hiệu là thư mục của app. Không bao giờ đi theo liên kết (chỉ gỡ liên kết). Giữ script hook (Claude Code/Codex đang trỏ tới). Sau xóa gọi `secretStore.clearAll()` nếu có, rồi `afterWipe` (một `setTimeout` 1,2 giây, quét lại lần nữa rồi `app.relaunch(); app.exit(0)`).
- Kênh chỉ chạy khi người dùng bấm (không timer, không poll); có khóa bận; nhật ký chỉ ghi số lượng, không bao giờ ghi đường dẫn đầy đủ.

## Bí mật nằm ở đâu

Cách làm: đọc mã nơi ghi tệp, không đọc dữ liệu thật của người dùng. ACL đo trên tệp tạm mô phỏng `ensureToken`.

| Bí mật | Tệp (thư mục dữ liệu) | Dạng lưu | Đánh giá |
|---|---|---|---|
| Khóa API trợ lý (Anthropic) | `secrets.json` | `safeStorage` (DPAPI), mã hóa | ✅ |
| Bí mật Live Activity (mật khẩu OBS, token HA/Jira/Linear) | `la-secrets.json` | `safeStorage`, mã hóa | ✅ |
| Token plugin Live Activity | `la-plugins.json` | Chỉ **băm** token | ✅ |
| Token OAuth Google/Microsoft, mật khẩu CalDAV | `calendar-accounts.json` | `SecretBox` (safeStorage), mã hóa | ✅ |
| Link iCal (có thể chứa khóa) | `calendars.json` | Mã hóa | ✅ |
| Bản lưu tạm sự kiện lịch | `calendar-accounts-cache.json` | Mã hóa | ✅ |
| Khóa DEK + CSDL hộp thư | `inbox.key`, `inbox.db` | DEK bọc bằng safeStorage; cột nội dung mã hóa; OTP chỉ RAM (`store.ts`) | ✅ |
| Lịch sử clipboard | `clip.bin` | Mã hóa khi bật lưu | ✅ |
| Thiết bị đã ghép đôi, môi trường từ xa | `paired-devices.json`, `remote-envs.json` | Chỉ băm có muối | ✅ |
| **Token máy chủ hook** | `token` (`TOKEN_FILE`) | **Văn bản thường**. `mode: 0o600` KHÔNG có tác dụng trên Windows. ACL đo được: `SYSTEM`, `Administrators`, và chính tài khoản người dùng (kế thừa), tức quyền hồ sơ người dùng. | ⚠️ Vốn có của thiết kế máy chủ hook (script `hook.js` phải đọc được tệp này) và máy chủ chỉ nghe `127.0.0.1`. Phần mềm khác chạy dưới cùng tài khoản đọc được. Không sửa được mà không đổi kiến trúc hook. Đã nói thật trong `docs/privacy.md` 1.7. |
| **Khóa riêng TLS ghép đôi** | `phone-tls-key.pem` | PEM thường, `0o600` (không tác dụng trên Windows) + `icacls` thu hẹp, làm hết sức | ⚠️ Thuộc **sec-pair** (`src/main/phone/**`): nên bọc bằng `safeStorage` như `inbox.key` |
| **Token `island login`** | `island-cli.json` | Token plugin LA dạng thường, `0o600` | ⚠️ Vốn có của CLI (cần đọc lại để gọi API); thu hồi ở trang Live Activity. Thuộc vùng LA/CLI |
| Client ID/secret Google | `config.json` (`googleClientSecret`) | Văn bản thường | ⚠️ Google nói secret của ứng dụng máy tính không thực sự bí mật; **không** nằm trong bản xuất (danh sách cho phép của `exportConfig`; test `feature.test.ts` kiểm bằng giá trị giả) |
| Email Jira | `config.json` | Văn bản thường | ⚠️ Danh tính, không phải bí mật xác thực; không nằm trong bản xuất |
| **Nội dung riêng tư (không phải thông tin đăng nhập)** | `conversations.json`, `assistant-history.json`, `sessions.json` | **Văn bản thường** | ⚠️ Vùng assistant/agents (ngoài vùng tôi): nên mã hóa bằng `SecretBox` như `clip.bin`. Đã nói thật trong chính sách |
| Sự kiện hook thô | `spool.ndjson` | Văn bản thường, dọn khi khởi động | ⚠️ Ngắn hạn; lệnh đã che bí mật ở đầu vào tùy nơi ghi |
| Nhật ký ghép đôi | `phone-log.ndjson` | Văn bản thường, chứa IP mạng nội bộ | ⚠️ Xóa được bằng nút Xóa dữ liệu; sec-pair có thể rút gọn |

Không có token OAuth/khóa API nào nằm ở tệp thường **trong vùng của tôi**, nên không có lỗi nào tôi phải sửa tại chỗ. Các mục ⚠️ ghi thành YÊU CẦU bên dưới.

## Phát hiện thật khi rà soát (không nằm trong ý định ban đầu)

1. **Hộp thư Gmail/Graph/Telegram không tồn tại trong mã.** Hợp đồng `NetConnectionId` có `inbox-gmail`, `inbox-graph`, `inbox-telegram`, nhưng `describeConnections` **không phát ra** dòng nào cho chúng và `docs/privacy.md` nói rõ. Nếu sau này có, thêm vào `NET_CALL_SITES`/`NET_HOST_REGISTRY` rồi test mới cho qua.
2. **Adapter việc cần làm (Google Tasks/To Do) chưa gọi mạng**: `tools-wire.ts` truyền `getTokenFor: async () => null`. Trang vẫn liệt kê hai dòng (tắt/bật theo `tasks.google|microsoft`) và nói rõ "hiện chưa gọi gì".
3. **`PrivSettings.otpTtlMin` và `maskOnShare` chưa được mã nào đọc** (grep toàn `src`). Điều khiển lưu được, nhưng việc áp dụng thuộc **sec-redact** (kế hoạch ghi rõ "tự xóa sau `otpTtlMin`", "che khi chia sẻ màn hình"). `docs/privacy.md` đánh dấu hai câu này **[xác minh]**: chỉ giữ khi nhánh sec-redact đã nối và kiểm chứng.
4. **Hai cổng bind mọi giao diện (LAN)**: `src/main/phone.ts` (liên kết duyệt quyền cũ, HTTP thường, 10 phút) và `src/main/shelf/share.ts` (chia sẻ Kệ, 10 phút). Cả hai chỉ mở khi người dùng bấm. Test `net-scan` khóa danh sách này: một bind `0.0.0.0` thứ ba sẽ làm test đỏ. Nên để chủ sec-pair/Kệ cân nhắc chỉ nghe giao diện người dùng chọn.
5. Mặc định **bật sẵn** (không phải mặc định tắt như kế hoạch nói): hộp thư (RAM), ghi chú, Kệ, việc cần làm, tập trung, hồ sơ, theo dõi agent, trợ lý, launcher. Trang nói thẳng ("Bật sẵn"/"Tắt sẵn") và test `sources.test.ts` khóa `defaultOn` bằng cài đặt mặc định thật. `modules.liveactivity` mặc định true nhưng `la.enabled` mặc định false nên Live Activity thực tế tắt.
6. Thư mục `userData` của Chromium/Electron nằm **ngoài** `DATA_DIR` nên nút xóa không chạm tới (đã nêu trong chính sách).

## Chưa làm / giới hạn (nói thật)

- ⚠️ **Chưa chạy app thật** (không dùng `AGENT_ISLAND_HOME` tạm + `--user-data-dir` để bấm thử trang). Mọi kiểm chứng giao diện là dựng tĩnh + kiểm cấu trúc/chuỗi/a11y tĩnh; chưa có ảnh chụp, chưa thử bàn phím/Narrator thật, chưa thử hộp thoại chọn thư mục thật (chỉ giả). Người tích hợp nên bấm thử Xuất/Xóa trong thư mục tạm.
- ⚠️ Chưa nối `PrivacyCenter` vào Cài đặt (file dùng chung, ngoài vùng): xem YÊU CẦU.
- ⚠️ Test liên kết tệp (symlink không phải junction) tự bỏ qua nếu thiếu đặc quyền tạo symlink; **junction chạy thật và xanh** trên máy này.
- ⚠️ Không đo `secretStore.clearAll()` với kho thật: `features/priv.ts` hiện không truyền `secretStore` vì các tệp bí mật đã nằm trong thư mục dữ liệu và bị xóa như tệp thường; không có kho bí mật nào ngoài đĩa (không có Credential Manager/keytar). Nếu người tích hợp thêm kho như vậy, truyền `secretStore: { clearAll }`.
- ⚠️ `docs/privacy.md`: ngày hiệu lực, pháp nhân, liên hệ để `<điền khi phát hành>`. **Cần ý kiến pháp lý** trước khi phát hành thương mại/rộng. Hướng dẫn OAuth client trỏ `NOTES/calendar-providers.md`; hạn refresh token 7 ngày của Google ở trạng thái Testing ghi kèm "đối chiếu lại tài liệu hiện hành của Google trước khi phát hành" (tôi không tra mạng nên không tự xác minh được tài liệu hiện hành).
- ⚠️ Chuỗi tiếng Anh do tôi viết, chưa có người bản ngữ soát.
- Không sửa bất kỳ tệp nào ngoài vùng; không thêm phụ thuộc; không telemetry; không tạo khóa/tài khoản/OAuth client; không đọc `~/.agent-island` thật.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Nối giao diện vào Cài đặt** (trang id `privacy`; hiện trang này chưa có component). Trong `Settings.tsx` (hoặc nơi dựng trang `privacy`):
   ```tsx
   import { PrivacyCenter } from "./priv";
   // …
   <PrivacyCenter
     vi={vi}
     settings={s.features.priv}                       // PrivSettings đã gộp từ settings:get
     onSettings={(next) => setFeature("priv", next)}  // đúng cách các mảnh khác lưu: settings:set { features: { priv: next } }
     snapshot={{ modules: s.modules, assistantProvider: s.assistantProvider, approveFromIsland: s.approveFromIsland, features: s.features }}
     onGoto={(page) => goTo(page)}                    // id: updates, calendar, tools, peeks, assistant, live, agents, advanced, voice, general, notify, inbox, profiles, privacy
   />
   ```
   - Không truyền `snapshot` thì trang tự gọi `settings:get` một lần (chỉ lấy `modules`, `assistantProvider`, `approveFromIsland`, `features`).
   - Không truyền `onGoto` thì các nút "Mở cài đặt" tự ẩn.
   - `src/renderer/styles/priv.css` nạp tự động qua `import.meta.glob` (`feature-styles.*.ts`); không cần sửa gì.
2. **i18n**: component dùng `makeTp(vi)` tự chứa (`src/renderer/priv/i18n.ts` + `i18n-conn.ts`), **không cần** thêm `priv` vào `NAMESPACES` hay `REQUIRED_NS`. Nếu muốn gọi `t("priv.…")` ở nơi khác thì thêm `priv` vào `NAMESPACES` (`src/renderer/i18n.ts`) và `REQUIRED_NS` (`tests/rails/i18n.test.ts`) rồi nạp `privDict`. Cổng `tests/design-gates/i18n-parity` đã quét hai tệp này: xanh.
3. **Hộp thoại chọn thư mục** đã nối sẵn trong `src/main/features/priv.ts` bằng `dialog.showOpenDialog` (openDirectory + createDirectory, cửa sổ đang focus). Không cần làm gì thêm. Lưu ý `afterWipe` gọi `app.exit(0)` nên **bỏ qua `before-quit`**: nếu có việc dọn dẹp bắt buộc khi thoát (flush CSDL…) thì chuyển sang `app.quit()`; hiện chấp nhận vì thư mục dữ liệu vừa bị xóa.
4. **Khi thêm kết nối mạng mới ở bất kỳ vùng nào**: khai báo trong `NET_CALL_SITES` + `NET_HOST_REGISTRY` (+ dòng trong `describeConnections` nếu người dùng thấy được) và thêm chuỗi `conn_<dòng>`, `_p`, `_s` vi + en trong `src/renderer/priv/i18n-conn.ts`; hai test (`net-scan`, `ui` kiểm đủ khóa) sẽ đỏ nếu thiếu. Cập nhật mục 1.3/2.3 của `docs/privacy.md`.
5. **sec-redact**: nối `settings.features.priv.otpTtlMin` vào thời gian giữ OTP (`sensitiveContentMs` trong `src/main/inbox/store.ts`) và `maskOnShare` vào tín hiệu chia sẻ màn hình; sau đó bỏ dấu **[xác minh]** trong `docs/privacy.md` (2 câu: OTP tự xóa, che khi chia sẻ).
6. **sec-pair**: bọc `phone-tls-key.pem` bằng `safeStorage`; cân nhắc giới hạn `phone.ts` (liên kết cũ) chỉ nghe giao diện đã chọn thay vì `0.0.0.0`; rút gọn IP trong `phone-log.ndjson`.
7. **Chủ assistant/agents**: mã hóa `conversations.json`, `assistant-history.json`, `sessions.json` bằng `SecretBox`. Nếu làm xong, cập nhật bảng trên và mục 1.7 của chính sách (hiện nói đúng là văn bản thường).
8. **Chủ M8 tasks**: khi nối `getTokenFor` thật cho Google Tasks/To Do, dòng `conn_tasks_*` trong trang (câu "hiện chưa gọi gì") và `i18n-conn.ts` cần sửa lại.
9. **Thử tay trước khi phát hành** (CHỈ với `AGENT_ISLAND_HOME` tạm và `--user-data-dir` tạm, cổng khác, thoát bằng CDP `Browser.close`): mở trang Riêng tư, Xuất vào thư mục tạm, kiểm `manifest.json` không có bí mật; Xóa, kiểm app tự khởi động lại và thư mục dữ liệu trống (trừ script hook).
10. Quy ước cũ vẫn đúng: không thêm phụ thuộc, không đổi giấy phép; `docs/privacy.md` chưa được `README.md` trỏ tới (README ngoài vùng): thêm một dòng liên kết khi tích hợp.
