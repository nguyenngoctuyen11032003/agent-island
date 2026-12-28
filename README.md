# Agent Island

*Tiếng Việt · [English](README.en.md)*

Một "Dynamic Island" nhỏ ở giữa mép trên màn hình Windows. Island cho bạn biết các agent **Claude Code** (CLI, tiện ích VS Code, app Claude) và **Codex** đang làm gì: bao nhiêu agent, project nào, đang chạy, đang chờ bạn duyệt, đã xong hay im lặng bất thường. Bạn duyệt quyền ngay trên island. Island còn có trợ lý chat qua Claude CLI hoặc Codex CLI và các tiện ích: lịch họp, điều khiển nhanh, thông báo, nhạc có lời, giọng nói, ghi chú, hẹn giờ, kệ tệp, launcher.

| Thu gọn: viên thuốc báo trạng thái | Bung ra: danh sách agent và dock | Xin quyền ngay trên island |
|---|---|---|
| ![Viên thuốc: một agent đang chạy, một agent đã xong, một tin trong hộp thư](docs/visual-baseline/vi/pill-busy@1x.png) | ![Island bung ra: hai agent, các tab ở dock](docs/visual-baseline/vi/expanded-home@1x.png) | ![Thẻ xin quyền chạy lệnh npm test với bốn nút](docs/visual-baseline/vi/notice-perm@1x.png) |

*Ảnh trên là ảnh chuẩn của bộ kiểm thử hồi quy hình ảnh, dựng từ dữ liệu mẫu, không phải phiên thật của ai.*

- **Không làm phiền agent:** tắt Agent Island thì Claude và Codex vẫn chạy bình thường. Hook luôn thoát mã 0, không in gì, và ghi dự phòng vào spool khi app tắt.
- **Module độc lập:** mỗi tính năng bật/tắt riêng ở Cài đặt › Tính năng. Module lỗi tự tắt và hiện ⚠, module khác vẫn chạy. Các module mới (Lịch, Điều khiển, Peeks, Thông báo, Lời bài hát, Cập nhật, Codex) **mặc định tắt**.
- **Riêng tư:** không telemetry; dữ liệu nằm trên máy bạn ([tóm tắt bên dưới](#riêng-tư-trong-một-phút)).

## Yêu cầu

- Windows 10/11 (đã kiểm chứng trên Windows 11). Có mã cho macOS nhưng **chưa kiểm chứng** và chưa có bản `.dmg`.
- Claude Code và/hoặc Codex CLI nếu bạn muốn theo dõi chúng hoặc dùng làm trợ lý (đã thử với Claude Code 2.1.347–2.1.348 và Codex CLI 0.166.0).
- Hook của agent là script Node.js (**Node.js** bản 22 trở lên là bản được kiểm thử). Riêng Claude Code và Codex trên Windows **không cần Node.js**: khi không có, app cài hook chạy bằng Windows PowerShell 5.1 có sẵn (chậm hơn: mỗi lần hook mất khoảng một giây để PowerShell khởi động). Hook Gemini, Cursor, Copilot và hook từ xa (WSL/SSH/container) vẫn cần Node.js.

## Cài đặt

> **Tình trạng:** chưa có bản phát hành nào được đăng trên trang Releases. Khi có, bạn sẽ thấy `Agent-Island-Setup-X.Y.Z.exe` ở đó. Trong lúc chờ, bạn có thể chạy từ mã nguồn: xem [`docs/development.md`](docs/development.md).

1. Tải `Agent-Island-Setup-X.Y.Z.exe` từ [GitHub Releases](https://github.com/nguyenngoctuyen11032003/agent-island/releases) của kho này (chỉ tải từ đây).
2. So SHA-256 với dòng ghi ở cuối ghi chú phát hành: `Get-FileHash .\Agent-Island-Setup-X.Y.Z.exe -Algorithm SHA256` trong PowerShell, kết quả phải trùng từng ký tự. Hướng dẫn đầy đủ: [`docs/releases/PROCESS.md`](docs/releases/PROCESS.md#kiểm-tra-bản-tải-về-dành-cho-người-dùng-cuối).
3. Chạy trình cài. Trình cài chạy theo từng người dùng (không cần quyền quản trị) và cho chọn thư mục cài.
4. Bản này **chưa ký số** nên Windows SmartScreen có thể cảnh báo "Windows protected your PC": chọn **Thông tin thêm** (More info) › **Vẫn chạy** (Run anyway) sau khi đã so SHA-256. Chính sách ký khi có chứng chỉ: [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md).
5. Mở Agent Island (biểu tượng ở khay hệ thống, island hiện ở giữa mép trên màn hình). Lần đầu app chạy phần hướng dẫn làm quen 5 bước.

<!-- THÊM SAU KHI ĐƯỢC SIGNPATH FOUNDATION DUYỆT và bản phát hành đầu tiên được ký thật (đừng bỏ chú thích trước đó, vì sẽ thành khẳng định sai):

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

-->

### Kết nối Claude Code và Codex

1. Mở **Cài đặt › Trợ lý & Agent**, chọn **Claude Code** hoặc **Codex** và bấm **Cài**. Việc này thêm hook của Agent Island vào cấu hình của agent, có sao lưu và không ghi đè hook của bạn.
2. Khởi động lại phiên Claude đang mở để nhận hook. Với Codex, mở Codex, gõ `/hooks` và tin cậy các hook của Agent Island (một lần).
3. Muốn duyệt quyền ngay trên island: bật "Allow / Deny ngay trên island" ở **Cài đặt › Trợ lý & Agent** (mặc định tắt; khi tắt, quyền vẫn được hỏi ở terminal).

Chi tiết và cách cài bằng dòng lệnh: [`docs/user-guide.md`](docs/user-guide.md#kết-nối-agent).

## Cập nhật

Kiểm tra cập nhật **chỉ chạy khi bạn bật** module Cập nhật (mặc định tắt) hoặc bấm "Kiểm tra ngay" ở **Cài đặt › Giới thiệu › Cập nhật**. Tải và cài chỉ xảy ra khi bạn bấm; trước khi chạy trình cài, app kiểm SHA-256 của tệp (và chữ ký Ed25519 khi bản phát hành có khóa công khai). Cách này chưa được thử qua hai bản phát hành thật. Bạn cũng có thể tự tải trình cài mới ở trang Releases và chạy đè lên bản cũ.

## Gỡ cài đặt

1. Mở **Cài đặt Windows › Ứng dụng** (Apps), tìm **Agent Island** và chọn Gỡ cài đặt.
2. Trình gỡ hỏi hai câu, cả hai mặc định là **Không**:
   - gỡ hook của Agent Island khỏi Claude Code (`~/.claude/settings.json`) và Codex (`~/.codex/hooks.json`) — chỉ gỡ đúng mục của Agent Island, có sao lưu;
   - xóa dữ liệu của Agent Island (`~/.agent-island`: cài đặt, lịch sử, nhật ký).
3. Chọn **Có** ở cả hai nếu bạn muốn gỡ sạch. Nếu đã chọn Không, bạn vẫn xóa tay được: gỡ hook ở Cài đặt › Trợ lý & Agent rồi xóa thư mục `~/.agent-island`.

## Dùng nhanh

- **Thu gọn:** viên thuốc có chấm màu và số agent theo trạng thái. Khi có agent **chờ bạn** hoặc **xong**, island tự hiện.
- **Bung:** rê chuột lên island (hoặc bấm, tùy cài đặt) để xem danh sách, bấm một dòng để xem timeline của phiên. **Esc** thu island lại; **chuột phải** mở menu nhanh.
- **Phím tắt mặc định:** Ctrl+Alt+K bung/thu island · Ctrl+Alt+G mở trợ lý · Ctrl+Alt+W nói để ra lệnh · Ctrl+Alt+Space tìm nhanh. Đổi ở **Cài đặt › Phím tắt**.
- **Tìm mọi cài đặt:** ô tìm ở đầu cửa sổ Cài đặt, gõ không dấu cũng được.

Đầy đủ (trạng thái phiên, không bỏ lỡ tin, trợ lý, cửa sổ Cài đặt, dữ liệu trên máy): [`docs/user-guide.md`](docs/user-guide.md).

## Hỏi nhanh

**Island không hiện hoặc không thấy phiên nào?** Vào **Cài đặt › Giới thiệu › Nâng cao › Khắc phục sự cố** và bấm **Kiểm tra tất cả**: app dò thật trên máy bạn rồi nói điều tìm thấy và cách sửa (thông báo không hiện, hook không hoạt động, island sai màn hình, trùng phím tắt, game/toàn màn hình chặn island). Cùng nội dung ở [`docs/troubleshooting.md`](docs/troubleshooting.md).

**Tắt Agent Island thì Claude/Codex có bị ảnh hưởng không?** Không. Hook luôn thoát mã 0 và không in gì; khi app tắt, sự kiện được ghi vào `~/.agent-island/spool.ndjson` và đọc lại ở lần mở sau.

**Duyệt quyền trên island không thấy gì?** Cần cài hook có quyền (nút Cài ở Cài đặt › Trợ lý & Agent) **và** bật "Allow / Deny ngay trên island". Island chỉ nhận yêu cầu khi Claude thật sự hỏi: ở chế độ quyền auto/bypass, với `claude -p`, hoặc khi Claude tự cho phép một thao tác thì không có gì để duyệt.

**Windows SmartScreen cảnh báo khi cài?** Bản hiện chưa ký số. Cảnh báo này không có nghĩa tệp bị nhiễm; hãy so SHA-256 rồi chọn "Thông tin thêm › Vẫn chạy" (xem [Cài đặt](#cài-đặt)).

**App tốn bao nhiêu tài nguyên?** Đo trên bản chính (xem [`docs/features.md`](docs/features.md#hạn-chế-đã-biết)): khoảng 304 MB bộ nhớ riêng với cài đặt mặc định, 432–535 MB khi bật tất cả module; CPU khi có một agent đang chạy khoảng 3–4% một lõi. Tắt module không dùng để giảm.

**Dùng được trên macOS không?** Có mã nhưng chưa kiểm chứng, chưa có bản `.dmg`.

**Tính năng nào đã được thử thật?** [`docs/features.md`](docs/features.md) ghi ✅ chỉ khi đã chạy thật trên Windows 11, còn lại là ⚠️ kèm lý do.

## Riêng tư trong một phút

- **Không telemetry.** Máy chủ nội bộ chỉ nghe `127.0.0.1`, bắt buộc token và từ chối request có `Origin`.
- Bí mật (khóa `sk-…`, `Bearer`, `KEY=`, mật khẩu…) được che trước khi hiển thị, lưu hay ghi log. Prompt và lệnh chỉ lưu tối đa 80 ký tự, tắt hẳn được.
- App **chỉ ra mạng khi bạn bật hoặc bấm một việc cụ thể**: hỏi trợ lý (qua CLI đã đăng nhập của bạn), lịch iCal bạn dán, lời bài hát (khi bạn đồng ý), kiểm tra cập nhật, tải mô hình giọng nói lần đầu. Giọng nói được nhận dạng **trên máy**.
- Toàn bộ dữ liệu nằm ở `~/.agent-island/`. Bảng đầy đủ từng kết nối: [`docs/user-guide.md`](docs/user-guide.md#riêng-tư-và-kết-nối-mạng); chính sách song ngữ: [`docs/privacy.md`](docs/privacy.md).

## Bảo mật

- Báo lỗ hổng **riêng tư** theo [`SECURITY.md`](SECURITY.md) (đừng mở issue công khai).
- Mô hình đe dọa ghép đôi điện thoại: [`docs/pairing-threat-model.md`](docs/pairing-threat-model.md).
- Bản phát hành đi kèm SHA-256 (`SHA256SUMS`) và SBOM CycloneDX; cách tự kiểm SHA-256, chữ ký Ed25519 và xử lý cảnh báo SmartScreen: [`docs/releases/PROCESS.md`](docs/releases/PROCESS.md#kiểm-tra-bản-tải-về-dành-cho-người-dùng-cuối).
- Trình cài hiện **chưa ký số** (Authenticode). App đóng gói bật Electron Fuses (tắt `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `--inspect`; chỉ nạp mã từ `app.asar`).

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [`docs/user-guide.md`](docs/user-guide.md) | Hướng dẫn sử dụng đầy đủ |
| [`docs/troubleshooting.md`](docs/troubleshooting.md) | Khắc phục sự cố (cùng nội dung với trang trong app) |
| [`docs/features.md`](docs/features.md) | Bảng tính năng và trạng thái kiểm chứng, so với Quiera Island, hạn chế |
| [`docs/privacy.md`](docs/privacy.md) | Chính sách riêng tư (vi/en) |
| [`CHANGELOG.md`](CHANGELOG.md) | Lịch sử thay đổi |
| [`docs/development.md`](docs/development.md) | Chạy từ mã nguồn, kiến trúc ngắn, phát hành |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Đóng góp, quy tắc, kiểm thử |

## Giấy phép

**GPL-3.0-or-later** (xem `LICENSE`, `THIRD_PARTY_NOTICES.md`). Giao diện và ý tưởng tham khảo [Quiera Island](https://github.com/quierapro/quiera-island) (GPL-3.0), viết lại bằng TypeScript, không chép mã.
