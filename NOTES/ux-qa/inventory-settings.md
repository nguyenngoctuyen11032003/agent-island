# Kiểm kê bề mặt: Cài đặt, Onboarding, Launcher, khay, điện thoại

Kết quả: "đọc mã" = đã đọc đường đi chính; "một phần" = đọc một phần hoặc chỉ grep; "chưa" = chưa đọc. Không mục nào được chạy trên app.

## Cửa sổ Cài đặt
| Khu vực | Cần thử | Đọc | Phát hiện |
|---|---|---|---|
| Khung: thanh bên, tiêu đề, đặt lại mục, thông báo | hẹp dưới 820 px, chữ 200% | đọc mã (CSS một phần) | SET-07 |
| Tìm kiếm, Ctrl+F, nhảy tới hàng/mục | tô sáng, `#voice`, `#codex` | đọc mã | SET-05, SET-06 |
| Chung (ngôn ngữ, màn hình, tab, phím tắt) | rút màn hình | đọc mã | SET-11, SET-18 |
| Tính năng | gạt nhanh nhiều công tắc | đọc mã | SET-01 |
| Agent (chung, Claude hook, Codex, quyền, nhật ký) | cài/gỡ hook, ngôn ngữ EN | đọc mã | SET-09 |
| Giao diện, vị trí | cỡ chữ, kính, xem trước | đọc mã (PlacementView một phần) | SET-12 |
| Trợ lý, nhà cung cấp, giọng nói, bộ máy giọng | lỗi mạng, xóa khóa | đọc mã | SET-07 |
| Phím tắt | ghi phím, trùng | đọc mã | |
| Công cụ (Launcher, Tập trung, Việc, Nhắc, Ghi chú, Clipboard, Kệ, Nhanh) | lưu liên tiếp | Launcher đọc mã; còn lại chưa | SET-01 |
| Lịch, Hộp thư, Thông báo | kết nối, thu hồi | một phần | SET-10 |
| Hồ sơ | sửa, bật/tắt, đặt lại tất cả | đọc mã (popover chưa) | SET-08, SET-15 |
| Quyền riêng tư (dữ liệu, xóa sạch, kết nối) | xác nhận xóa, lỗi nạp | đọc mã (Sources chưa) | |
| Nguồn điện, Cập nhật | lỗi lưu | đọc mã | SET-10 |
| Thông minh, Sức khỏe, Sự cố | | một phần | |
| Peeks, Công cụ trực tiếp, Điều khiển, Máy tính, Giải trí | | một phần hoặc chưa | |
| Sao lưu, Giới thiệu | nhập/xuất, đặt lại | một phần | |

## Onboarding (welcome, role, connect, feel, try, done)
| Cần thử | Đọc | Phát hiện |
|---|---|---|
| Tiến/lùi/bỏ qua/thoát, thử lại khi lỗi | đọc mã (StepWelcome chưa) | SET-14 |
| Liên kết sang Cài đặt từ thẻ (mic, lịch, hộp thư) | đọc mã | SET-02 |
| Chữ 200% (`.ob-main` cuộn được) | một phần | |

## Launcher
| Cần thử | Đọc | Phát hiện |
|---|---|---|
| Phím mũi tên, Enter, Alt+Enter, Esc, tiền tố, IME | đọc mã | |
| Kết quả cũ khi đang chờ | đọc mã | SET-13 |
| Chữ 150-200%, màn hình thấp | đọc mã, ước tính | SET-04 |
| Bản nháp lịch/thư, xác nhận | đọc mã | |

## Khay hệ thống
| Mục | Đọc | Ghi chú |
|---|---|---|
| Bấm trái, menu (ẩn/hiện, Trợ lý, Live, Cài đặt, tạm yên 30/60, Thoát) | đọc mã | menu dựng lại khi bấm phải; Trợ lý/Live khi tính năng tắt: chưa xác minh |

## Điện thoại
| Cần thử | Đọc | Phát hiện |
|---|---|---|
| Mục Cài đặt: ghép đôi, thiết bị, thu hồi, nhật ký | đọc mã | SET-07 |
| Trang web: ghép đôi, danh sách, cho phép/từ chối, giữ để cho phép, hết hạn, mất mạng | đọc mã `main/phone/page.ts` (server.ts chưa) | SET-03, SET-16, SET-17 |
