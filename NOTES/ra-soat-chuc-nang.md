# Rà soát chức năng island (2026-12-23)

Phạm vi: các bề mặt của island và module phía sau. Không gồm Cài đặt, trợ lý, điều khiển máy (`src/main/cu`), lưu trữ bảo mật, khởi động, `src/platform` (đưa cửa sổ lên trước).

Mỗi hàng là một nút hoặc một nhóm nút đi chung một đường: bấm → IPC → main → tác dụng thật → phản hồi, kể cả khi lỗi.

Mức kiểm:
- **Chạy thật**: app đã build, dữ liệu tạm, lái qua CDP. Gồm kịch bản `s1-core`, `s3-tools`, `s9-notif`, `s12-first-run` và một lượt mở mọi tab với module đọc máy thật.
- **Test tự động**: có test trong `tests/`, phần đổi trạng thái máy dùng bản giả.
- **Chỉ đọc mã**: chưa chạy, chưa có test riêng cho điều ghi trong hàng.

## Đếm theo loại

| Loại | Số hàng |
|---|---|
| Đúng | 42 |
| Đã sửa: báo xong giả | 1 |
| Đã sửa: không có tác dụng | 5 |
| Đã sửa: kết quả sai | 18 |
| Đã sửa: nuốt lỗi | 3 |
| Còn: báo xong giả | 3 |
| Còn: không có tác dụng | 1 |
| Còn: kết quả sai | 6 |
| Còn: nuốt lỗi | 6 |
| Còn: tàn dư | 3 |
| **Tổng** | **88** |

Mức kiểm: 22 chạy thật, 45 test tự động, 21 chỉ đọc mã.

## Bảng kiểm kê

| Bề mặt | Nút, hành động | Đường đi | Kết luận | Mức kiểm | Ghi chú |
|---|---|---|---|---|---|
| Trang chủ, viên thuốc | Chuyển tab | `open:tab` | Đúng | Chạy thật | 15 tab mở được, không lỗi JS |
| Trang chủ, viên thuốc | Bung/thu, ghim | `island:*` | Đúng | Chỉ đọc mã |  |
| Trang chủ, viên thuốc | Thông báo: nhấp để mở | `openFromClick` | Đúng | Chạy thật | mở island ở danh sách agent |
| Trang chủ, viên thuốc | Chấm đang ghi âm ghi chú (IslandRecDot) | `trạng thái ghi âm` | Còn: tàn dư | Chỉ đọc mã | nút Ghi âm đã bỏ ở 90dc9bd; App.tsx vẫn gắn, use-note-voice.ts và voice-flow.ts không còn nơi bật |
| Trang chủ, viên thuốc | Kênh island:pinned | `gọi → main rỗng` | Còn: tàn dư | Chỉ đọc mã | vô hại |
| Nhạc, lời bài hát | Đọc bài đang phát, ảnh bìa, nguồn | `media.ps1 → state` | Đúng | Chạy thật | chỉ đọc |
| Nhạc, lời bài hát | Phát/dừng, bài trước/sau, tua, trộn, lặp, chọn nguồn | `media:*` | Đúng | Test tự động | không bấm thật (máy đang phát nhạc) |
| Nhạc, lời bài hát | Tiến trình đọc nhạc chết hoặc treo | `tự chạy lại` | Đã sửa: kết quả sai | Test tự động | trước: thẻ nhạc cũ đứng mãi |
| Nhạc, lời bài hát | Lời bài hát: tab, bật/tắt, chỉnh lệch | `lyrics:*` | Đúng | Test tự động | tab chạy thật lúc module tắt; tải lời thật chưa thử |
| Cuộc gọi, micro/camera | Nhận biết đang gọi | `registry mic/webcam` | Đã sửa: kết quả sai | Test tự động | trước: bản ghi sót sau tắt máy đột ngột bị coi là đang gọi; đã đọc registry thật, không có bản ghi treo |
| Cuộc gọi, micro/camera | Giữ Không làm phiền khi gọi | `host.dnd` | Đã sửa: kết quả sai | Test tự động | trước: kết quả về muộn bật lại sau khi tắt module |
| Lịch | Tham gia, bỏ qua, hoãn, không phải họp | `calendar:join/dismiss/snooze/notMeeting` | Đúng | Test tự động |  |
| Lịch | Họp đã lỡ, trùng giờ, đổi múi giờ | `calendar:missed/conflicts/tz` | Đúng | Test tự động |  |
| Lịch | Làm mới | `calendar:refresh` | Đúng | Test tự động | lỗi có báo |
| Lịch | Sau họp: Tạo việc | `calendar:addTask` | Đã sửa: không có tác dụng | Test tự động | trước: không có handler đúng |
| Lịch | Sau họp: lưu ghi chú | `notes:save` | Đúng | Test tự động |  |
| Lịch | Tài khoản mất đăng nhập: vòng tính lại | `modules/calendar.ts` | Đã sửa: kết quả sai | Test tự động | trước: tính lại 4 lần mỗi giây, 1201 lần trong 5 phút |
| Lịch | Ngắt kết nối lúc đang đồng bộ | `syncAccounts` | Đã sửa: kết quả sai | Test tự động | trước: sự kiện của tài khoản đã ngắt hiện lại |
| Lịch | Tab Lịch: báo cần đăng nhập lại, đang offline | `AccountNotes` | Đã sửa: nuốt lỗi | Test tự động | trước: chỉ tab Hôm nay báo |
| Lịch | Google/Outlook: kết nối, đồng bộ | `OAuth` | Đúng | Test tự động | chưa thử tài khoản thật |
| Lịch | Bật thêm một lịch trong lúc đang đồng bộ | `toggleCalendar` | Còn: kết quả sai | Chỉ đọc mã | nhỏ: chờ chu kỳ sau mới hiện |
| Lời nhắc | Gõ câu, xem trước, xác nhận, đặt | `rmd:parse/add` | Đã sửa: kết quả sai | Chạy thật | trước: mất chữ trong nội dung ở vài câu có giờ |
| Lời nhắc | Tới giờ khi đang Không làm phiền | `rmd → thông báo island` | Đã sửa: nuốt lỗi | Chạy thật | trước: mất hẳn; nay bung (30 giây) |
| Lời nhắc | Module Thông báo tắt | `toast Windows` | Đã sửa: nuốt lỗi | Test tự động | trước: chỉ còn tiếng bíp |
| Lời nhắc | Tới giờ khi một agent đang chờ trả lời | `arbiter` | Còn: kết quả sai | Chạy thật | thẻ agent chiếm chỗ chính, lời nhắc chỉ ở hàng phụ trong 30 giây rồi vào Đã nhắc; cần quyết định thứ tự ưu tiên |
| Lời nhắc | Hoãn, hủy | `rmd:snooze/cancel` | Đúng | Test tự động |  |
| Lời nhắc | Nhắc hằng ngày của trợ lý | `modules/schedule.ts` | Đã sửa: kết quả sai | Test tự động | trước: lệch giờ khi đổi giờ mùa hè; ghi trễ hai lần |
| Hộp thư | Đã xử lý, hoãn, vì sao có tin này, tìm, lọc | `inbox:*` | Đúng | Test tự động | tab mở thật |
| Hộp thư | Đánh dấu tất cả đã đọc | `inbox/service.ts` | Đã sửa: kết quả sai | Test tự động | trước: chỉ 500 tin đầu |
| Hộp thư | Chép mã OTP | `inbox:copyCode` | Còn: báo xong giả | Chỉ đọc mã | nhỏ: báo đã chép trước khi ghi clipboard xong |
| Hộp thư | Mở tin, tự kiểm tra, tóm tắt tin đã lỡ | `inbox:open/selfTest/digest` | Đúng | Test tự động |  |
| Thông báo Windows | Danh sách, xóa, bật module | `notif:*` | Đúng | Test tự động | tab lúc tắt chạy thật |
| Thông báo Windows | Mở ứng dụng của thông báo | `notifOpen → explorer` | Còn: báo xong giả | Chỉ đọc mã | trả thành công trước khi biết explorer có mở được |
| Điều khiển nhanh | Đọc Wi-Fi, Bluetooth, sáng, âm lượng, micro | `controls.ps1` | Đúng | Chạy thật | chỉ đọc, khớp trạng thái máy |
| Điều khiển nhanh | Nối Wi-Fi | `worker.ts` | Đã sửa: báo xong giả | Test tự động | trước: báo đã nối ngay khi gửi lệnh |
| Điều khiển nhanh | Lệnh chậm (tiến trình phụ) | `worker.ts` | Đã sửa: kết quả sai | Test tự động | trước: báo hết giờ sai; tiến trình chết được mở lại |
| Điều khiển nhanh | Âm lượng, độ sáng, tắt tiếng, thiết bị ra | `controls:cmd` | Đúng | Test tự động | không đổi trên máy thật |
| Điều khiển nhanh | Bluetooth, điểm phát sóng, máy bay | `controls:cmd` | Đúng | Test tự động | không đổi trên máy thật |
| Điều khiển nhanh | Chụp, quay màn hình | `controls:capture` | Đúng | Test tự động | không bấm thật |
| Công cụ nhanh | Đổi đơn vị, đồng hồ thế giới | `qt:convert/clocks` | Đúng | Chạy thật |  |
| Công cụ nhanh | Hút màu, chụp, mở terminal, mở kho mã, tới lịch | `qt:*` | Đúng | Test tự động | không bấm thật |
| Công cụ nhanh | Thông báo lỗi | `qt:*` | Còn: kết quả sai | Chỉ đọc mã | nhỏ: vài câu chỉ có tiếng Việt |
| Khởi chạy nhanh | Gõ tìm, đổi đơn vị, tính, múi giờ, thư nháp cần xác nhận | `lnc:query/run` | Đúng | Chạy thật |  |
| Khởi chạy nhanh | Tìm tệp trong Desktop/Tài liệu | `launcher-index.ts` | Đã sửa: kết quả sai | Chạy thật | trước: tìm C:\Users\<tên>\Desktop, không thấy tệp khi OneDrive giữ Desktop (đúng máy này) |
| Khởi chạy nhanh | Khoảng ngày giờ, sự kiện | `lnc-parse.ts` | Đã sửa: kết quả sai | Test tự động |  |
| Khởi chạy nhanh | Mở tin hộp thư, mục clipboard thất bại | `lnc:run` | Còn: nuốt lỗi | Chỉ đọc mã | câu báo lỗi rỗng |
| Kệ tệp | Thêm, bỏ, giữ đường dẫn/sao chép | `shf:*` | Đúng | Chạy thật | tệp gốc còn nguyên |
| Kệ tệp | Đổi mục cũ sang bản sao rồi đổi cài đặt kệ | `shelf/store.ts` | Đã sửa: kết quả sai | Test tự động | trước: bản sao vừa tạo bị dọn ngay; tệp gốc không mất |
| Kệ tệp | Gửi sang điện thoại (QR) | `shelf/lan.ts` | Đã sửa: kết quả sai | Test tự động | trước: QR có thể dùng địa chỉ mạng ảo (máy này có vEthernet); chưa quét bằng điện thoại |
| Kệ tệp | Mở thư mục, bỏ, xóa hết khi lỗi | `ShelfTab act()` | Còn: nuốt lỗi | Chỉ đọc mã | tệp phiên khác đang sửa |
| Kệ tệp | Chia sẻ Windows khi lỗi IPC | `ShelfTab shareAll` | Còn: nuốt lỗi | Chỉ đọc mã | tệp phiên khác đang sửa |
| Clipboard | Chép, ghim, xóa, xóa hết, tìm | `clip:*` | Đúng | Test tự động |  |
| Clipboard | Dán thuần | `clip:pastePlain` | Còn: không có tác dụng | Chỉ đọc mã | setClipPasteSender không được gọi ở đâu: chỉ chép, không bao giờ dán |
| Clipboard | Phản hồi sau khi bấm | `ClipPanel` | Còn: nuốt lỗi | Chỉ đọc mã | câu báo chỉ dành cho trình đọc màn hình, mắt thường không thấy gì, kể cả khi lỗi |
| Ghi chú | Lưu, tìm, xem, xóa | `note:*` | Đúng | Chạy thật | bấm trên giao diện thật |
| Ghi chú | Ghi âm ghi chú | `note:voice*` | Đã sửa: không có tác dụng | Test tự động | thêm kênh voiceChunk bị thiếu; giao diện ghi âm đã gỡ nên là đường chết, nên xóa hẳn |
| Ghi chú | Thư mục mặc định | `~/Documents/AgentIsland-Notes` | Còn: kết quả sai | Chỉ đọc mã | không theo Tài liệu của OneDrive; không tự đổi vì sẽ làm khuất ghi chú đang có |
| Việc cần làm | Thêm nhanh, đánh dấu xong | `task:*` | Đúng | Chạy thật |  |
| Việc cần làm | Sửa, xóa, hạn, đồng bộ nguồn | `task:*` | Đúng | Test tự động |  |
| Việc cần làm | Lưu thất bại | `TasksPanel` | Còn: kết quả sai | Chỉ đọc mã | nhỏ: báo đã đầy thay vì lỗi lưu |
| Việc cần làm | Nhóm theo ngày qua nửa đêm | `TasksPanel` | Còn: kết quả sai | Chỉ đọc mã | nhỏ: chỉ tính lại khi tải lại |
| Tập trung | Bắt đầu, dừng, thống kê | `focus:*` | Đúng | Chạy thật |  |
| Tập trung | Module Pomodoro tắt mà vẫn bắt đầu | `modules/pomodoro.ts` | Còn: báo xong giả | Chỉ đọc mã | trả thành công, đồng hồ chạy nhưng không hiện, không chuông; tệp phiên khác đang sửa |
| Tập trung | Nút Pomodoro ở tab Công cụ khi lỗi | `ToolsTab` | Còn: nuốt lỗi | Chỉ đọc mã | tệp phiên khác đang sửa |
| Hệ thống, nguồn | CPU, RAM, ổ đĩa, pin | `modules/system.ts` | Đã sửa: kết quả sai | Chạy thật | trước: một lần đọc pin lỗi làm dừng cả module |
| Hệ thống, nguồn | Tắt cảnh báo 1 giờ, bật lại | `system:snooze` | Đúng | Chỉ đọc mã | lỗi thì nút giữ nguyên, không có câu báo |
| Hệ thống, nguồn | Phát hiện toàn màn hình, thông báo nhỏ (peeks) | `fullscreen-watch, peeks` | Đã sửa: kết quả sai | Test tự động | trước: tiến trình phụ chết là thôi |
| Hồ sơ ngữ cảnh | Đặt tạm, bỏ, xoay vòng, sai hồ sơ | `profile:*` | Đúng | Chạy thật | đặt rồi bỏ Tập trung chạy thật |
| Hồ sơ ngữ cảnh | Thẻ sau phiên | `profile:aftercare` | Đúng | Test tự động |  |
| Cập nhật | Kiểm tra, tải, cài, nhắc sau | `updater.ts` | Đúng | Test tự động | chưa cài thật; khóa công khai chưa cấu hình (đã biết) |
| Khay hệ thống | Bật lại thông báo | `app/tray.ts` | Đã sửa: không có tác dụng | Test tự động | trước: vô tác dụng khi tập trung/cuộc gọi giữ Không làm phiền |
| Khay hệ thống | Tạm tắt 30 phút, 1 giờ | `snooze` | Đã sửa: kết quả sai | Test tự động | trước: nhãn cũ có thể làm ngược ý |
| Khay hệ thống | Bung/thu, Trợ lý, Cài đặt, Thoát | `menu` | Đúng | Chỉ đọc mã |  |
| Phím tắt toàn cục | Đăng ký, trùng phím, tắt theo module | `hotkeys.ts` | Đúng | Test tự động | không gõ phím thật |
| Phím tắt toàn cục | Nhảy tới phiên cần tôi | `jumpToNextNeeds` | Đúng | Test tự động | việc mở cửa sổ do người khác kiểm |
| Bóng tròn (orb) | Bấm, rê, kéo thả, chuột phải | `orb:*` | Đúng | Test tự động | không kéo bằng chuột thật |
| Làm quen | Các bước, bỏ qua, xong | `onb:*` | Đúng | Chạy thật | kịch bản s12-first-run |
| Ghép điện thoại | Tạo mã, hủy, đổi tên, thu hồi, nhật ký | `pair:*` | Đúng | Test tự động | chưa ghép điện thoại thật |
| Bảng agent | Phiên, trạng thái, gộp agent phụ | `hook → store` | Đúng | Chạy thật |  |
| Bảng agent | Cho phép, từ chối một thẻ | `perm:decide` | Đúng | Chạy thật |  |
| Bảng agent | Cho phép/từ chối hàng loạt | `perm:decideBatch` | Đã sửa: không có tác dụng | Chạy thật | trước: preload chặn; nay cả hai hook nhận allow |
| Bảng agent | Quy tắc luôn cho phép, nhật ký | `perm:rule*/log` | Đúng | Chạy thật |  |
| Bảng agent | Xuất nhật ký | `perm:logExport` | Đã sửa: kết quả sai | Test tự động | trước: trước 7 giờ sáng tên tệp mang ngày hôm trước |
| Bảng agent | Giao việc cho agent | `launch.ts` | Đã sửa: kết quả sai | Test tự động | trước: câu có dấu nháy bị cắt hoặc thành đối số khác; thử bằng PowerShell thật với agent giả |
| Bảng agent | Ghim, đổi tên, ẩn, nhắc lại, tìm, xếp | `agentx:*` | Đúng | Test tự động |  |
| Bảng agent | Đổi kiểu xem khi lỗi | `AgentsTab setView` | Còn: nuốt lỗi | Chỉ đọc mã | tệp phiên khác đang sửa |
| Bảng agent | Biểu tượng ứng dụng | `app:icons` | Đã sửa: không có tác dụng | Chạy thật | trước: preload chặn |
| Bảng agent | SessionToolbarView, AgentRow, SessionGroups | `SessionList.tsx` | Còn: tàn dư | Chỉ đọc mã | không còn nơi dùng |

## Hợp đồng IPC

`tests/rails/ipc-contract.test.ts` đăng ký handler thật trên Electron giả rồi so với mọi lời gọi quét được trong renderer: kênh phải có handler, kênh thô phải được preload cho qua, preload không giữ kênh chết, sự kiện renderer nghe phải có nơi gửi.

## Kịch bản E2E đã lỗi thời

`s9-notif` hỏng 2/31 ở mục (ix), hai lần chạy như nhau. Kịch bản nhấp thông báo để dọn, mà nhấp nay mở island, nên lúc hỏi tiếp island đang bung và hiện dòng "Cần bạn" thay cho thông báo. Khi island đang thu, thông báo có nút Mở terminal hiện đúng (đã chạy riêng). Cần sửa kịch bản, chưa sửa.

## Tàn dư

- Live activity, game, chip, học tập, hiệu ứng âm thanh: không còn nút hay module nào trên island. `live-look.css`, `live-motion.ts`, `Chips.tsx`, `game-library.ts` nghe giống tàn dư nhưng vẫn đang được dùng.
- `priv-data.ts` còn mục `study.json`, `game.json`: cố ý, để xuất và xóa dữ liệu cũ.
- Kênh có handler nhưng không thấy nơi gọi trong renderer: `calendar:upcoming`, `lnc:status`, `media:sessions`, `peeks:status`, `shf:stats`, `smart:input`. Kiểm lại trước khi xóa.

## Ngoài phạm vi, thấy khi đọc

- `features/cfg.ts` và `core/health-diag.ts` cũng đặt ngày UTC vào tên tệp (sai ngày trước 7 giờ sáng).
- `app/actions.ts` (trợ lý) báo đã hẹn giờ kể cả khi module Tập trung tắt.

## Cần thử tay

Âm lượng, độ sáng, nối Wi-Fi, Bluetooth, điểm phát sóng, chế độ máy bay, chụp và quay màn hình, hút màu, nút điều khiển nhạc, bảng Chia sẻ Windows, quét QR kệ, ghép điện thoại, tài khoản Google/Microsoft thật, cài bản cập nhật, phím tắt toàn cục, kéo bóng tròn, menu khay.
