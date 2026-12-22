# Kiểm kê: các bảng tab trên dock và thẻ xin quyền

Nguồn: đọc mã (`tabs-registry.ts`, `Expanded.tsx`, component, IPC ở main). Chưa chạy app, chưa chạy test.
Cột "Kết quả": `OK` = đọc mã không thấy lỗi (chưa thử trên app thật); `Fxx` = xem `findings-tabs.md`.

| Tab / vùng | Điều khiển, thao tác | Trạng thái cần thử | Kết quả |
|---|---|---|---|
| Thẻ quyền (Notice, PermQueue) | Cho phép / giữ để cho phép / Luôn cho phép / Từ chối / Về terminal / Mở link; câu hỏi nhiều lựa chọn; điều hướng 1/n; duyệt, từ chối hàng loạt | lệnh dài, diff, nguy hiểm, cắt bớt, hết hạn, đã trả lời nơi khác, bấm đúp | F01, F24 |
| agents | bộ lọc 4 mục; hàng phiên (mở, ghim, đổi tên F2, ẩn, nhảy tới); phiên nền; lịch sử (ẩn cũ, xóa, xem thêm); LaunchBar (Claude/Codex, nhập, gửi); QuotaPanel; Timeline | trống, lọc trống, tên dài, IME | F06, F22 |
| timer (Tập trung) | bắt đầu/dừng, tên việc, số phút, gợi ý việc, nghỉ/5/10/15 phút | đang tải, lỗi, tắt tính năng | F07 |
| timer (Việc) | thêm, tích xong, sửa, xóa, tập trung cho việc, đồng bộ | trống, đang tải, lỗi, việc Google/Microsoft | F02, F12 |
| timer (Lời nhắc, Lịch hẹn) | nhập + xem trước + xác nhận, hoãn, hủy, xóa lịch | trống, lỗi, chưa chắc | F11 |
| notes | ghi nhanh (Ctrl+Enter), tìm, mở thư mục; dòng ghi chú: mở, hiện, xuất, xóa (có xác nhận) | trống, lỗi tải, cắt bớt | F18, F21 |
| clip | tìm, dán, chép, ghim, xóa, xóa tất cả (bấm 2 lần) | tắt, chỉ RAM, mã hóa, trống | F03, F13 |
| shelf | chế độ path/copy, thêm tệp, thả tệp, đổi chế độ, gửi điện thoại (QR), hiện, xóa, Share Windows, dọn kệ | mất tệp, lỗi danh sách | F05, F14 |
| lyrics / thẻ nhạc | đồng ý, thử lại; phát/dừng, tua, ±10 s, lặp, trộn, chọn phiên, lệch lời | không có bài, đang tải, lỗi | OK |
| system | đồng hồ đo, tiến trình, "Tắt cảnh báo 1 giờ" | khung xương | F09 |
| inbox | tìm, 6 bộ lọc, đọc hết, J/K/E/H/Enter, menu "…", vì sao, OTP, thẻ bỏ lỡ, xóa sạch (có xác nhận) | đang tải, lỗi, trống, IME | F16, F23 |
| notifications | mở app, chép mã, nhắc lại, bỏ, xóa hết | tắt module, lỗi, trống | F11, F20 |
| liveact | hành động, bỏ activity, thử lại | tắt, lỗi cổng, trống, che riêng tư | F24 |
| today / calendar | làm mới, tham gia, hoãn, không phải họp, bỏ lỡ, chuẩn bị, ghi chú sau họp, tạo việc, tích việc | chưa có nguồn, ngoại tuyến, cần đăng nhập | OK |
| controls / mirror | Wi-Fi, Bluetooth, Hotspot, Máy bay, chụp/quay, độ sáng, âm lượng, mic, đầu ra, từng app; chọn camera | module tắt, đọc lỗi, khung xương | F19 |
| study | chọn môn, hạn nộp (thêm/xóa), ôn thẻ (lật, chấm 1-4, xóa), thêm, nhập từ ghi chú | trống, lỗi | F08, F10 |
| quick | lưới công cụ, chọn màu, chụp, đồng hồ, đổi đơn vị, mở repo | trống, lỗi, không khả dụng | F15 |
| dock / Expanded | roving tabindex, thả tệp toàn island, công tắc ngăn gộp | | F14 |

Ngoài phạm vi lượt này (chưa đọc): các `*Settings.tsx`, trang Cài đặt quyền (`perm/`), `ent/MediaParts.tsx`, `permq/model.ts`, ma trận CSS theo theme/DPR/cỡ chữ (chỉ soát điểm).
