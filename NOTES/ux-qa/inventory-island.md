# Kiểm kê: vỏ island (pill, bong bóng, thông báo, peek, rê để bung, ghim, xuyên chuột, đổi hình, dock, cuộn)

Đường dẫn tính từ `src/renderer` (trừ khi ghi khác). Lập bằng cách đọc mã, chưa chạy app.

## Viên thuốc
- Bấm viên thuốc: ghim mềm, mở trang của hoạt động (App.tsx openActivity).
- Tắt "rê để bung" rồi bấm: mở tới khi chuột rời 600 ms.
- Chuột phải lên island: menu ngữ cảnh (menu:context).
- Rê vào 120 ms: bung; xuyên chuột 400 ms; viên nhạc 450 ms.
- Rê ra 600 ms: thu (trừ khi ghim cứng hoặc có hold).
- Nút phát/tạm dừng trên viên nhạc (hiện khi rê).
- Nút bài kế trên viên nhạc (hiện khi rê).
- Lăn chuột trên viên nhạc: chỉnh âm lượng tổng, hiện thanh mức 1,2 s.
- Trạng thái: trống, một hoạt động, hai hoạt động, "+N", đếm ngược, thanh tiến độ, biểu tượng DND, đếm phiên theo trạng thái.
- Trạng thái: tên bài hiện 6 s rồi thu còn ảnh bìa; hoạt ảnh theo đợt (still); tiết kiệm pin; hồ sơ yên lặng (ghost).
- Phụ kiện: huy hiệu hộp thư, chấm ghi âm, huy hiệu hồ sơ, MovieEdge (trước/phát/kế/tin chờ), chip tải xuống (đóng).

## Bong bóng (ui.bubbles)
- Bấm bong bóng chính: mở hoạt động.
- Bấm bong bóng phụ: đổi chính/phụ.

## Thông báo và peek
- Rê chuột 120 ms: nở chi tiết tại chỗ (không bung island); rời 600 ms: thu chi tiết.
- Bấm thông báo agent/chung/nhắc việc/peek: đánh dấu đã đọc, mở đúng trang.
- Nút "Mở terminal" (đang hỏi ở terminal, cần làm tiếp).
- Nút "Chép mã" OTP.
- Thẻ quyền: Cho phép / Duyệt kế hoạch.
- Thẻ quyền: Giữ 900 ms để cho phép (chuột hoặc Space/Enter).
- Thẻ quyền: bộ chọn "Luôn cho phép".
- Thẻ quyền: Từ chối; Chuyển về terminal; Mở liên kết.
- Thẻ câu hỏi: chọn lựa chọn, ô trả lời khác, Trả lời, Không trả lời.
- Hàng đợi quyền khi từ 2 yêu cầu (PermQueue, thuộc vùng khác).
- Trạng thái: chờ, xong, cần làm tiếp, đã xem chưa quyết, yêu cầu đã mất, gửi lỗi, hết hạn, lệnh bị cắt.
- Peek: âm lượng, nguồn, thiết bị âm thanh, phím khóa.

## Trạng thái bung, ghim, thu
- Nút Ghim/Bỏ ghim trên dock; bỏ ghim lúc Live thì về Orb.
- Phím tắt/khay bung-thu; phím tắt trợ lý/nói/Live mở tab, nhấn lần hai thu.
- Esc: thu (component bên trong dùng trước); Live đang chạy thì Esc kết thúc Live.
- Bấm ra ngoài / cửa sổ mất focus: bỏ ghim mềm.
- Bấm nền khung: bật/tắt ghim (xem IS-19).
- Bắt đầu chụp/quay: thu. Tay cầm "quay lại": thu.
- Chế độ tập trung bàn phím: ghim, hiện dải gợi ý phím.
- Hold: Live, trả lời, giọng đọc, bản nháp, kéo thả, hộp quyền; ân hạn 6 s; thông báo "hoạt động đã kết thúc" 12 s.
- Orb: bấm/rê dừng Orb để bung lại.
- Thả tệp vào island đang bung: vào Kệ.

## Cử chỉ
- Touchpad/chạm vuốt ngang: đổi tab.
- Vuốt xuống: bung; vuốt lên: thu.
- Nhấn giữ cảm ứng: peek (chưa được App xử lý).
- Cuộn âm lượng trên vùng data-gesture-zone="music" (không phần tử nào có).

## Dock
- Nút tab: bấm mở, bấm lại về Trang chủ; rê/focus thì nạp trước.
- Nút hồ sơ: mở popover hồ sơ.
- Nút Cài đặt: bỏ ghim rồi mở Cài đặt.
- Bàn phím: trái/phải/Home/End (roving tabindex).
- Cuộn: lăn chuột, kéo có quán tính, vuốt cảm ứng, mờ mép, tự lộ nút đang chọn/focus.
- Đầu trang: nút quay lại, chip DND.

## Trang chủ
- Trạng thái trống: đồng hồ, ba nút nhanh (Hỏi, Pomodoro, Ghi chú).
- Nhắc việc tới hạn: nút "Xong".
- Thẻ quyền trên Trang chủ.
- Thẻ cuộc gọi, thẻ nhạc.
- Thẻ hẹn giờ: nút Hủy.
- Thẻ agent: "Xem tất cả", bấm hàng mở chi tiết, nút nhảy tới cửa sổ.
- Thẻ hệ thống (bấm mở tab), thẻ lịch sắp tới (bấm mở hẹn giờ).

## Cửa sổ (src/main)
- Vùng nhận chuột/vẽ bằng setShape (đệm 24 px).
- Orb/ẩn: setIgnoreMouseEvents theo island:hit.
- Dò con trỏ rời cửa sổ 120 ms khi đang rê hoặc đang bung.
- Đặt vị trí theo màn hình/DPI/căn lề; toàn màn hình thì ẩn.
