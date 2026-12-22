# Đề xuất dọn gọn (đã chốt)

Người dùng bảo làm tới khi xong, không hỏi lại, nên điểm dừng chờ duyệt được bỏ. Mọi thay đổi nằm trên nhánh `don-gon`, mỗi nhóm một commit để hoàn tác riêng được.

## Số đo trước (d9bc92c)

24 trang Cài đặt trong 11 nhóm, 22 công tắc tính năng. `typecheck` và `build` đạt. `test:win`: 12403 đạt, 17 bỏ qua, 3 tệp lỗi sẵn (`providers/claude-live`, `qa/fuzz/hook-server`, `qa/fuzz/la-core`).

## Tính năng xóa hẳn

| # | Tính năng | Lý do | Mất gì |
|---|---|---|---|
| 1 | "Trò chơi nhỏ" (module `game`) | Không phải trò chơi: nhật ký chơi, nhắc nghỉ, HUD, tay cầm. Không đúng mục đích island | Cả nhắc uống nước/nghỉ mắt. Nhận diện game cho hồ sơ vẫn giữ |
| 2 | Học tập (`study`) | Mặc định tắt, lạc đề | Môn học, thẻ ghi nhớ. Tệp dữ liệu trên đĩa giữ nguyên |
| 3 | Chip tiến trình (`chips`) | Mặc định tắt, ít dùng | Chip tải xuống/sao chép |
| 4 | Live Activity (`liveactivity`) | Công cụ cho lập trình viên, khoảng 9.700 dòng, cổng mặc định tắt | CLI `island`, plugin, CI/Jira/Linear/OBS/Home Assistant |
| 5 | Âm thanh (`audio`) | Trùng Điều khiển nhanh, `AudioMixer` không được gắn vào đâu | Sóng nhạc theo âm thanh thật (dùng sóng giả) |
| 6 | Gương webcam | Ít dùng, phải cấp quyền camera | Tab gương. Quyền camera bị từ chối hẳn |

Giữ: nhạc, phim, lời bài hát, hồ sơ, hộp thư, lịch, điều khiển, trợ lý, agent, launcher, điều khiển máy, điện thoại.

## Cây Cài đặt sau (8 trang, không chia nhóm)

| Trang | Gồm (trang cũ) |
|---|---|
| Chung | Chung, Sao lưu và đặt lại |
| Giao diện | Giao diện, Island thông minh, Hồ sơ |
| Tính năng | Tính năng; tùy chọn của Công cụ, Giải trí, Điều khiển, Lịch, Điều khiển máy nằm ngay dưới công tắc, chỉ khi đang bật |
| Thông báo | Thông báo & tập trung, Hộp thư, Peeks |
| Trợ lý & Agent | Trợ lý AI, Agent |
| Phím tắt | Phím tắt |
| Riêng tư | Riêng tư & dữ liệu |
| Giới thiệu | Giới thiệu, Cập nhật, Nâng cao, Sức khỏe, Khắc phục sự cố (ba mục sau thu gọn) |

## Dọn chữ và nút

- Một công tắc "Nâng cao" duy nhất (bỏ ở chân thanh bên); bỏ số phiên bản ở chân thanh bên.
- Bỏ dòng "Mặc định: …" khi giá trị chưa đổi.
- Mô tả tối đa một câu, bỏ chi tiết kỹ thuật.
- Ngưỡng CPU/RAM chuyển vào dưới "Hiệu năng máy"; thư mục ghi chú dưới "Ghi chú nhanh"; phiên tập trung dưới "Đồng hồ tập trung".

## Cấu hình cũ

Khóa của tính năng đã xóa được bỏ qua êm khi nạp và nhập cấu hình. Liên kết cũ (`#voice`, `#codex`, `#calendar`…) trỏ sang trang mới. Không xóa dữ liệu người dùng.

## Không đổi

Giá trị mặc định của các tính năng còn lại; thẻ xin quyền, cảnh báo lệnh nguy hiểm, đồng ý trước khi gọi mạng.
