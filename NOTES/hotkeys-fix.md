# Sửa phím tắt (feat/hotkeys-fix)

## Nguyên nhân gốc lỗi "nhấn lần 2 không tắt"
1. `Mở trợ lý`, `Nói chuyện trực tiếp`, `Nói để ra lệnh` chỉ gửi `open-tab` (luôn MỞ, không bao giờ thu) → nhấn lần 2 không có gì xảy ra.
2. `Bung / thu island` gửi `toggle` → `pin-toggle`; `reducePin` chỉ đưa ghim cứng về "không", còn ghim mềm / bung do rê chuột bị ĐỔI THÀNH ghim cứng nên vẫn mở. Cùng lỗi với tray và Ctrl hai lần.
3. Mỗi lần lưu cài đặt gọi `globalShortcut.unregisterAll()` rồi đăng ký lại mọi phím (khoảng trống mọi phím chết; phím focus/ghi nhanh phải vá riêng); không có chống phím giữ lặp tự động (giữ phím = bật/tắt dồn).
4. Cài đặt chỉ biết danh sách "phím lỗi" tại thời điểm mở trang; không phát hiện phím bị gỡ/chiếm sau đó; đóng Cài đặt khi đang ghi phím thì phím tắt toàn cục không được đăng ký lại.

## Cách sửa
- `src/core/hotkey-registry.ts` (mới, thuần, test được): đăng ký theo vi phân, trạng thái thật từng phím, chống nhấn dồn 180 ms theo từng phím, verify() đọc lại `isRegistered`.
- `src/core/pin-policy.ts`: `decideToggle` — đang mở (ghim hay rê chuột) thì thu hẳn; phím tab chỉ thu khi đang đúng tab, ngược lại chuyển tab.
- `App.tsx`: dùng `decideToggle` cho `toggle` và kênh mới `toggle-tab`; Esc thu island đang ghim.
- `main/app/hotkeys.ts`: một nguồn danh sách phím (`hotkeySpecs`), `hotkeyReport`, `testHotkey`; IPC `hotkeys:status`, `hotkeys:test`; tự đăng ký lại khi Cài đặt đóng giữa lúc ghi phím.
- Cài đặt › Phím tắt: bảng "Trạng thái phím tắt" (`settings-tabs/hotkey-status.tsx`): đang hoạt động / bị chiếm / không hợp lệ / trùng / tắt (lý do), nút "Thử", gợi ý phím khác.

## Bảng phím tắt đã kiểm
| Phím | Làm gì | Kiểu | Trước | Sau |
|---|---|---|---|---|
| hotkey | Bung/thu island | toggle | lần 2 không thu khi mở bằng rê/ghim mềm | luôn thu hẳn lần 2 |
| assistantHotkey | Mở trợ lý | toggle | chỉ mở | lần 2 thu (đang ở trợ lý) |
| liveHotkey | Nói trực tiếp | toggle | chỉ mở | lần 2 thu |
| voiceHotkey | Nói để ra lệnh | toggle | chỉ mở | lần 2 thu (xử lý mic không đổi: thuộc voice-better) |
| launcherHotkey | Tìm nhanh | toggle | đã đúng (ẩn khi đang hiện) | giữ; thêm trạng thái "tắt vì Launcher tắt" |
| profileHotkey | Đổi hồ sơ | một lần (xoay vòng) | đúng | giữ |
| focusHotkey | Tập trung island | toggle (focus-mode có nhánh "toggle") | đúng | chỉ báo trạng thái |
| quickNoteHotkey | Ghi nhanh | một lần | đúng | chỉ báo trạng thái |

## Chưa làm / ghi chú
- Chưa chạy e2e Electron thật (máy đang chạy app của người dùng, phím thật sẽ tranh chấp); logic kiểm bằng test với `globalShortcut` giả.
- Phím giữ lặp: lần lặp đầu tiên sau ~500 ms vẫn qua (không phân biệt được với nhấn thật).
