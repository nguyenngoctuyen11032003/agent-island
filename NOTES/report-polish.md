# Báo cáo rà soát, hoàn thiện, tối ưu và dọn dẹp (nhánh chore/polish-audit)

## Đã làm
- Kiểm kê 10 vùng bằng agent chỉ-đọc → `audit-findings.md` (có bảng P0–P3 và trạng thái sửa).
- Sửa 2 lỗi P0 (xuất/nhập/đặt lại cấu hình không hoạt động đúng) và toàn bộ lỗi P1 có thể sửa an toàn; phần lớn P2 (xem trạng thái ở cuối `audit-findings.md`). Mỗi bug logic có test.
- Dọn rác có bằng chứng; chuyển 8 ghi chú lịch sử sang `docs/archive/`; thêm `NOTES/INDEX.md`; bỏ thư mục `Microsoft/` bị theo dõi nhầm.
- Kiểm thử thao tác thật trên app cô lập: `audit-e2e.md` + ảnh trong `docs/audit-shots/` (17 ✅, 3 ❌ P2/P3, 6 ⚠️; không có P0/P1).

## Số đo trước → sau (`npm run perf`, hồ sơ sạch)
| Chỉ số | Trước | Sau | Ngân sách |
| --- | --- | --- | --- |
| RAM private | 211,6 MB | 177,6 MB | ≤ 150 ❌ |
| CPU một lõi | 0,16 % | 0,07 % | ≤ 0,3 ✅ |
| Đánh thức | 0/s | 0/s | ≤ 2 ✅ |
| Tiến trình Electron | 5 | 4 | ≤ 4 ✅ |
| Test | 8030 | 8117 (459 file đạt) | — |
| Bộ cài | 100 MB | 100,6 MB | — |
Launcher mở sau 36–48 ms (đo ở E2E).

## Chưa đạt / hoãn (có chủ đích)
- **RAM > 150 MB**: Electron trần đã ~117 MB; còn lại cần nạp lười hàng loạt module main (rủi ro rộng). Mặc định có 4 PowerShell thường trú; cây tiến trình đầy đủ khoảng 12 tiến trình, 304 MB private. Gom probe foreground (A10-03/A8-05) và helper native là bước tiếp theo.
- **A1-01** (đổi animate width/height sang FLIP/transform): đổi cấu trúc DOM, cần cổng ảnh chụp; **A7-01** (125 biến `--is-c-*` → `--ai-*`): làm riêng, cần ảnh chụp trước/sau.
- **A2-01** mới xong một phần: danh sách đóng ở preload; chưa kiểm `senderFrame` ở main.
- P3 còn lại: E2E-02..08 (đổi sáng/tối trễ ở Cài đặt và thiếu lựa chọn trong Giao diện, nhãn menu bị cắt ở vi, `<html lang>` không đổi, nhãn nguồn hộp thư còn tiếng Việt ở en, phiên `waiting` sau Allow nếu thiếu sự kiện tiếp, đo toast→hộp thư chưa làm được trong môi trường cô lập, phím tắt launcher mặc định trùng Claude desktop).
- `schemaVersion` cho config, hiển thị `persisted()` của ghép đôi lên UI, hàng loạt chuỗi tiếng Việt từ main (system.ts) chưa dịch.

## Việc người dùng cần tự làm / chưa kiểm
- Xuất cấu hình ra tệp qua hộp thoại Windows thật (tự động hóa bị chặn); nhạc/SMTC thật (shuffle/repeat), cuộc gọi, cài/gỡ bộ cài trên máy sạch, forced-colors (tương phản cao) bằng mắt, Esc/click-ra-ngoài trên island thật.
- CI GitHub: xem trạng thái thanh toán; bằng chứng ở đây là chạy cục bộ.

---
# Đợt 2 (chore/polish-2): phần còn lại

## Đã làm thêm
- A1-01: `.island` dùng `IslandFrame` (FLIP chỉ transform/opacity); số lần dàn trang mỗi lần chuyển giảm (pill→mở 46→21, mở→pill 44→6). Tỉ lệ khung đúng hạn KHÔNG cải thiện (máy vẽ phần mềm nhiễu, cả hai bản dưới 95 %); cần đo lại trên máy có GPU.
- A7-01: xóa bảng 125 biến `--is-*`; island.css 0 màu cứng (trước 122); thêm 18 token `--ai-*` đủ hai scheme, kiểm AA; gate màu toàn repo 179 → 57. Ảnh chuẩn island làm lại (36 ảnh), cổng hồi quy hình ảnh chạy được và ổn định (36/36 hai lần liên tiếp).
- A2-01: đã có `guardIpcMain` từ PR #108 bọc mọi `ipcMain.handle/on/once` (chỉ nhận khung chính của cửa sổ app) — coi là xong.
- `schemaVersion` cho config + migration; lỗi lưu thu hồi thiết bị hiện lên UI; chuỗi system/inbox theo ngôn ngữ; `<html lang>`; sáng/tối áp ngay; phím tắt module tắt mờ; timeout API trợ lý/giọng nói; thẻ `failed` có Thử lại.
- Toast→hộp thư: đo thật toast Windows phát hiện sau 320–360 ms (lần nguội 554 ms) bằng script riêng; phần island p95 12 ms; tổng ước tính ~400 ms (< 500 ms). E2E-07 là do cô lập (mirror thông báo tắt), đã sửa trạng thái nguồn. E2E-06 là lỗi thật, đã sửa (phiên hết `waiting` ngay sau Allow/Deny).
- Poll renderer dừng khi island ẩn (13 hook); bỏ nhịp nền 2 s/10 s của thông báo (DND theo sự kiện).
- Hợp nhất probe tiền cảnh (fullscreen + hồ sơ dùng chung một PowerShell), focus worker khởi động lười và tự tắt sau 2 phút; PowerShell thường trú 4 → 3, cả cây 12 → 9 tiến trình.

## Số đo cuối (`npm run perf`)
RAM 176,9 MB (ngân sách 150 ❌), CPU 0,08 % ✅, đánh thức 0/s ✅, 4 tiến trình Electron ✅ (Browser 92,3; GPU 29,0; Utility 13,5; Tab 39,8).

## Còn lại có chủ đích
- RAM ~177 MB: Electron trần ~117 MB; nạp lười module main chỉ lãi vài MB (đo), rủi ro cao; cờ `NetworkServiceInProcess2`/`in-process-gpu`/`js-flags` đã thử và gỡ (xem `audit-perf.md`).
- Tỉ lệ khung đúng hạn < 95 % trên máy vẽ phần mềm; cần đo trên máy có GPU.
- Ảnh chuẩn trang Cài đặt (`settings-*`) chưa làm mới; khởi động → island ≤ 1,5 s chưa chứng minh được (số đo dao động theo tải); A6-13/14/16, A8-07/A8-12 (gom timer vào Scheduler) bỏ.
- Ba test ngưỡng thời gian (`store-bench` 80 ms/50 ms, `la-core/fuzz` 8,3 s/6 s, `pairing/properties` timeout 5 s) lỗi trên máy này khi chạy toàn bộ; xác minh `store-bench` và `fuzz` cũng lỗi ở commit main trước đợt 2 (không do đợt này); `properties` đạt khi nới timeout. Nên nới ngưỡng hoặc chạy trên runner ổn định.
