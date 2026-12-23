# Nâng Electron 38.8.6 → 45.7.0

Ngày: 2026-12-18. Nguồn: PR Dependabot #110 (gộp vào nhánh này) + kiểm chứng thủ công.

## Thay đổi phá vỡ đã gặp và cách xử lý
| Thay đổi (Electron) | Ảnh hưởng tới app | Xử lý |
|---|---|---|
| 44: `clipboard` ở tiến trình chính trả Promise; bỏ readHTML/readImage/availableFormats… | `readText()` trả Promise (so sánh chuỗi sẽ sai âm thầm); `writeText` bất đồng bộ | `src/main/clip-api.ts` (`sysClip`: ghi bắn-rồi-quên, đọc luôn Promise); `inbox/otp-copy.ts` chấp nhận cả đồng bộ lẫn Promise; **đính chính:** `clipboard.has(tên định dạng Windows)` cũng đổi nghĩa (luôn false nếu không qua `electron application/osclipboard`), từng làm mất nhận diện bản copy riêng tư; đã sửa ở `main/clip/electron-clip.ts` |
| 42: gói `electron` không tải binary ở `postinstall` | CI: test nạp module `electron` lỗi khi thiếu binary | `ci.yml`: bước `node node_modules/electron/install.js` sau `npm ci`; máy dev chạy lệnh đó một lần |
| 45: quyền `display-capture` tách khỏi `media` | app không dùng `getDisplayMedia` (handler luôn từ chối) | không đổi; chính sách quyền vẫn từ chối mặc định |
| 45: preload sandbox bỏ `events/timers/url`, `Buffer` | preload chỉ dùng `electron` | không đổi (đã chạy E2E) |
| 45: `window.open` từ cửa sổ không sandbox mặc định sandbox | mọi cửa sổ đã `sandbox: true` + chặn `window.open` | không đổi |
| 44: bỏ `openAsHidden` | app không dùng | không đổi |
| 45: `safeStorage.encryptString/decryptString` **bị đánh dấu sẽ gỡ ở 46** | còn dùng đồng bộ ở nhiều nơi (hộp thư, lịch, LA, token) | **CHƯA xử lý**: chạy bình thường ở 45; phải chuyển sang `*Async` trước khi nâng 46 (xem "Việc còn tồn") |

## Kiểm chứng (Electron 45.7.0, Windows 11)
- typecheck sạch; `npm run build` sạch.
- Vitest toàn bộ: 8880 đạt / 12 bỏ qua; 5 test thời gian đỏ khi máy tải nặng (lịch 5 MB < 2 s, store-bench, fuzz LA, notes, ReDoS 2 s), chạy riêng 106/106 đạt.
- E2E cô lập: M10 27/27, M9 46/46, M8 43/43 (Electron thật).
- Bản đóng gói `electron-builder --dir` (electron=45.7.0): fuse đúng cấu hình (`@electron/fuses read`); bộ thử cô lập 9/10 đạt, 1 mục "máy chủ hook trả 401 khi thiếu token" nay trả **403** vì kịch bản dùng `fetch` của Node (tự gắn `Sec-Fetch-Mode`, bị chặn đúng thiết kế từ M10) — vẫn là từ chối.
- Chuột thật (SendInput, bản cô lập): bấm vào viên thuốc → bung và giữ ghim.
- `npm audit` cho gói `electron`: không còn khuyến cáo mức ≥ high (trước: 32 khuyến cáo, 9 mức cao). CI đổi từ báo cáo sang cổng chặn.

## Hồi quy hình ảnh
Chromium mới làm khác nhau hiển thị chữ/gradient nên cả 124 ảnh chuẩn được sinh lại (đã xem bằng mắt island bung ra và trang Cài đặt). Hai thay đổi đáng ghi:
- Cửa sổ Cài đặt rộng 892 px (trước 890).
- Cú bấm **giả lập qua CDP** vào island không còn ghim được (Windows không cấp foreground cho input giả, cửa sổ mất focus và island tự thu lại sau ~0,6 s); bấm thật vẫn ghim. Công cụ `scripts/visual/run.mjs` giờ bung bằng rê chuột rồi bấm nút Ghim (DOM).

## Việc còn tồn
1. `safeStorage` → `isAsyncEncryptionAvailable/encryptStringAsync/decryptStringAsync` trước Electron 46 (Dependabot sẽ đề xuất 46; dữ liệu cũ vẫn giải mã được bằng `decryptStringAsync`). Giao diện `SecretBox` hiện đồng bộ nên cần đổi nhiều nơi.
2. Không có kiểm thử bằng người trên bản cài thật (NSIS) với Electron 45.

## Cập nhật: độ ổn định của công cụ hồi quy hình ảnh (`scripts/visual/run.mjs`)
Sau khi nâng, ảnh island lệch ngẫu nhiên giữa các lần chạy (vệt sáng góc trên). Nguyên nhân tìm được: chế độ tiết kiệm `.eco` bật theo **nguồn điện của máy** (pin/cắm sạc) và đổi độ sáng lớp ánh sáng nền kính (`opacity .4` so với `.6`). Đã cố định `opacity` đó trong CSS chụp ảnh, đưa con trỏ thật về góc màn hình trước khi chụp, và thay cú bấm giả lập bằng rê chuột + bấm nút Ghim (xem trên). Kết quả: sinh lại 124 ảnh chuẩn rồi chạy lại ngay → **124/124 đạt**.
