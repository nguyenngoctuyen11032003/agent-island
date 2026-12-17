# la-int-ci — connector `ci` (GitHub Actions, GitLab) và `downloads` (Gói 9, Prompt 13.4)

Nhánh `feat/la-int-ci`. Hợp đồng: `src/core/m9-types.ts` (`LaConnector`, `LaConnectorDeps`, `LaWebhookHandler`, `LaCiSettings`, `LaDownloadsSettings`). Nhánh này đã `merge --ff-only feat/la-contract` để có hợp đồng.

## Đã làm
- **Connector `ci`**: `createCiConnector(getConfig)` có `webhooks.github` và `webhooks.gitlab`. Provider hoặc connector tắt trong cấu hình → `forbidden`. Connector đã `stop()` → `disabled` (không đẩy activity "ma").
  - GitHub: `X-Hub-Signature-256` = `sha256=` + HMAC-SHA256(thân thô, bí mật `la.ci.github.secret`), so sánh thời gian hằng (băm SHA-256 hai vế rồi `timingSafeEqual`, nên khác độ dài cũng không ném). `X-GitHub-Event: workflow_run` các action requested/in_progress/completed + `conclusion`.
  - GitLab: `X-Gitlab-Token` so thời gian hằng với `la.ci.gitlab.token`; `Pipeline Hook` mọi trạng thái (running, pending/created/…, success, failed, canceled, canceling, skipped, manual).
  - **Chưa cấu hình bí mật (hoặc kho bí mật ném lỗi) → `unauthorized` cho mọi webhook**, không bao giờ nhận không ký.
  - Thân > 64 KB → `too_large`; JSON hỏng → `bad_json`; sự kiện khác (ping, push…) → `{ok:true,value:null}`; workflow_run/pipeline thiếu trường → `bad_schema`. Handler không ném.
  - Đầu ra: id `ci:<provider>:<repo|dự án>:<run>` (`/`→`.`, ký tự lạ→`_`, quá dài thì cắt + 8 ký tự băm; luôn khớp `LA_ID_RE`, ≤ 64). Đang chạy: `progress` không xác định, tone `run` (GitLab chờ: `wait`), `expiresIn` 3600. Xong: `status`, tone done/danger/warn/info theo kết luận, `expiresIn` 300. Title = "<trạng thái> · <repo>" (≤ 120), subtitle = "<tên workflow> · <nhánh>" (GitLab: "Pipeline #N · ref").
  - **Không ghi** thông điệp commit, tên/email, URL (test kiểm). Văn bản đã làm sạch: bỏ điều khiển/bidi/zero-width/`<` `>`/surrogate lẻ, gọn khoảng trắng, cắt theo điểm mã. `privacy`: `public` chỉ khi repo/dự án công khai, còn lại (kể cả thiếu thông tin) `private`.
  - Chống sự kiện đến sai thứ tự: "đang chạy" đến sau "xong" của cùng lần chạy (GitHub `run_attempt`) bị bỏ; chạy lại (attempt cao hơn) được nhận.
  - `start()` chỉ giữ tham chiếu deps (không timer/poll/cổng). `stop()` gỡ mọi activity handler đã trả ra (theo dõi tối đa 200 id), idempotent.
- **Connector `downloads`**: `createDownloadsConnector(getConfig, io?)`. `fs.watch` MỘT thư mục (dir rỗng → `io.downloadsDir()`, chỉ tính khi `start`), không đệ quy, không quét/liệt kê thư mục: chỉ `stat` đúng tên tệp trong sự kiện.
  - Nhận `.crdownload .part .download .opdownload .tmp`; bỏ tệp ẩn (`.x`), `~…`, `desktop.ini`, `Thumbs.db`, tên có ký tự cấm/đường dẫn.
  - Tải dở → `progress` không xác định, title = tên tệp (Chrome "Unconfirmed N" → "Tệp đang tải"), subtitle = kích thước kiểu "12,3 MB". Cập nhật kích thước gộp tối đa 1 lần/2 s/activity. Đổi tên sang tên cuối → `status` "Đã tải xong" (tone done, `expiresIn` ≤ 120, subtitle = tên). Biến mất không có tên cuối sau 2,5 s → gỡ. Chrome đổi "Unconfirmed N.crdownload" thành "<tên>.crdownload" thì giữ cùng một activity.
  - Mọi activity `privacy: "private"`, `priority: "low"`.
  - **Giới hạn ô**: tổng activity (đang tải + đã xong + dòng gộp) ≤ 5 = `LA_LIMITS.maxPerPlugin`, để không chạm hạn mức "5 activity mỗi plugin". Khi đang tải > 5 tệp: hiện 4 tệp cũ nhất + dòng "và N tệp nữa" (id `dl:more`), N = tổng − 4. Tệp "đã xong" nhường ô cho tệp đang tải.
  - Timer chỉ khi có tệp tải dở hoặc đang chờ tên cuối (một `setTimeout` nối tiếp, ≤ 1 timer); hết việc là tắt hẳn (test đếm timer). `stop()` đóng watcher, hủy timer, gỡ mọi activity (kể cả "đã xong"), idempotent. Lỗi watcher/thư mục sai → `deps.fail(<câu ngắn không chứa đường dẫn>)`, không ném.
- **Giao diện**: `src/renderer/la-int/ci/CiSettings.tsx` (+ `api.ts`, `i18n.ts`) và `src/renderer/la-int/downloads/DownloadsSettings.tsx` (+ `i18n.ts`), CSS `src/renderer/styles/la-int-ci.css` (lớp `lic-`, tự nạp). Props `{ vi, settings: LaSettings, onSettings(next: LaSettings) }`; lưu giữ đủ cả nhóm `la`. Bí mật nhập qua `window.island.la.invoke("setSecret", {connector:"ci", name:"github.secret"|"gitlab.token", value})`, trạng thái qua `hasSecret`, xóa qua `clearSecret`; ô `type=password`, xóa sạch sau khi lưu, không bao giờ hiện lại giá trị. Hiện URL `http://127.0.0.1:<cổng>/v1/webhook/<provider>` và 4 dòng hướng dẫn. Chuỗi vi + en tự chứa (`defineNs`).

## Đã chạy thật (✅) và chưa (⚠️)
- ✅ `npx vitest run tests/la-int-ci`: 8 file, 81 test đều qua (HMAC đúng/sai/thiếu/khác độ dài, mọi trạng thái workflow_run và pipeline, payload thiếu/sai kiểu/khổng lồ/`__proto__`, id luôn khớp LA_ID_RE, không rò commit/email, tắt → forbidden, downloads với fs giả + đồng hồ giả, giao diện).
- ✅ `fs.watch` thật trong thư mục tạm riêng (`os.tmpdir()/ai-la-dl-*`, Windows 11): tạo `.crdownload` → progress, ghi thêm → kích thước mới ("MB"), đổi tên → "Đã tải xong", xóa `.part` → gỡ, `stop()` rồi không còn xử lý sự kiện. (`tests/la-int-ci/downloads-real-fs.test.ts`; dùng timer thật nên chậm ~5 s.)
- ✅ `npx vitest run tests/la-int-ci tests/design-gates tests/a11y tests/integrate`: 21 file, 271 test qua. `npm run typecheck` sạch.
- ⚠️ **Chưa thử dịch vụ thật nào**: chưa nhận webhook thật từ GitHub/GitLab (payload trong test viết tay theo tài liệu, chỉ chứa các trường cần). Chưa thử với Chrome/Firefox/Edge thật tải tệp (thứ tự sự kiện đổi tên suy từ hành vi ReadDirectoryChangesW, đã mô phỏng cả hai thứ tự). Chưa chạy trong app Electron, chưa thử qua máy chủ la-server (chưa có), chưa thử giao diện trong cửa sổ Cài đặt thật (chỉ kiểm bằng render tĩnh + gọi trực tiếp hàm cây phần tử).

## API xuất ra
- `src/main/la-int/ci/index.ts`: `createCiConnector(getConfig: () => LaCiSettings): LaConnector`; cũng xuất `CI_SECRET_KEYS`, `CI_WEBHOOK_MAX_BODY` (65536), `CiTracker`, `createCiWebhookHandlers`, `githubSignature`, `verifyGithubSignature`, `verifyGitlabToken`, `safeEqual`.
- `src/core/lai-ci-github.ts`: `mapGithubEvent(eventName, payload) → LiveActivityInput | null`, `mapGithubEventDetailed → LaResult<{input, phase, attempt} | null>`. `src/core/lai-ci-gitlab.ts`: `mapGitlabEvent(kind, payload)`, `mapGitlabEventDetailed`. `src/core/lai-ci-text.ts`: `cleanText`, `truncate`, `ciActivityId`, `posInt`, `own*`.
- `src/main/la-int/downloads/index.ts`: `createDownloadsConnector(getConfig, io?)`, `createRealDownloadsIo({ downloadsDir? })`, kiểu `DownloadsIo`. Lõi: `src/core/lai-dl-core.ts` (`classifyDownloadName`, `formatBytes`, `planDisplay`, hằng) và `src/core/lai-dl-tracker.ts` (`DownloadTracker`).
- Renderer: `CiSettings`, `CiSettingsView`, `SecretField`, `DownloadsSettings`, `DownloadsSettingsView`, `createLaSecretApi`.

## Giới hạn
- Chuỗi hiển thị do connector sinh ra (trạng thái CI, "Đã tải xong"…) là **tiếng Việt cố định**: connector không biết ngôn ngữ giao diện.
- Cấu hình (`getConfig`) của `downloads` được đọc lúc `start`; đổi thư mục cần khởi động lại connector (supervisor/`stop`+`start`). Của `ci` được đọc mỗi webhook nên có hiệu lực ngay.
- `downloads` không quét: tải đã chạy trước khi bật chỉ được nhận ở lần ghi kế tiếp. Không đọc thuộc tính ẩn/hệ thống của NTFS, chỉ theo tên. Heuristic tên cuối: tệp lạ đổi tên đến trong 2,5 s trước/sau khi tệp tải biến mất sẽ được coi là tên cuối của tải đó (chỉ khi tên cuối không đoán được từ tên tải dở).
- GitLab webhook dùng token tĩnh (không có chữ ký) nên có thể bị phát lại nếu ai đó nghe được lưu lượng; ở đây chỉ chạy trên loopback. Chưa chống phát lại cho GitHub (không lưu `X-GitHub-Delivery`).
- Dedupe sai thứ tự chỉ cho GitHub (có `run_attempt`); GitLab không có trường tương đương trong Pipeline Hook.
- Webhook GitHub/GitLab trên internet **không tới được `127.0.0.1`**. Dùng bộ chuyển tiếp cục bộ của người dùng, hoặc runner tự lưu trữ (self-hosted) gọi `curl` tới `http://127.0.0.1:<cổng>/v1/webhook/<provider>` kèm header ký, ví dụ cuối job:
  `curl -sS -X POST http://127.0.0.1:47841/v1/webhook/github -H "X-GitHub-Event: workflow_run" -H "X-Hub-Signature-256: sha256=<hmac>" --data-binary @payload.json`.
  Không đề xuất dịch vụ trả phí.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Cắm connector** (main, sau khi có supervisor/`LaConnectorDeps`):
   ```ts
   import { createCiConnector } from "./la-int/ci";
   import { createDownloadsConnector, createRealDownloadsIo } from "./la-int/downloads";
   const la = () => settings.get().features.la; // đúng đường lấy mảnh `la` ở nơi tích hợp
   connectors.ci = createCiConnector(() => la().integrations.ci);
   connectors.downloads = createDownloadsConnector(() => la().integrations.downloads, createRealDownloadsIo({ downloadsDir: () => app.getPath("downloads") }));
   ```
   (`app.getPath("downloads")` đúng khi người dùng đã chuyển thư mục Downloads; mặc định io dùng `~/Downloads`.) Khi đổi `integrations.downloads` thì stop+start connector.
2. **Định tuyến webhook** trong la-server: `POST /v1/webhook/:provider` → `connector.webhooks[provider]`; không có provider → `not_found`. KHÔNG dùng token plugin cho route này. Truyền header gốc (tên không phân biệt hoa thường) và **thân thô chưa parse** dạng chuỗi UTF-8 (cần cho HMAC). Gọi `handler({headers, body}, { secrets, now })`.
   - Nếu `ok && value !== null` thì **máy chủ phải tự đẩy `value`** qua đường kiểm schema với source `builtin:ci` (`deps.push(value)`). Handler KHÔNG tự đẩy (chữ ký hàm chỉ nhận `secrets|now`); connector chỉ nhớ id để `stop()` gỡ.
   - `ok:false` → trả `LA_ERROR_HTTP[code]` với thông điệp trong `error.message` (đã chung chung, không chứa bí mật/nội dung). `value === null` → trả 200/204 (đã bỏ qua).
   - **Giới hạn thân riêng cho route này**: `LA_LIMITS.maxBodyBytes` = 16 KB sẽ làm hỏng payload `workflow_run` thật (thường 20–60 KB). Dùng trần 64 KB (`CI_WEBHOOK_MAX_BODY`) cho `/v1/webhook/*` rồi để handler kiểm lại. Webhook không đếm vào hạn mức tần suất của plugin.
   - Hạn mức activity: `builtin:ci` và `builtin:downloads` nên được hưởng `maxPerPlugin` (5) riêng; connector downloads tự giữ tổng ≤ 5 (kể cả dòng gộp).
3. **Khóa bí mật** (`LaSecretStore`, safeStorage): `la.ci.github.secret` và `la.ci.gitlab.token`. Kênh IPC `la:setSecret/hasSecret/clearSecret` nhận `{connector:"ci", name:"github.secret"|"gitlab.token"}` và phải ánh xạ thành khóa `la.<connector>.<name>`; cho phép đúng hai tên này với `ci`; từ chối tên khác. Không log giá trị. `setSecret` nên giới hạn độ dài (UI giới hạn 200).
4. **Trang Cài đặt**: ráp `<CiSettings vi settings={features.la} onSettings={(n) => setFeature("la", n)} />` và `<DownloadsSettings … />` (cùng props). `settings` là cả nhóm `la` (có `port` để hiện URL). CSS `styles/la-int-ci.css` tự nạp bằng glob.
5. Supervisor: `downloads` có thể gọi `deps.fail` khi thư mục không tồn tại/mất theo dõi; `ci` không bao giờ gọi `fail`.
6. README/trang "Riêng tư và dữ liệu": `ci` chỉ nhận kết nối tới `127.0.0.1` (không mạng ra ngoài); `downloads` không dùng mạng; không thêm hàng vào bảng mạng.
