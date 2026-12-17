# Báo cáo M9 — Live Activity API và plugin

Gói 9 (Prompt mục 13). Cổng mặc định TẮT: không nghe cổng nào, không connector nào chạy, không timer. Chỉ nghe `127.0.0.1`. Plugin là **plugin dữ liệu thuần**: island không chạy mã của plugin (chưa có cách ly tiến trình thật, xem Giới hạn).

Cách làm: hợp đồng nền (#105) → 6 agent song song (core, ui, cli, 3 nhóm tích hợp) → 2 agent giai đoạn 2 sau khi lõi sẵn (server, docs) → gộp trên `feat/la-wire` → nối main + giao diện → test → build → E2E cô lập.

## Đã làm
- **Lõi (`src/core/la-*.ts`)**: kiểm schema cố định (khóa lạ bị từ chối, giới hạn 4 KB/activity, `expiresIn` bắt buộc ≤ 24 giờ), bộ lọc SVG theo danh sách cho phép, giới hạn tần suất, kho activity có quota/hết hạn/thu hồi tức thời, token (chỉ lưu băm), manifest, đường `island://`, ánh xạ sang trọng tài, che nội dung riêng tư.
- **Máy chủ cục bộ (`src/main/la/`)**: HTTP + WebSocket tự viết (RFC 6455, không thêm phụ thuộc), xác thực Bearer, chặn `Origin`/`Host` lạ (chống DNS rebinding), trần thân 16 KB (webhook 64 KB), 429 kèm `Retry-After`, registry plugin (`la-plugins.json`, ghi nguyên tử), bí mật connector mã hóa bằng safeStorage, supervisor connector (tối đa 3 lần khởi động lại rồi tắt + lý do), `island://` chỉ mở màn hình.
- **CLI `island`** (`push|remove|list|ping|login`): host cố định `127.0.0.1`, token từ biến môi trường hoặc tệp cấu hình, từ chối `--token` trên dòng lệnh, mã thoát 0–4.
- **Giao diện**: tab "Live" (5 loại activity, nút hành động, che riêng tư khi chia sẻ màn hình), thanh tiến độ trên viên thuốc, trang Cài đặt › Live Activity (cổng, plugin với token hiện một lần, thu hồi/xoay token, nhập manifest có duyệt quyền, danh sách tích hợp).
- **6 tích hợp mẫu** (connector nội bộ, mặc định tắt, chỉ đọc): CI (webhook GitHub/GitLab có kiểm HMAC/token), tải xuống (theo dõi thư mục), OBS (obs-websocket v5), Home Assistant, Jira, Linear.
- **Tài liệu**: `docs/live-activity-api.md` (schema, bảng mã lỗi, ví dụ curl/PowerShell/Python/Node), `docs/integrations/*`, `examples/live-activity/` (kèm gói plugin mẫu), test hợp đồng đóng băng (49 fixture hợp lệ, 66 không hợp lệ) chạy cả trên máy chủ thật.

## Số đo
| | Trước | Sau |
|---|---|---|
| Vitest | 395 file / ~7134 | 441 file / 8041 (8030 đạt, 11 bỏ qua cần phần cứng/nền tảng) |
| POST → renderer nhận activity (E2E thật, 12 lần) | — | trung vị 2–4 ms, tối đa 4–7 ms (mục tiêu < 200 ms) |
| `island push` (CLI thật, gồm khởi động Node) | — | 64–74 ms |
| Thu hồi plugin → activity biến mất | — | 5 ms |
| Fuzz lõi | — | ~27 000 đầu vào, 0 lỗi ném |
| Fuzz máy chủ | — | 2000 request biến dị + 300 phiên socket thô + 40 kết nối WS: không sập, không 500, không rò token |
| Ảnh chuẩn hồi quy hình ảnh | 120 | 124 (5,31 MB trong git; chỉ ảnh Cài đặt lệch vì thêm trang mới) |
| typecheck / build | sạch | sạch |

## Kiểm chứng
| | Việc | Bằng chứng |
|---|---|---|
| ✅ | Đẩy hợp lệ → hiện trong snapshot, tab Live, danh sách GET | E2E cô lập 46/46 + ảnh chụp |
| ✅ | Không token / token sai / token trong URL → 401; Origin lạ, Host lạ → 403 | E2E |
| ✅ | JSON hỏng 400, sai schema 422, thiếu `expiresIn` 422, SVG độc 422, thân quá lớn 413, dồn dập 429 + `Retry-After`, quota ≤ 5 | E2E |
| ✅ | WebSocket: auth, push/ack, nút hành động chuyển về plugin, `revoked` khi thu hồi | E2E |
| ✅ | Thu hồi plugin: activity biến mất ngay, token chết, tệp plugin chỉ giữ băm | E2E |
| ✅ | Connector `downloads` chạy thật với tệp `.crdownload` trong thư mục tạm | E2E |
| ✅ | CLI `island` thật: push/list/ping, mã 2 khi cổng đóng, không in token | E2E |
| ✅ | Bí mật connector lưu mã hóa, không có bản rõ trên đĩa | E2E |
| ✅ | Trang Cài đặt › Live Activity hiển thị đủ cổng + plugin + tích hợp | E2E + ảnh chụp |
| ✅ | Hợp đồng tài liệu khớp máy chủ thật (đã sửa tài liệu: DELETE idempotent, Content-Type bắt buộc) | `tests/la-contract` 181 đạt |
| ⚠️ | OBS, Home Assistant, Jira, Linear, GitHub/GitLab webhook với dịch vụ THẬT | chỉ thử bằng máy chủ/WebSocket giả; cần token riêng của bạn |
| ⚠️ | Đăng ký `island://` với Windows (ghi HKCU) | chỉ thử với `app` giả; E2E cố ý không ghi registry |
| ⚠️ | Tải xuống thật bằng Chrome/Firefox/Edge | chỉ thử tệp giả `.crdownload` |
| ⚠️ | Viên thuốc vẽ thanh tiến độ khi có activity `progress` | có test markup, chưa có ảnh chụp riêng |
| ❌ | Cách ly tiến trình cho plugin chạy mã | không làm: chỉ plugin dữ liệu thuần |

## Giới hạn nền tảng và thiết kế
- **Plugin dữ liệu thuần**: island không chạy mã plugin; `manifest.json` chỉ khai tên/quyền để cấp token. Muốn chạy mã trong island cần utility process có cách ly thật, chưa làm.
- Quyền `network` trong manifest chỉ ghi nhận/hiển thị (plugin tự chạy ngoài island nên island không chặn được mạng của nó).
- Webhook GitHub/GitLab từ internet **không tới được** `127.0.0.1`: dùng runner tự lưu trữ gọi `island push`/curl hoặc bộ chuyển tiếp cục bộ của bạn.
- Trọng tài chỉ hiện hai chip khác module; mọi activity Live cùng module `liveactivity` nên một cái lên viên thuốc, phần còn lại vào chấm số và tab Live.
- OBS chưa chạy → thử kết nối lại lùi dần (5 s → 60 s): điểm "poll rảnh" duy nhất của connector khi bạn bật OBS.
- Id tab là `liveact` (không dùng `live` vì đã là hội thoại trực tiếp của trợ lý).
- `island://` bị bỏ qua nếu bạn chưa bật đăng ký (mặc định tắt).

## Rủi ro / chưa nối
- Shim `island.cmd` cạnh exe + thêm vào PATH khi cài (CLI trong `app.asar` cần `ELECTRON_RUN_AS_NODE=1 "Agent Island.exe" …\island.js`), cấu hình `protocols` của electron-builder: chưa làm; mới thêm `bin.island` vào `package.json`.
- Trang Cài đặt nên gợi ý `island login --port <cổng>` sau khi tạo token (CLI đã có lệnh `login`).
- Nút "Sao chép token" dùng clipboard: nếu bạn bật lịch sử clipboard của island, token có thể vào lịch sử (UI đã cảnh báo, chưa chặn được).
- Chuỗi hiển thị do connector sinh ra (ví dụ "Đang ghi hình", "Đã tải xong") là tiếng Việt cố định, chưa theo ngôn ngữ giao diện.
- HA chưa gửi ping/pong nên kết nối "nửa mở" chưa tự phát hiện; Jira chỉ hỗ trợ Cloud (`/search/jql`), chỉ lấy trang đầu 20 việc.
- Hạn mức Jira/Linear: token Atlassian có phạm vi có thể cần `https://api.atlassian.com/ex/jira/<cloudId>` (chưa thử).
- Chưa có ảnh hồi quy riêng cho tab Live (cần cảnh có activity đẩy vào) và viên thuốc có tiến độ.

## Việc cần bạn làm
1. Chọn **2–3 tích hợp bạn thật sự dùng** để thử với dịch vụ thật trước (Prompt 13.6), và cấp **token riêng quyền tối thiểu chỉ đọc** nhập thẳng trong Cài đặt (không gửi vào repo hay chat).
2. Bật Cài đặt › Live Activity, tạo một plugin thử, rồi chạy `island login` và `island push --title "Thử" --progress 0.4 --expires 120` từ terminal (cần `node dist/main/cli/island.js` cho tới khi có shim).
3. Thử tay đăng ký `island://` (công tắc trong Cài đặt) rồi mở `island://open/calendar` từ trình duyệt/Win+R.
4. Thử tải một tệp thật bằng trình duyệt với connector "Tải xuống" bật.
5. Cho biết có muốn làm tiếp cách ly plugin chạy mã (utility process) hay giữ "chỉ dữ liệu thuần".

## Gói tiếp theo
Gói 10 (bảo mật, riêng tư, cập nhật tự động, ký mã — cần khóa Ed25519 do bạn tạo), Gói 11 kiểm thử, Gói 12 đóng gói; cùng các việc tồn ở mục "Rủi ro / chưa nối".
