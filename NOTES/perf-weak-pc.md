# Hiệu năng cho máy yếu (2026-12-23)

Đo trong app cô lập (bản build, module mặc định), hồ sơ tạm, 25 s cho ổn định rồi 30 s nghỉ; tải = 10 phiên agent + 3 sự kiện/giây trong 20 s.
Máy đang có việc khác chạy nên số CPU nhiễu; số tiến trình con và RAM thì ổn định giữa các lượt.

## Nguyên nhân hàng đầu và cách sửa

1. **~40 lần chạy `reg.exe` mỗi phút lúc nghỉ** (hồ sơ hỏi chụp màn hình mỗi 5 s, mục Cuộc gọi hỏi mic/camera mỗi 10 s). Trên máy yếu mỗi lần
   sinh tiến trình còn bị phần mềm diệt virus quét. Nay probe tiền cảnh (đã thường trú) nhờ `RegNotifyChangeKeyValue` báo khi ConsentStore đổi
   (`src/main/profiles/consent-watch.ts`): đọc ngay khi đổi (gộp 150 ms, không dày hơn 3 s một lần) + đọc dự phòng mỗi phút.
   Probe chết hoặc không mở được khóa → tự về nhịp hỏi cũ.
2. **`media.ps1` ~100 MB + conhost**: thay bằng exe C# biên dịch bằng csc có sẵn (`src/main/modules/media-native.ts`), cùng giao thức dòng.
   Chưa có exe, thiếu tệp WinMD, hoặc exe thoát mà chưa in gì → PowerShell như cũ. Lần chạy đầu tiên sau khi cài vẫn là PowerShell (biên dịch nền sau 8 s, dùng từ lần mở sau).
3. **Tải bộ nhận dạng giọng nói lần đầu**: `voice:event` chỉ gửi khi bước/phần trăm đổi (trước: 4 lần/giây tới mọi cửa sổ, đa số trùng nội dung).

## Trước / sau (hồ sơ tạm, 2 lượt mỗi bên)

| | Trước (2 lượt) | Sau (2 lượt) |
|---|---|---|
| Tiến trình con sinh ra trong 30 s nghỉ | 20 / 20 | 0 / 0 (dự phòng: 4 mỗi phút) |
| RAM riêng cả cây, nghỉ (MB) | 347 / 348 | 205 / 203 |
| … riêng media + conhost | 101 / 108 | 18,8 / 18,9 |
| Tiến trình | 8 | 6 |
| CPU nghỉ (% một lõi, nhiễu) | 0,92 / 1,72 | 0,61 / 0,26 |

"Trước" đo ở lần mở ĐẦU của hồ sơ nên probe tiền cảnh còn chạy bằng PowerShell (~78 MB); exe probe (~16 MB) đã có từ bản trước. Phần RAM giảm
do đợt này là media: ~80–90 MB. CPU lúc tải và độ trễ event loop không khác nhau ngoài mức nhiễu.

## Đã thử, KHÔNG giữ

- **Nhường vòng lặp trong `boot()` để island hiện sớm** (giữ lời gọi IPC sớm ở preload): bỏ. Đo từng chặng cho thấy phần việc của app sau khi mở kho dữ liệu
  chỉ ~130 ms; quãng 0,45 → 1,8 s là Chromium tự khởi tạo (một cửa sổ Electron trống trên cùng máy cũng mất 0,3–2,2 s tới khi hiện, tùy máy đang bận).
  Rủi ro thứ tự đăng ký IPC không đáng đổi.
