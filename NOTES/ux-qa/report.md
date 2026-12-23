# Báo cáo rà soát UI/UX toàn diện (23/12/2026)

Prompt gốc: `NOTES/prompt-ra-soat-ux-toan-dien.md`. Lỗi chi tiết: `findings-*.md`. Kiểm kê: `inventory-*.md`.

## 1. Tình trạng mã

- Các bản sửa (nhánh `fix/ux-toan-dien`) **đã nằm trong `main`** (`8d6022a`), do một lượt tích hợp khác gộp cùng PR 145 và đợt dọn gọn Cài đặt. Nhánh và worktree đó không còn.
- `main` mới đã bỏ một số module (Học tập, Game, Âm thanh, Live Activity, Gương) và gộp Cài đặt còn 8 trang. Vài bản sửa thuộc phần đã bỏ không còn ý nghĩa.
- Bản sửa test `s9-notif` đã gộp vào `main` trên máy (merge `89a034e`), chưa push.

## 2. Đã sửa

| Vùng | Nội dung chính |
|---|---|
| Thẻ xin quyền | Lệnh dài bị cắt mất mà vẫn bấm Cho phép được (P0); hàng đợi dựng lại khi yêu cầu cũ biến mất; giữ chuột phải cũng duyệt lệnh nguy hiểm; dải đen sau hàng nút; không tới được bằng bàn phím |
| Island | Xuyên chuột, kẹt bung, Esc/phím tắt, chip và nút thẻ cao bị cắt, đo lại chiều cao |
| Trợ lý / giọng nói | Mất chữ đã gõ khi gửi lỗi, tự kéo cuộn khi đang đọc, trạng thái bận sai, giọng đọc đã hủy vẫn phát |
| Cài đặt / Launcher / tab | Công tắc bị hoàn lại, xóa không xác nhận, lỗi bị nuốt, tràn ở chữ 200% |
| App | Thoát bị treo khi cửa sổ Launcher được dựng sẵn đúng lúc đang đóng |
| Công cụ kiểm thử | `visual` bị treo; harness bố cục báo giả nội dung `<details>` đóng; test `claude-live` hạn quá ngắn |

## 3. Kiểm chứng trên `main` `8d6022a` (worktree sạch, `npm ci`)

| Lệnh | Kết quả |
|---|---|
| `npm run qa` | Đạt: 11.680 test, 0 hỏng, 16 bỏ qua |
| `npm run build` | Đạt |
| `npm run e2e` | 529/530. Lỗi duy nhất là test lỗi thời (cổng chuông 1 tiếng/2 giây); đã sửa (`97f48f6`), kịch bản đó đạt 31/31 ba lần |
| `layout-check` (island) | 280 lượt đo, 0 lỗi |
| `layout/pages` | 324 trạng thái, 0 lỗi, **14 cảnh báo chưa xem** |
| `visual` | 61 đạt, 0 lỗi, 3 bỏ qua (thiếu ảnh chuẩn cục bộ) |
| `npm run dist` | `release/Agent-Island-Setup-0.1.0-main-8d6022a.exe` (106 MB, chưa ký, **chưa cài**) |
| SHA-256 | `99866a3485da438a539e02e36b9e6bd95143204fb0d5926d9b820bd0bb6e7be6` |

## 4. Hiệu năng

| Chỉ số | Trước sửa | Sau sửa (nhánh) | `main` `8d6022a` | Ngân sách |
|---|---|---|---|---|
| RAM rảnh (MB) | 176,0 / 176,2 | 180,8 / 176,4 | 180,5 / 174,7 | ≤ 150 |
| CPU rảnh (% một lõi) | 0,88 / 0,80 | 1,00 / 0,96 | 0,76 / 0,74 | ≤ 0,3 |

**Cả RAM và CPU vẫn vượt ngân sách.** Đây là tình trạng có từ trước.

Soak 20 phút (nhánh, trước khi sửa lỗi thoát): RAM, commit, handle, số tiến trình, CPU đều không trôi quá ngưỡng. Kiểm tra cuối hỏng vì app không thoát êm. Chưa chạy lại soak trên `main`.

## 5. Chưa đạt so với tiêu chí của prompt

- Kiểm kê chưa có kết quả thử cho từng dòng: rà bằng đọc mã và bộ test tự động, không bấm tay từng nút.
- Chưa có hai vòng rà liên tiếp sạch: chỉ một vòng rà và một lượt soát diff.
- Chưa đo thời gian phản hồi, khung hình, long task, 500 lần mở/đóng.
- Chưa mở rộng harness cho DPR 1,25 và 1,5.
- Còn mở: AS-17 (render theo từng token, sửa một phần), SET-17, SET-18, F21–F23, IS-18 (một phần), IS-24 đã sửa.
- Thoát treo: đã sửa một nguyên nhân tái hiện được. Agent điều tra còn thấy 2 lượt đóng chậm (17 s, 35 s) chưa rõ nguyên nhân, nên triệu chứng có thể lặp lại.
- Lịch sử clipboard: người đã tắt **trước** bản sửa vẫn bị bật lại một lần khi mở tab Clipboard.

## 6. Việc bạn nên tự thử (sao lưu dữ liệu trước khi cài)

1. Rê chuột quanh viên thuốc, bấm xuống ứng dụng phía sau sát mép island.
2. Vẩy chuột nhanh ra khỏi island đang bung: có thu lại không.
3. Cho Claude chạy một lệnh dài nhiều dòng: thẻ xin quyền cuộn xem hết được.
4. Gõ tiếng Việt (Unikey) trong ô chat và ô ghi chú, bấm Enter giữa lúc ghép chữ.
5. Trò chuyện giọng nói: ngắt lời, dừng đọc, đổi hội thoại lúc đang trả lời.
6. Thoát từ khay hệ thống ngay sau khi mở app (trong 3–5 giây đầu), kiểm tra Task Manager.
7. Thử trên màn hình thứ hai và ở tỷ lệ 125%, 150%.
