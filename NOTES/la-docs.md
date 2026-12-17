# la-docs — tài liệu API Live Activity, ví dụ và contract test (Gói 9, Prompt 13.4–13.5)

Nhánh `feat/la-docs`. Đã gộp `origin/feat/la-core` (lõi thật `src/core/la-*.ts`); tài liệu và test đối chiếu với hành vi THẬT của `validateActivity`/`validateManifest`.

## Đã làm
- `docs/live-activity-api.md`: tổng quan, bật cổng + cấp token, xác thực, schema đầy đủ (bảng trường/giới hạn lấy từ m9-types và hành vi thật: thứ tự kiểm, khóa lạ bị từ chối, `actions` thiếu quyền bị bỏ rỗng sau khi vẫn kiểm hợp lệ, `priority: high` bị hạ, `tone` mặc định theo kind, không cắt ngầm văn bản), 5 kind kèm JSON, HTTP (curl/PowerShell/Python `urllib`/Node `fetch`), WebSocket, CLI `island` (cờ theo `NOTES/la-cli.md`, trỏ `island help`), `island://`, bảng mã lỗi + cách khắc phục, giới hạn, quyền, privacy, phiên bản và cam kết tương thích, bảo mật, **giới hạn đã biết** (plugin dữ liệu thuần, không chạy mã plugin, chưa cách ly tiến trình).
- `docs/integrations/`: `README.md` (quy tắc chung) + `ci.md`, `downloads.md`, `obs.md`, `home-assistant.md`, `jira.md`, `linear.md`, `custom-scripts.md` (script giao hàng/chuyến bay/tải xuống qua CLI). Đã khớp `NOTES/la-int-{ci,jira,obs}.md` ở `origin/feat/la-int-*` (tên khóa bí mật, provider webhook, cách hiển thị, giới hạn). `ci.md` nêu thẳng: webhook từ internet không tới được `127.0.0.1`.
- `examples/live-activity/`: `push.ps1` (UTF-8 **có BOM**, bắt buộc để Windows PowerShell 5.1 đọc đúng tiếng Việt), `push.sh`, `push.py` (stdlib), `push.mjs`, `ws-client.mjs`, và gói `plugin-build-status/` (`manifest.json`, `README.md`, `simulate.mjs`). Token từ `ISLAND_TOKEN`, cổng `ISLAND_PORT` (mặc định 47841), host cố định `127.0.0.1`; không có token trong repo.
- `tests/la-contract/` (168 test chạy + 14 bỏ qua):
  - `fixtures/valid` (49) và `fixtures/invalid` (66) + `fixtures/FROZEN.json` (SHA-256; đổi fixture = phá vỡ tương thích; ghi lại bằng `node tests/la-contract/freeze.mjs`) chạy qua `validateActivity` thật (`fixtures.contract.test.ts`).
  - `docs.contract.test.ts`: trích mọi khối ```json có chú thích `<!-- contract:valid|invalid:<code>[:<field>]|manifest-valid|manifest-invalid:<code>|ws-client|ws-server -->` rồi chạy qua validator tương ứng; bảng mã lỗi ↔ HTTP, bảng giới hạn, bảng trường (so với interface `LiveActivityInput` trong m9-types.ts), bảng route (so với `LA_ROUTES`), bảng quyền, enum kind/priority/tone/privacy đều so với hợp đồng; quét token (`ail_`+chuỗi dài), host ví dụ, chủ đề bắt buộc. Đã thử đổi tài liệu → test thất bại đúng chỗ.
  - `examples.contract.test.ts`: chạy thật `push.mjs`, `push.py`, `push.ps1` (chỉ Windows), `simulate.mjs` chống máy chủ giả 127.0.0.1:0 và kiểm thứ gửi đi qua `validateActivity`; `push.sh` chạy trên không-Windows (đã thử tay bằng Git Bash, ✅).
  - `http.contract.test.ts`: kịch bản `fetch` tương đương ví dụ curl (401, 400, 404, 405, 413, 422, 429 `rate_limited` + `quota_exceeded`, 403, thu hồi) chạy trên **máy chủ tham chiếu** `ref-server.ts` (dựng từ lõi thật, không phải mã sản phẩm), và trên máy chủ thật nếu có (xem bên dưới).

## Đã chạy thật
- ✅ `npx vitest run tests/la-contract`: 4 tệp, 168 qua, 14 bỏ qua (13 kịch bản máy chủ thật + `push.sh` trên Windows).
- ✅ `push.ps1` chạy thật bằng `powershell.exe` 5.1 vào máy chủ giả: gửi UTF-8 đúng ("từ PowerShell"). Phát hiện: thiếu BOM thì 5.1 không parse được tệp → đã thêm BOM.
- ✅ `push.py` chạy thật bằng Python 3.12 (`-I`) vào máy chủ giả; `push.sh` chạy thật bằng Git Bash + curl.
- ⚠️ Chưa chạy được: máy chủ thật (`src/main/la/server.ts`, la-server đang viết song song), `ws-client.mjs` chỉ kiểm cú pháp + nhánh thiếu token (cần máy chủ WebSocket thật), CLI `island` thật (chưa nằm trong nhánh này; cú pháp theo NOTES/la-cli.md).

## Phát hiện về lõi (la-core) khi viết fixture
- Bản đầu của bộ đo kích thước tính dư vài byte cho mỗi object/mảng lồng nhau nên activity đúng 4096 byte bị `too_large`. Bản la-core mới nhất đã sửa (đo đúng); fixture `edge-size-4096` (đúng 4096 byte) và `size-4097` khóa hành vi này. Không còn vấn đề.
- Không phát hiện sai lệch nào khác giữa m9-types.ts và `validateActivity`/`validateManifest`.

## ⚠️ Chưa xác nhận (tài liệu ghi rõ "sẽ cập nhật theo bản phát hành")
Phụ thuộc la-server (`LA_ROUTES`), hiện tài liệu chỉ cam kết **mã HTTP 2xx = thành công** và thân lỗi chứa `LaError`:
1. Dạng thân phản hồi thành công của `POST`/`DELETE`; dạng `GET /v1/activities` (mảng hay `{activities}`); `GET /v1/health` (có `v`? có đòi token?). CLI giả định `{ok,v}` và mảng hoặc `{activities:[…]}`.
2. Thân lỗi HTTP là `{ "error": { code, message, field?, retryAfterSec? } }` (dạng tham chiếu và dạng CLI chờ) hay phẳng; tài liệu chỉ nói "thân JSON chứa các trường của `LaError`".
3. `GET /v1/activities` và `DELETE` chỉ thao tác trên activity của CHÍNH plugin gọi (suy từ token riêng mỗi plugin).
4. `DELETE` activity không có → `404 not_found`.
5. `disabled` 503 khi nào được dùng (tính năng tắt vs plugin bị tắt) và token đã thu hồi → `401 revoked` (không phải `unauthorized`).
6. WebSocket: thời điểm gửi `ready`, mã đóng khi xác thực hỏng, có hỗ trợ header `Authorization` ở bước bắt tay không, và liệu `revoked` có kèm đóng kết nối.
7. Tên nút/mục trong Cài đặt › Live Activity (do người tích hợp nối).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. Sau khi la-server nối xong: mở `tests/la-contract/http.contract.test.ts`, điền `adaptRealServer()` (khởi động máy chủ thật trên 127.0.0.1 cổng 0 với thư mục dữ liệu tạm, đăng ký plugin có quyền, trả `{ base, makeToken(grants), revoke(token), stop() }`), rồi chạy lại: cùng 13 kịch bản sẽ chạy trên máy chủ thật. Nếu kết quả khác (ví dụ dạng thân lỗi), sửa **tài liệu** mục 6/10 theo thực tế (kịch bản đã chấp nhận cả `{error:{…}}` lẫn dạng phẳng).
2. Cập nhật các mục ⚠️ ở trên trong `docs/live-activity-api.md` (hai hộp "Chưa xác nhận" ở mục 6 và 8) và `docs/integrations/*.md` khi connector được thử với dịch vụ thật.
3. Khi trang Cài đặt Live Activity có thật: đối chiếu tên nút/mục với mục 2 của tài liệu.
4. `package.json`: không cần sửa cho phần này. Thư mục `tests/la-contract/**` được `vitest` (`tests/**/*.test.ts`) tự nhận. Nếu muốn gói `examples/` hoặc `docs/` vào bản phát hành, thêm vào `electron-builder` (tùy chọn; không bắt buộc).
5. Nếu thay đổi `LA_LIMITS`/`LA_ERROR_HTTP`/`LA_ROUTES`/`LA_PERMISSIONS`/`LiveActivityInput`: test tài liệu sẽ thất bại cho tới khi cập nhật `docs/live-activity-api.md` (đúng ý đồ). Với API v1, thay đổi làm hỏng fixture đóng băng là thay đổi phá vỡ tương thích.
6. CLI: bảng cờ trong tài liệu theo NOTES/la-cli.md ở thời điểm viết; nếu CLI đổi cờ, sửa mục 9 (test không quét CLI).

## Giới hạn của phần này
- Test tài liệu kiểm tên/giá trị/ví dụ JSON, không kiểm toàn bộ văn xuôi.
- `ref-server.ts` là bản tham chiếu tối thiểu; không thay thế test E2E của người tích hợp.
- `examples/**/push.sh` chưa được test tự động trên Windows (bash có thể là WSL).
