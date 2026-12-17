# Hiệu năng (đo thật bằng `npm run perf`, hồ sơ sạch, 20 s khởi động + 60 s lấy mẫu)

| Chỉ số | Baseline | Ngân sách | Kết quả |
| --- | --- | --- | --- |
| RAM (private) | 211,6 MB (đỉnh 214,2) | ≤ 150 | ❌ vượt |
| CPU một lõi | 0,16 % | ≤ 0,3 | ✅ |
| Đánh thức | 0,00 /s | ≤ 2 | ✅ |
| Tiến trình Electron | 5 (Browser 98,5; GPU 28,5; Utility 13,3; Tab ×2 69,1 MB) | ≤ 4 | ❌ vượt |

Chưa đo: tiến trình PowerShell con (`scripts/measure-process-tree.ps1`), khung hình, hover→mở, hook→hiển thị, toast→hộp thư.

## Giảm RAM / số tiến trình (đo bằng `npm run perf`, hồ sơ sạch, 20 s + 60 s)

| Thay đổi | RAM private | Tiến trình | Chi tiết |
| --- | --- | --- | --- |
| Trước | 200,5-212,5 MB | 5-6 | Browser 95; GPU 28,5; Utility 13,4; Tab x2 61-70 |
| + `process-per-site` (index.ts) | gộp island + launcher ẩn vào 1 renderer | 4 | `renderer-process-limit=1` KHÔNG gộp được (đo bằng CDP SystemInfo.getProcessInfo: 2 renderer); thêm cờ này thì còn 1 |
| + `in-process-gpu` | 191,0 MB (đỉnh 196,5) | 3 | Browser 139,4; Utility 13,3; Tab 35,9. Bỏ tiến trình GPU riêng (28 MB) nhưng Browser tăng ~16 MB nên lãi ròng ~10 MB |
| Thử: bỏ prewarm launcher | 186,1 MB | 3 | Chỉ tiết kiệm ~5 MB (launcher dùng chung renderer) mà bắt launcher mở lạnh: KHÔNG áp dụng |
| Thử: nạp lười `node:sqlite` | không đổi | 3 | Cảnh báo SQLite vẫn in lúc khởi động (có nơi khác nạp sớm): đã hoàn tác |

Kiểm chứng hiển thị sau khi đổi cờ: chụp màn hình thật (CopyFromScreen) khi island và launcher chạy; viên thuốc trong suốt vẫn bo góc đúng, không có khung đen; Ctrl+Alt+Space vẫn mở launcher.

Sàn đo được: Electron trần (1 cửa sổ trong suốt, cùng cờ) = Browser 81 + Utility 13,5 + Tab 22 = ~117 MB. Ứng dụng đang +58 MB ở Browser (heap V8 ~23 MB, 417 module nạp sẵn) và +14 MB ở Tab. Ngân sách 150 MB còn vượt ~41 MB; muốn đạt cần nạp lười nhiều module main (rủi ro rộng, ngoài vùng lượt này).
Đánh đổi: một renderer chung nghĩa là renderer sập thì island và launcher cùng sập (đã có xử lý `render-process-gone` của launcher).

## Quyết định cuối về cờ khởi động
Giữ `process-per-site` (5 → 4 tiến trình, đạt ngân sách ≤ 4). Bỏ `in-process-gpu`: lãi ròng chỉ ~10 MB RAM nhưng GPU lỗi sẽ kéo sập cả tiến trình Browser. RAM còn vượt ngân sách (~190–200 MB so với 150 MB): Electron trần đã ~117 MB; phần còn lại cần nạp lười hàng loạt module main — rủi ro rộng, để lại làm riêng.
