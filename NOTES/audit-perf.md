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

## Đợt giảm RAM/tiến trình lần 2 (A8-05, A10-03; đo thật `npm run perf` + `scripts/measure-process-tree.ps1`)

| Mốc | RAM private (Electron) | Tiến trình Electron | PowerShell + conhost thường trú | Cả cây |
| --- | --- | --- | --- | --- |
| Trước | 178,3 MB | 4 (Browser 98,8; GPU 28,5; Utility 13,4; Tab 37,2) | 4 PS (fullscreen, media, profile-foreground, focus) + 4 conhost | 12 |
| + một probe tiền cảnh dùng chung, focus lười | (PowerShell không tính trong RAM Electron) | 4 | 3 PS (foreground dùng chung, media, notifications) + 3 conhost; focus chỉ dựng khi hover/dùng, tắt sau 2 phút | 10 |
| + dịch vụ mạng trong Browser (`NetworkServiceInProcess2`) | 166,0 MB (lần đo cô lập) / 170,9 MB (lần đo cuối, Tab dao động 37-44) | 3 (Browser 95,7-100; GPU 28; Tab 37-44) | như trên | 9 |

Thay đổi: `profiles/foreground-shared.ts` (một PowerShell cho hồ sơ + tránh toàn màn hình, khởi động lười, dừng khi hết người nghe, phát lại mẫu cuối, nhịp = nhỏ nhất); `fullscreen-watch` đọc từ đó (hành vi ẩn island giữ nguyên, 500 ms); peeks đọc 500 ms thay vì 150 ms; PowerShell focus không prewarm lúc khởi động mà dựng khi hover island, tắt sau 120 s không dùng.

Thử nhưng bỏ: `--js-flags=semi-space=1` (RAM 181,8 và CPU 2,1 %: tệ hơn); nhóm `disable-features`/`disable-background-networking` (không đổi 165,7).

Không đạt (ngân sách ≤ 150 MB; thường trú ≤ 4):
- RAM còn ~166-171 MB. Phần còn lại là Electron trần (~117 MB) + Tab renderer (ngoài vùng) + heap main. Đo thử nạp toàn bộ `core/` trong node: 1,1 MB mã nguồn ≈ +4,3 MB heap; cả main 3,2 MB nên ≈ 12 MB. Nạp lười `import()` các module main chỉ cắt được vài MB nhưng các module bị nối đồng bộ khắp features/IPC (voice 25 điểm dùng, calendar/updater/la/phone được import tĩnh từ features): rủi ro cao, lãi ≤ 3-4 MB, chưa làm.
- Tiến trình thường trú: Electron 3 + media.ps1 + notifications.ps1 + foreground.ps1 (PowerShell nào cũng kèm một conhost, windowsHide đã bật, không bỏ được conhost). Gộp media vào worker khác cần viết lại script C# lớn: chưa làm.
- Gom timer vào Scheduler (A8-07/A8-12): đánh thức nhàn rỗi đã 0,00 /s, CPU 0,1 %: không cần.
- Thời gian khởi động→renderer: 2,9-5,2 s trong lần đo (máy đang tải, dao động; trước thay đổi cũng 2,9-4,2 s), mục tiêu 1,5 s chưa chứng minh đạt bằng cách đo này.

## Quyết định tích hợp: không dùng `NetworkServiceInProcess2`
Chạy dịch vụ mạng trong tiến trình Browser bỏ được tiến trình Utility (~13 MB) nhưng chưa kiểm được các lời gọi `net.fetch` ở main (cập nhật, nhà cung cấp AI, lời bài hát) và là tính năng thử nghiệm của Chromium; số tiến trình Electron vẫn ≤ 4 với Utility. Đã gỡ cờ.
