# quiera-gaps — tính năng Quiera không nằm trong A–H

Nhánh `feat/quiera-gaps` (worktree `../wt-quiera-gaps`), tách từ `origin/main@81cfbbb`.

## Đối chiếu: tính năng Quiera → ai làm

| Tính năng Quiera | Agent_Island |
|---|---|
| Lịch iCal + nút Tham gia | Agent D (`feat/calendar`) |
| Wi-Fi, Bluetooth, âm thanh, âm lượng từng app, gương webcam | Agent E (`feat/controls`) |
| Peeks (sạc, thiết bị âm thanh/pin tai nghe, Caps Lock, âm lượng), thông báo hệ thống, nhường app toàn màn hình, lời bài hát, ảnh bìa | Agent F (`feat/peeks-media`) |
| Tự cập nhật có kiểm chữ ký, khởi động cùng Windows, khôi phục khi crash, CI/phát hành | Agent G (`feat/release`) |
| Agent Codex | Agent C (`feat/codex-monitor`) |
| Agent Claude, launcher, hẹn giờ có chuông, kệ + QR điện thoại, clipboard, phím tắt, chọn màn hình, hướng dẫn làm quen | đã có trên main |
| **Clipboard bỏ qua bản copy riêng tư (trình quản lý mật khẩu)** | **nhánh này** |
| **Cài đặt › Tab: sắp xếp / ẩn tab của island** | **nhánh này** |
| **Rê chuột để bung hay phải bấm, bấm xuyên viên thuốc, mức hoạt ảnh** | **nhánh này** |
| **Ngôn ngữ "Theo Windows"** | **nhánh này** |
| **Kệ: bảng Share của Windows, tùy chọn giữ kệ qua phiên** | **nhánh này** |

Chưa làm: phím tắt nhấn đúp (ví dụ Ctrl Ctrl) như Quiera; cần hook bàn phím cấp thấp, có thể ghép với bộ theo dõi Caps Lock của Agent F.

## Đã làm

- `src/core/clip-private.ts`: bỏ qua bản copy có `ExcludeClipboardContentFromMonitorProcessing` / `Clipboard Viewer Ignore`, hoặc `CanIncludeInClipboardHistory` = 0 (hay không đọc được). Electron 38 đọc được các định dạng này bằng `clipboard.has` / `readBuffer` (đã kiểm), nên ghi chú TODO cũ trong `clipboard.ts` là sai.
- `src/core/prefs.ts`: thứ tự tab, tab ẩn, ngôn ngữ theo Windows, mức hoạt ảnh (hàm thuần).
- Cài đặt mới trong `settings.ts`: `openOnHover` (true), `passThrough` (false), `motion` ("system"), `languageAuto` (false), `tabOrder`, `hiddenTabs`, `shelfKeep` (true). Giá trị mặc định giữ nguyên hành vi cũ. Giá trị được làm sạch trong `sanitize()` (index.ts).
- `App.tsx`: bật xuyên chuột thì viên thuốc không bắt chuột, phải dừng chuột 400 ms mới bung. Tắt rê để bung thì bấm mới mở, rời chuột thì thu. `MotionConfig` cùng lớp `.stage.rm` áp mức hoạt ảnh.
- `Expanded.tsx` + `dock-tabs.ts` + `TabsEditor.tsx`: dock theo `tabOrder`/`hiddenTabs` (tab đang mở luôn hiện). Trang sắp xếp nằm ở Cài đặt › Chung › Island.
- `src/main/share-windows.ts` + IPC `shelf:share-windows` + nút "Chia sẻ…" trên tab Kệ: PowerShell STA mở một cửa sổ 1×1 của chính nó và gọi `IDataTransferManagerInterop`. Đường dẫn đi qua một tệp UTF-8 tạm, nên không tiêm lệnh được. Chia sẻ được cả tệp lẫn thư mục (Quiera chỉ chia sẻ tệp). Mỗi lúc chỉ một bảng; tiến trình tự thoát khi chia sẻ xong/bị hủy, sau 60 s kể từ khi chọn app đích, hoặc sau tối đa 5 phút. DLL interop được biên dịch một lần vào `%LOCALAPPDATA%\agent-island\`.

## Đã kiểm

- `npm run typecheck`, `npm test` (32 file / 331 test), `npm run build`: đều đạt.
- App thật, dữ liệu cô lập (USERPROFILE/APPDATA tạm, cổng 47699), điều khiển qua DevTools protocol:
  - ngôn ngữ "Theo Windows" → `en` trên Windows tiếng Anh;
  - dock theo thứ tự đã đặt và ẩn đúng tab; nút ↑ trong Cài đặt lưu thứ tự mới;
  - clipboard: hai bản copy có cờ riêng tư bị bỏ qua, hai bản thường được giữ;
  - xuyên chuột: 250 ms vẫn thu gọn, 950 ms thì bung; chế độ bấm: rê không bung, bấm thì bung, rời thì thu;
  - `motion: reduced` gắn `.stage.rm`, `system` thì không;
  - Share từ kệ: `{ ok: true }` sau khoảng 8 s (lần đầu khoảng 11 s vì phải biên dịch DLL);
  - `shelfKeep: false` rồi thoát app → `shelf.json` = `[]`.
- Chưa kiểm: gửi thật tới một app đích (Nearby Share/Mail); với lệnh `island:hit` khi xuyên chuột mới kiểm qua code (`window.island` bị contextBridge đóng băng nên không theo dõi được).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP (file chung đã sửa)

`src/main/index.ts`, `src/main/settings.ts`, `src/core/types.ts`, `src/renderer/{App,Expanded,Settings}.tsx`, `src/renderer/i18n.ts`,
`src/renderer/{island,settings}.css`; ngoài ra `src/renderer/ShelfTab.tsx`, `src/renderer/shelf.css`, `src/main/modules/clipboard.ts` (không thuộc agent nào).
Chỉ thêm, không đổi hành vi cũ. Dễ xung đột với thay đổi chưa commit ở thư mục chính (`App.tsx`: `aiWide`) và Agent H (`shelf.ts` không bị sửa).

## Nguồn tham khảo (GPL-3.0)

quiera-island: `src-tauri/src/platform/windows/clipboard.rs` (`is_private`), `src/island/tabs.ts`, `src-tauri/src/settings.rs`
(`General`, `Tabs`, `Shelf`), `src-tauri/src/platform/windows/share.rs`. Viết lại bằng TypeScript/PowerShell, không chép code.
