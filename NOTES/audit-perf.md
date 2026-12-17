# Hiệu năng (đo thật bằng `npm run perf`, hồ sơ sạch, 20 s khởi động + 60 s lấy mẫu)

| Chỉ số | Baseline | Ngân sách | Kết quả |
| --- | --- | --- | --- |
| RAM (private) | 211,6 MB (đỉnh 214,2) | ≤ 150 | ❌ vượt |
| CPU một lõi | 0,16 % | ≤ 0,3 | ✅ |
| Đánh thức | 0,00 /s | ≤ 2 | ✅ |
| Tiến trình Electron | 5 (Browser 98,5; GPU 28,5; Utility 13,3; Tab ×2 69,1 MB) | ≤ 4 | ❌ vượt |

Chưa đo: tiến trình PowerShell con (`scripts/measure-process-tree.ps1`), khung hình, hover→mở, hook→hiển thị, toast→hộp thư.
