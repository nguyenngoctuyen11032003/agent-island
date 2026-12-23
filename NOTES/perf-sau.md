# Hiệu năng phần còn lại của app trên máy yếu (2026-12-23)

Đo bằng `scripts/perf-sau.mjs` (app cô lập, mô hình chat giả, dữ liệu giả). "Máy yếu" là giả lập: 4 luồng CPU (`--affinity f`) và làm chậm luồng
giao diện 3 lần (`--throttle 3`). CHƯA đo trên máy yếu thật. Bản cũ (main 6945c19) và bản mới chạy xen kẽ. Trong lúc đo máy còn chạy việc khác, nên
chỉ kết luận khi chênh lệch rõ. Trò chuyện trực tiếp đo riêng ở `perf-live.md`.

## Đã sửa

1. **Trả lời dài đang tuôn chữ bị giật.** Bốn luật CSS `.expanded:has(…)` làm mỗi chữ mới bắt trình duyệt tính lại kiểu của cả island. Nay AssistantView
   ghi `data-aix-head`, `data-aix-drawer` lên `.expanded` và CSS đọc hai dấu đó. `tests/design-gates/style-invalidation.test.ts` chặn `:has()` neo ở gốc island.
2. **Markdown vẽ lại cả tin.** Khối đã xong giữ nguyên tham chiếu (`shareStructure`), chỉ khối cuối vẽ lại.
3. **Gõ vào ô "Thêm việc" vẽ lại cả danh sách** sau mỗi phím. `TaskRow` nay có `memo`.
4. **Bộ định dạng `Intl`** được dùng lại thay vì tạo mới ở mỗi hàng.
5. **App đã cài mở nhanh hơn, ít RAM hơn**: tiến trình chính gộp thành một tệp lúc đóng gói (`scripts/bundle-main.mjs`, xem `docs/packaging.md` mục 1.1).
6. **Lần chạy đầu**: PowerShell được thay bằng exe nhẹ ngay khi biên dịch xong, không đợi lần mở app sau. Exe mới biên dịch được chạy mồi qua `cmd` để
   lần quét đầu của phần mềm diệt virus không chặn luồng chính.
7. **Ảnh bìa nhạc**: bộ nhớ màu dùng khóa ngắn, không giữ nguyên ảnh của 31 bài gần nhất.

## Trước / sau

Khung hình và tác vụ dài tính bằng ms. Dấu `/` ngăn các lượt đo.

| Cảnh | Số đo | Trước | Sau |
|---|---|---|---|
| Trả lời dài ~12 nghìn ký tự đang tuôn (yếu, 2 lượt) | p95 khung hình | 111 / 111 | 14 / 21 |
| | tổng tác vụ dài trong pha | 4761 / 4600 | 0 / 0 |
| | tính kiểu (ms mỗi giây) | 566 / 541 | 78 / 88 |
| Gõ vào ô thêm việc, 100 việc (yếu; trước 3 lượt, sau 2) | p95 khung hình | 97 / 83 / 76 | 35 / 35 |
| | tổng tác vụ dài | 2283 / 1979 / 1954 | 63 / 63 |
| Mở app đóng gói, lần đầu sau khi chép (4 luồng, trung vị 6 lần) | island hiện | 1020 (986 đến 2311) | 769 (737 đến 2096) |
| | nạp xong mã chính | 417 (401 đến 443) | 214 (202 đến 225) |
| RAM riêng khi nghỉ, bản đóng gói (2 vòng) | cả cây tiến trình | 232,0 / 231,5 MB | 213,2 / 214,8 MB |
| | tiến trình chính (trung vị) | 105,8 MB | 88,5 MB |
| `app.asar` | dung lượng | 9,91 MB | 5,53 MB |
| Lần chạy đầu, luồng chính đứng lâu nhất (3 lượt) | mồi exe qua cmd | 449 / 327 / 936 | 239 / 209 / 419 |
| Lần chạy đầu, hai tiến trình phụ (nhạc, cửa sổ đang mở) | RAM riêng | ~181 MB (PowerShell) | ~35 MB (exe) |

Cuộn hộp thư 200 mục: phần tính kiểu giảm từ 77 / 76 còn 33 / 35 ms mỗi giây; khung hình vốn đã mượt nên mắt khó thấy.

Không khác rõ giữa hai bản (yếu, 2 lượt mỗi bản): bão sự kiện 15 phiên agent (p95 14 đến 21), mở hộp thư 200 mục, mở và cuộn 15 agent, mở Cài đặt
(lần hai 198 đến 213 ms), đổi trang Cài đặt (lâu nhất 236 đến 271 ms). Mở danh sách 100 việc: khung lâu nhất 285 đến 368 còn 250 đến 278, chưa đủ rõ để kết luận.

## Rò rỉ (bản mới, 100 vòng mỗi loại)

| Vòng lặp | Heap giao diện | Listener | Heap tiến trình chính | Cửa sổ / tay nắm |
|---|---|---|---|---|
| Bung / thu island | 5,8 → 7,4 MB | 330 → 330 | 20,2 → 19,2 MB | không tăng |
| Mở / đóng Cài đặt | 4,8 → 5,0 MB | 330 → 330 | 20,5 → 19,3 MB | không tăng |
| Mở / ẩn Launcher | 5,0 → 5,3 MB | 330 → 330 | 18,9 → 19,6 MB | không tăng |
| Trò chuyện mới, hỏi, chờ trả lời | 7,0 → 9,0 → 9,3 MB (sau 50, 100) | 367 → 367 | 22,6 → 20,6 MB | không tăng |
| Đi qua 6 tab (210 vòng) | 8,2 → 10,2 → 10,8 → 10,9 MB | 357 → 357 | 21,2 → 20,5 MB | không tăng |

Không thêm tiến trình con nào. Hai điểm cần biết:

- Đi qua 6 tab: RAM riêng của tiến trình giao diện 102 → 140 → 149 → 154 MB. Mức tăng giảm dần còn heap JS đứng lại, nhưng 210 vòng CHƯA đủ để nói nó dừng hẳn.
- Mỗi cuộc trò chuyện thêm 2 nút DOM không có đối tượng JS nào trỏ tới, bản cũ cũng vậy. Có thể là lịch sử hoàn tác của ô nhập, chưa chứng minh.

## Đã thử nhưng loại bỏ

| Ý tưởng | Kết quả | Vì sao bỏ |
|---|---|---|
| Chỉ gửi ảnh bìa khi đổi bài | 0, 120, 600 KB: không khác | thêm trạng thái mà không có lợi |
| `content-visibility: auto` cho hàng việc | bố cục khi cuộn 0 → 303 ms mỗi giây, p95 14 → 42 | cuộn chậm đi |
| `will-change: transform` cho vòng quay quanh avatar | tính kiểu 104 và 105 ms mỗi giây | không có lợi |
| Gọi `csc.exe` qua `cmd` | luồng chính vẫn đứng 196 đến 421 ms ngay ở lệnh `cmd` đó | không có lợi |

## Còn lại

- Lần chạy đầu, lệnh gọi `csc.exe` vẫn chặn luồng chính một lần, khoảng 200 ms trở lên.
- Đổi trang Cài đặt: trang mới phải tính bố cục lần đầu, khung lâu nhất khoảng 270 ms trên máy yếu giả lập.
