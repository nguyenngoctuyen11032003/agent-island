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
