# Phát hiện: Cài đặt, Onboarding, Launcher, khay, trang điện thoại

Phương pháp: chỉ đọc mã (không chạy app, không build, không test). Mọi mục đều cần xác nhận lại trên app thật; chỗ nào là ước tính hoặc suy luận được ghi rõ. Đường dẫn tính từ `src/`.

## P1

### SET-01 (P1) Bật/tắt nhanh hai tính năng: cái đầu bị hoàn lại
- Vị trí: `renderer/Settings.tsx:362`, `main/app/ipc-settings.ts:59`; cùng kiểu: `renderer/launcher/LauncherSettings.tsx` (`save`, `setSource`), `renderer/Settings.tsx:425-426`.
- Tái hiện: trang Tính năng, bật A rồi bấm ngay B (khi main còn đang `mods.host.sync`). A trở về trạng thái cũ. Với Launcher: tắt nhanh hai nguồn.
- Nguyên nhân: gửi cả bản đồ `{...s.modules, [id]: v}` từ `s` cũ; `s` chỉ làm mới sau khi invoke xong; main gộp nông nên khóa cũ ghi đè khóa mới. Công tắc cũng không có trạng thái đang xử lý.
- Sửa: chỉ gửi khóa đổi `{ modules: { [m.id]: v } }` (như `setModule` trong `settings-tabs/peeks.tsx:17`); Launcher/danh sách: cập nhật lạc quan cục bộ hoặc tuần tự hóa việc lưu.

### SET-02 (P1) Onboarding: liên kết "Cài đặt giọng nói" ở thẻ mic là ngõ cụt
- Vị trí: `renderer/onboarding/StepConnect.tsx:20,110`, `renderer/Settings.tsx:230`, `renderer/settings-model.ts:31-33`.
- Tái hiện: onboarding, bước Kết nối, thẻ Micro, bấm liên kết. Onboarding đóng (ghi `onboarded:true`) nhưng ở lại trang Chung, không tới Giọng nói.
- Nguyên nhân: `openSettings` chỉ nhận id có trong `NAV`; `voice` là bí danh (`PAGE_ALIAS`), không nằm trong `NAV`.
- Sửa: dùng `resolveRoute` rồi `setPage` + `setSecJump` (như `gotoPage`).

### SET-03 (P1) Trang điện thoại: chạm đúp "Cho phép" có thể duyệt luôn yêu cầu kế tiếp
- Vị trí: `main/phone/page.ts:202` (`done`), `:234`, `:136` (KEEP 8 s), `:241`.
- Tái hiện: có 2 yêu cầu không nguy hiểm; chạm "Cho phép" hai lần (hoặc chạm đúng lúc thẻ phía trên hết hạn và bị gỡ). Thẻ 1 biến mất, thẻ 2 trượt lên đúng chỗ ngón tay, lần chạm sau duyệt lệnh chưa đọc. Suy luận từ mã, chưa thử trên điện thoại.
- Nguyên nhân: thẻ bị gỡ và danh sách vẽ lại ngay, không giữ chỗ, không có khoảng khóa nút.
- Sửa: giữ thẻ đã trả lời ở dạng "đã gửi" một lúc, hoặc khóa mọi nút cho phép khoảng 600 ms sau khi bố cục đổi.

### SET-04 (P1, ước tính) Launcher bị cắt khi chữ lớn hoặc màn hình thấp
- Vị trí: `main/launcher.ts:87,114-117`, `renderer/styles/launcher.css:3,17`.
- Tái hiện: textScale 150-200%, gõ truy vấn ra 8 dòng nhiều nhóm. Dòng cuối và chân bị cắt; dòng đang chọn bằng phím có thể không nhìn thấy. Trên màn hình thấp cửa sổ 720 px đặt ở 20% chiều cao còn tràn ra ngoài. Chưa đo trên app.
- Nguyên nhân: cửa sổ cố định 660x720; `.lnc` và `.lnc-list` `overflow:hidden`, không cuộn, không `scrollIntoView`.
- Sửa: cho `.lnc-list` co lại và cuộn (`flex:1 1 auto; min-height:0; overflow-y:auto`), `scrollIntoView({block:"nearest"})` dòng chọn; kẹp chiều cao và vị trí theo `workArea`.

## P2

### SET-05 Đánh dấu kết quả tìm kiếm bị gỡ ngay
- `renderer/Settings.tsx:164-174`. Tìm một hàng rồi chọn: cuộn đúng nhưng không thấy tô sáng 2,5 giây.
- Nguyên nhân: effect phụ thuộc `jump`, gọi `setJump(null)` nên cleanup chạy liền (clearTimeout + gỡ lớp `hit`).
- Sửa: giữ timer/phần tử trong ref, chỉ dọn khi có lần nhảy mới hoặc unmount.

### SET-06 `#codex` cuộn lệch (suy luận)
- `renderer/Settings.tsx:176-179`, `renderer/perm/PermSettings.tsx`. Cuộn một lần khi mốc xuất hiện; luật/nhật ký quyền nạp bất đồng bộ phía trên làm mục đích bị đẩy xuống.
- Sửa: neo lại trong một khoảng ngắn khi nội dung đổi (ResizeObserver) hoặc chờ dữ liệu phía trên.

### SET-07 Bấm đúp thực hiện luôn hành động phá hủy
- `renderer/settings-ui.tsx:49-60`, `renderer/phone/PhoneView.tsx:35-44`, nút xóa dữ liệu dùng Launcher `clearUsage` (`launcher/LauncherSettings.tsx`).
- Tái hiện: bấm đúp "Thoát", "Đặt lại mục này", "Gỡ hook", "Xóa khóa", "Thu hồi". Lần 1 nạp, lần 2 chạy.
- Sửa: bỏ qua `e.detail > 1` và trễ khoảng 400 ms mới nhận xác nhận.

### SET-08 Hồ sơ: bật/tắt rồi bấm Lưu làm công tắc quay lại
- `renderer/profiles/settings/ProfileRow.tsx:36,52,54`.
- Tái hiện: mở sửa một hồ sơ, gạt công tắc bật/tắt, nút Lưu sáng dù chưa sửa gì; bấm Lưu thì `enabled` cũ được ghi lại.
- Nguyên nhân: `draft` không đồng bộ với `p`; `save` gửi `{...draft}`.
- Sửa: `save` gửi `enabled: p.enabled` và loại `enabled` khỏi phép so `dirty`.

### SET-09 Chuỗi tiếng Việt cứng trong giao diện tiếng Anh
- `main/app/ipc-settings.ts:72,76` ("Đã cài hook.", "Sao lưu:", "Đã gỡ hook", "Không có hook để gỡ."), hiện qua `Settings.tsx:222`.
- Sửa: trả mã kết quả hoặc dịch theo `ctx.settings.language`.

### SET-10 Lưu lỗi trong im lặng ở lời gọi trực tiếp
- `renderer/settings-tabs/power.tsx:24`, `settings-tabs/updates.tsx` (`setAuto`), `settings-tabs/peeks.tsx:17` (`setModule`).
- `invoke` không có `catch`: lưu thất bại không báo gì, unhandled rejection.
- Sửa: `try/catch` rồi `setMsg` và `reload`.

## P3

| id | Vị trí | Tái hiện / nguyên nhân | Đề xuất |
|---|---|---|---|
| SET-11 | `renderer/Settings.tsx:301-304` | Màn hình đã lưu bị rút: `select` không có option khớp, hiện "Màn hình chính" như thể đã đổi | Thêm option "Màn hình đã ngắt" |
| SET-12 | `renderer/settings-tabs/appearance.tsx:35-37` | Kéo cỡ chữ rồi rời trang trong 250 ms thì mất thay đổi | Flush khi unmount |
| SET-13 | `renderer/launcher/controller.ts:156-171` | Đang chờ kết quả truy vấn mới, bấm chuột vào dòng cũ vẫn chạy kết quả cũ (Enter thì được hoãn đúng) | Làm mờ/chặn bấm khi `resQ !== q` |
| SET-14 | `renderer/Settings.tsx:230`, `Onboarding.tsx:112` | `set()` nuốt lỗi nên nhánh "thử lại" khi ghi `onboarded` không bao giờ chạy | Cho `done` ném lỗi |
| SET-15 | `renderer/profiles/settings/ProfilesSettingsView.tsx:72-78` | `resetAll` bỏ qua kết quả `false` của từng `reset`, vẫn báo thành công | Kiểm giá trị trả về |
| SET-16 | `main/phone/page.ts:124` | Thời gian khóa hiện "min"/"s" trong câu tiếng Việt | Dịch đơn vị |
| SET-17 | `main/phone/page.ts:241` | Mỗi lần đổi, cả danh sách vẽ lại, mất focus bàn phím/đọc màn hình | Cập nhật theo từng thẻ |
| SET-18 | `renderer/Settings.tsx` (Chung) và `renderer/placement/PlacementSettings.tsx` | Chọn màn hình nằm ở hai nơi | Giữ một nơi, nơi kia liên kết |

## Nghi ngờ, chưa xác minh
- `main/app/tray.ts` (buildMenu): mục Trợ lý/Live luôn hiện, không kiểm tính năng có đang tắt không (`main/app/windows.ts:46-53`).
- `main/launcher.ts:~125-139`: lần mở lạnh, `lnc:prefill` gửi ở `ready-to-show` có thể trước khi React đăng ký nghe.
- Ô `TextIn`/`Num`: đóng cửa sổ Cài đặt khi đang focus có thể mất giá trị (chưa rõ Chromium có phát blur).

## Đã kiểm, không thấy lỗi (theo đọc mã)
- IME/Enter ở Launcher, ô tìm kiếm, ô thư mục Launcher (`isRealKey`).
- Trang điện thoại: chỉ dùng `textContent`, giữ-để-cho-phép hủy đúng khi nhả/blur, nút cao từ 44 px.
