# Báo cáo dọn gọn (nhánh `don-gon`, chưa push, chưa merge, chưa cài)

## Trước và sau

| | Trước | Sau |
|---|---|---|
| Trang Cài đặt | 24 trang, 11 nhóm | 8 trang, không nhóm |
| Công tắc tính năng | 22 | 17 |
| Mã trong `src` + `tests` | | bớt khoảng 31.000 dòng (ròng) |

Số hàng cài đặt chưa đo.

## Đã xóa

Trò chơi nhỏ (thực chất là đo giờ chơi, nhắc nghỉ, HUD, tay cầm), Học tập, chip tiến trình, Live Activity (CLI `island` và các tích hợp), module Âm thanh, gương webcam. Cấu hình cũ vẫn nạp được (`tests/cfg/removed-features.test.ts`); tệp dữ liệu trên đĩa giữ nguyên.

## Đã gộp và dọn

8 trang: Chung, Giao diện, Tính năng, Thông báo, Trợ lý & Agent, Phím tắt, Riêng tư, Giới thiệu. Tùy chọn của tính năng nằm dưới công tắc; mục kỹ thuật thu gọn trong Giới thiệu › Nâng cao. Bỏ công tắc và nhãn trùng, mô tả thừa. Bỏ cả bảng "Trạng thái phím tắt" (mất nút "Thử" và gợi ý tổ hợp; lỗi vẫn hiện ở từng ô).

Ảnh sau khi sửa: `docs/visual-baseline/{vi,en}/settings-01..08`. Ảnh trước: các tệp cùng thư mục ở commit d9bc92c.

## Lệnh đã chạy

| Lệnh | Kết quả |
|---|---|
| typecheck, build, gate:core, scan:secrets, check:packaging | đạt |
| test:win (lần cuối) | 2 tệp lỗi: `providers/claude-live` (chạy riêng đạt 16/16), `qa/fuzz/hook-server` (đã lỗi từ trước khi sửa) |
| e2e | 528/530; 2 lỗi do kịch bản còn tìm trang "Công cụ", sửa xong chạy lại s3 đạt 48/48. s8 và s12-hover bỏ qua |
| layout:island | 0 lỗi |
| layout/pages (onboarding) | **không đạt**: bước 3 báo chồng chữ; thay lại CSS cũ vẫn ra cùng số lỗi ở vi/tối/100%; nhìn ảnh không thấy chồng |
| visual | chỉ phần Cài đặt chụp lại được; phần island dừng ở "Hết giờ đợi: về trang chủ" (lỗi đã ghi nhận trước đó), nên ảnh chuẩn island chưa kiểm |

## Chưa kiểm

- Mở app thật bằng chuột và phím, màn hình 125%, chỉ dùng bàn phím.
- Chế độ sáng mới xem qua harness, chưa xem hết từng ảnh.
- Không lập bảng kiểm kê từng hàng như mục 2 của prompt; đề xuất ở mức trang và tính năng (`de-xuat.md`).

## Còn lại

- Trang Trợ lý & Agent, Giao diện, Riêng tư vẫn dài.
- Worktree `ux-toan-dien` và `agent-tl` của phiên khác có thể đụng cùng tệp; khi gộp sẽ có xung đột.
