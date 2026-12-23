# Rà soát trang Cài đặt: nút nào cũng phải có tác dụng thật

Nhánh `rs/settings`, ngày 2026-12-23. Phạm vi: `Settings.tsx`, `settings-tabs/*`, `settings-ui.tsx`, `settings.ts`, `settings-fragments/*`, `app/settings-apply.ts`, `app/ipc-settings.ts`, `features/cfg.ts` và các lựa chọn onboarding có ghi cài đặt.

## Cách đọc cột "Đã kiểm"

- **chạy thật**: đổi điều khiển trong app thật (thư mục dữ liệu tạm), so `config.json` và giao diện, rồi trả lại. Chứng minh việc LƯU và HIỂN THỊ đúng, không chứng minh mọi tác dụng phía sau.
- **test**: có test tự động cho hành vi đó.
- **chỉ đọc**: lần theo mã, không chạy. "Kênh có trong test nối dây" nghĩa là test bảo đảm kênh IPC đã đăng ký và preload cho qua.

Tác dụng phía sau của các dòng "Đúng" dựa trên việc mã ngoài phần cài đặt có đọc khóa (`tests/settings-ui/wiring-guard.test.ts` so theo tên khóa). Test này không bắt được trường hợp có đọc nhưng bị khóa khác ghi đè, như `calendar.remindMin`.

## Tổng hợp theo dòng của bảng

| Loại | Số dòng |
|---|---|
| Đúng | 406 |
| Sai (đã sửa hoặc gỡ) | 9 |
| Không tác dụng (đã sửa hoặc gỡ) | 6 |
| Nhãn dễ nhầm (đã sửa hoặc gỡ) | 3 |
| Lỗi im lặng (đã sửa hoặc gỡ) | 2 |
| Thiếu (đã sửa hoặc gỡ) | 2 |
| Thiếu âm thầm (đã sửa hoặc gỡ) | 1 |

Không thấy điều khiển nào của module đã xóa (hoạt động trực tiếp, game, thẻ, học tập, hiệu ứng âm thanh). Không thấy điều khiển nào cần khởi động lại mà không báo. Khóa cũ của module đã xóa vẫn nằm yên trong `config.json` và bị bỏ qua (`tests/cfg/removed-features.test.ts`).

## Lỗi đã sửa

1. **Preload chặn 3 kênh có thật** (`src/main/preload.ts`): `assistant:models` (nút tải model từ API key), `app:icons` (biểu tượng agent), `perm:decideBatch` (duyệt hàng loạt). Danh sách đóng được lập bằng một mẫu tìm kiếm bỏ sót kiểu lồng nhau và tên có chữ hoa. Không mở thêm quyền: `perm:decideBatch` vốn gọi được qua cầu `perm`.
2. **Ghi âm cuộc họp mất nội dung** (`src/main/features/note.ts`, ngoài trang Cài đặt, do test nối dây phát hiện): `note:voiceChunk` có mã xử lý nhưng chưa đăng ký, nên ghi chú cuộc họp chỉ có tiêu đề.
3. **Nút Đặt lại đụng sai phạm vi** (`core/settings-export.ts`, `settings-model.ts`, `Settings.tsx`), gồm việc Đặt lại toàn bộ xóa đường dẫn của người dùng và tắt clipboard (mất lịch sử).
4. **Sao lưu bỏ sót âm thầm** nhiều nhóm cài đặt.
5. **Công tắc Clipboard / Ghi chú không làm gì** khi công tắc bên trong đang tắt (`settings-modules.ts`).
6. **"Nhắc trước giờ họp"** không còn tác dụng: gỡ dòng, giữ khóa để chuyển đổi.
7. **Bản đọc cũ ghi đè thay đổi mới** trên trang Cài đặt (đọc lại mỗi 5 giây): thêm `createSaveGate`.
8. **Hồ sơ dựng sẵn** lưu cả bản nên luôn hiện "đã tùy chỉnh"; công tắc của "Bình thường" không có tác dụng.
9. **Kiểm trùng phím tắt** thiếu phím và đọc phím tập trung nhầm chỗ.
10. **Tên dự án tự đặt** không hiện với phiên có tiêu đề (`main/app/snapshot.ts`).
11. Thời gian Peek 2,5 giây hiện là 3; giao diện mạng của điện thoại hiện giá trị cũ; lỗi im lặng ở Lịch và Thông báo; nhãn Clipboard, màu ảnh bìa, phím launcher; onboarding ghi khóa chết `ui.urgentSound`.

## Test giữ cho đúng

- `tests/settings-ui/wiring-guard.test.ts`: mọi kênh giao diện gọi đều được đăng ký và preload cho qua; mọi khóa cài đặt có nơi đọc; mọi liên kết mở Cài đặt tới trang có thật. Ngoại lệ chỉ nằm trong `EXCEPTIONS`, kèm lý do, và test đỏ nếu ngoại lệ không còn cần.
- `tests/settings-ui/reset-scope.test.ts`, `tests/settings-ui/controls-effect.test.ts`; `tests/hardening/preload-allowlist.test.ts` được siết mẫu tìm.

## Để lại cho chủ vùng khác

- **Điều khiển máy** (`src/main/cu`): phím dừng chỉ kiểm trùng với 5 phím chính, không kiểm phím của các tính năng.
- **Chế độ làm việc**: "Đặt lại mục này" của Trợ lý không đặt lại `features.work.*` (chỉ "Đặt lại toàn bộ" làm), và tệp xuất cố ý không chứa.
- **Phím ghi nhanh**: `hotkeyReport` coi phím là bật theo `notes.enabled`, không xét `modules.notes`.
- **Kệ**: đường lùi cũ `shelf:*` trong `shelf/api.ts` không chạy được vì preload không cho qua (chỉ dùng khi feature `shf` không đăng ký).

## Còn lại, chưa sửa

- Khóa không có nút: `ui.haptics`, `ui.urgentSound`, `inbox.maskWhenSharing` (không ai đọc), `accent`, `ui.placement.pushWindows`, `startup.strictSafeMode`, `startup.checkHooks`, `notes.voice` (`features/note.ts` luôn coi là bật).
- Đặt lại trang Chung đưa ngôn ngữ về "theo Windows" và bật lại tự khởi động, vì đó là mặc định.
- "Giữ lời đã tải" nằm ở trang Thông báo nhưng được đặt lại cùng mục Nhạc. Mục Cập nhật không có nút đặt lại riêng.
- Lỗi khi bấm "Xóa bộ nhớ đệm" lời bài hát và mở cài đặt thông báo của Windows chưa hiện ra.

## Chưa kiểm được

- Cố ý không bấm: cài/gỡ hook, đăng nhập, tải giọng nói, chép thông báo Windows, điều khiển máy, xóa dữ liệu, thoát, ghi phím thật, kết nối lịch.
- Tự khởi động cùng Windows: bản chưa đóng gói không ghi, chỉ đọc mã.
- Ghi âm cuộc họp mới kiểm tới mức kênh trả lời, chưa thu bằng micro thật.
- Một lần quét trang Trợ lý trước khi sửa bị treo 30 giây rồi không lặp lại, và một lần app không tự đóng gọn; chưa rõ nguyên nhân.

## Bảng đầy đủ

### Chung

| Điều khiển | Kiểu | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|---|
| Ngôn ngữ | chọn | `language` | Đúng | chạy thật |  |
| Màn hình hiển thị | chọn | `display` | Đúng | chạy thật |  |
| Khởi động cùng Windows | công tắc | `autostart` | Đúng | chạy thật |  |
| Tiết kiệm pin | chọn | `powerSaver` | Đúng | chạy thật |  |
| Đặt lại mục này | nút | (mục Chung) | Sai → đã sửa | chạy thật; test | từng đụng cả thứ của Giao diện/Riêng tư; nay chỉ thứ có trên trang Chung |
| Đặt lại toàn bộ | nút | (mọi mục) | Sai → đã sửa | test | từng xóa thư mục ghi chú/xuất/ảnh chụp/chỉ mục, độ lệch lời bài hát, và tắt clipboard (tắt là mất lịch sử) |
| Xuất cấu hình / Nhập cấu hình | nút | (tệp JSON) | Thiếu âm thầm → đã sửa | test | bỏ sót focus, lnc, tasks, notes, clip, shelf, quick, startup, priv |

### Giao diện

| Điều khiển | Kiểu | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|---|
| Hiệu ứng kính lỏng | công tắc | `glass` | Đúng | chạy thật (trước và sau sửa) |  |
| Độ nhòe ánh sáng | số/trượt | `glassBlur` | Đúng | chạy thật (trước và sau sửa) |  |
| Độ đậm của kính | số/trượt | `glassTint` | Đúng | chạy thật (trước và sau sửa) |  |
| Độ phản quang viền | số/trượt | `glassShine` | Đúng | chạy thật (trước và sau sửa) |  |
| Màu theo ảnh bìa | công tắc | `artTint` | Nhãn dễ nhầm → đã sửa | chạy thật | đổi thành "Nền island theo ảnh bìa" |
| Rê chuột để bung | công tắc | `openOnHover` | Đúng | chạy thật (trước và sau sửa) |  |
| Bấm xuyên qua viên thuốc | công tắc | `passThrough` | Đúng | chạy thật (trước và sau sửa) |  |
| Hoạt ảnh | chọn | `motion` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Hỏi | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Agent | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Tập trung | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Ghi chú nhanh | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Clipboard | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Kệ tạm | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Hệ thống | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Lịch | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Hộp thư | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Điều khiển | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Lời bài hát | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Tab trên island: Công cụ nhanh | công tắc | `hiddenTabs` | Đúng | chạy thật (trước và sau sửa) |  |
| Cỡ chữ | số/trượt | `ui.textScale` | Đúng | chạy thật (trước và sau sửa) |  |
| Hai bong bóng | công tắc | `ui.bubbles` | Đúng | chạy thật (trước và sau sửa) |  |
| Vuốt hai ngón trên touchpad | công tắc | `ui.gestures.touchpad` | Đúng | chạy thật (trước và sau sửa) |  |
| Cuộn chuột để đổi âm lượng | công tắc | `ui.gestures.wheelVolume` | Đúng | chạy thật (trước và sau sửa) |  |
| Màn hình cảm ứng | công tắc | `ui.gestures.touch` | Đúng | chạy thật (trước và sau sửa) |  |
| Độ rộng | số/trượt | `ui.hotzone.widthPx` | Đúng | chạy thật (trước và sau sửa) |  |
| Độ cao | số/trượt | `ui.hotzone.heightPx` | Đúng | chạy thật (trước và sau sửa) |  |
| Độ trễ trước khi mở | số/trượt | `ui.hotzone.delayMs` | Đúng | chạy thật (trước và sau sửa) |  |
| Lệch ngang | số/trượt | `ui.placement.offsetX` | Đúng | chạy thật (trước và sau sửa) |  |
| Hạ thấp | số/trượt | `ui.placement.offsetY` | Đúng | chạy thật (trước và sau sửa) |  |
| Né webcam / notch | công tắc | `ui.placement.avoidNotch` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Island thông minh | công tắc | `smart.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Tự ẩn khi phát hiện đang chụp hoặc quay | công tắc | `smart.hideOnCapture` | Đúng | chạy thật (trước và sau sửa) |  |
| Thu thành orb khi chơi game | công tắc | `smart.orbOnGame` | Đúng | chạy thật (trước và sau sửa) |  |
| Thu thành orb khi trợ lý đang trao đổi mà island bỏ ghim | công tắc | `smart.orbOnAssistantUnpinned` | Đúng | chạy thật (trước và sau sửa) |  |
| Ẩn island khi ứng dụng khác toàn màn hình | công tắc | `peeks.avoidFullscreen` | Đúng | chạy thật (trước và sau sửa) |  |
| Cả trình duyệt và trình phát video | công tắc |  | Đúng | chỉ đọc (đang khóa lúc chạy) | khóa khi "Ẩn khi toàn màn hình" tắt |
| Hồ sơ ngữ cảnh | công tắc | `profiles.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Trình chiếu | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Họp | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Chơi game | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Xem phim | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Tập trung | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Ngủ | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Vắng mặt | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Bình thường | công tắc | `profiles.builtinPatch.<id>.enabled` | Không tác dụng → đã gỡ | chạy thật trước sửa; test | hồ sơ Bình thường là nền, không tắt được |
| Bật hồ sơ Pin yếu | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật hồ sơ Riêng tư khi chia sẻ | công tắc | `profiles.builtinPatch.<id>.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Vắng mặt sau | số/trượt | `profiles.builtinPatch.away.rule.idleMinutes` | Đúng | chạy thật (trước và sau sửa) |  |
| Pin yếu dưới | số/trượt | `profiles.builtinPatch.low-battery.rule.batteryBelow` | Đúng | chạy thật (trước và sau sửa) |  |
| Quét thư viện game | công tắc | `profiles.scanLibraries` | Đúng | chạy thật (trước và sau sửa) |  |
| Tóm tắt sau hồ sơ | công tắc | `profiles.aftercare` | Đúng | chạy thật (trước và sau sửa) |  |
| Cổ điển | nút |  | Đúng | chạy thật | đang chọn sẵn |
| Cực quang | nút | `theme` | Đúng | chạy thật |  |
| Rừng đêm | nút | `theme` | Đúng | chạy thật |  |
| Đưa Agent lên | nút | `tabOrder` | Đúng | chạy thật |  |
| Đưa Agent xuống | nút | `tabOrder` | Đúng | chạy thật |  |
| Theo Windows | nút |  | Đúng | chạy thật | đang chọn sẵn |
| Tối | nút | `ui.scheme` | Đúng | chạy thật |  |
| Sáng | nút | `ui.scheme` | Đúng | chạy thật |  |
| Trái | nút | `ui.placement.align` | Đúng | chạy thật |  |
| Giữa | nút | `ui.placement.align` | Đúng | chạy thật |  |
| Phải | nút | `ui.placement.align` | Đúng | chạy thật |  |
| Đặt lại vị trí | nút | `ui.placement.align` | Đúng | chạy thật |  |
| Chuyển Họp xuống dưới | nút | `profiles.priority` | Đúng | chạy thật |  |
| Nhân đôi hồ sơ Họp | nút | `profiles.custom` | Đúng | chạy thật |  |
| Bỏ vlc khỏi danh sách | nút | `profiles.playerApps` | Đúng | chạy thật |  |
| Chủ nhật | nút | `profiles.builtinPatch.sleep.rule.apps` | Đúng | chạy thật |  |
| Thứ hai | nút | `profiles.builtinPatch.sleep.rule.schedule.days` | Đúng | chạy thật |  |
| Thứ bảy | nút | `profiles.builtinPatch.sleep.rule.schedule.days` | Đúng | chạy thật |  |
| Tên tiến trình ứng dụng cần thêm | ô chữ | `smart.overrides` | Đúng | chạy thật |  |
| Thêm ứng dụng: Ứng dụng game | ô chữ | `profiles.gameApps` | Đúng | chạy thật |  |
| Thêm ứng dụng: Trình phát phim | ô chữ | `profiles.playerApps` | Đúng | chạy thật |  |
| Thêm ứng dụng: Ứng dụng họp | ô chữ | `profiles.meetingApps` | Đúng | chạy thật |  |
| Giao diện | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Island thông minh | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Hồ sơ | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Hoàng hôn (Chủ đề màu) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Hoa hồng (Chủ đề màu) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Đơn sắc (Chủ đề màu) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Danh sách ứng dụng không làm island ẩn khi toàn màn hình | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Ví dụ: Livestream | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| obs64, streamlabs | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Tạo hồ sơ | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ ba (Ngày áp dụng) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ tư (Ngày áp dụng) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ năm (Ngày áp dụng) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ sáu (Ngày áp dụng) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Khôi phục tất cả hồ sơ dựng sẵn | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Đặt lại mục này (Giao diện, Island thông minh, Hồ sơ) | nút |  | Sai → đã sửa | chạy thật; test | mục Giao diện từng bỏ sót cách dùng, tab, vị trí, vùng rê, cử chỉ |
| Hồ sơ: các ô chọn hành vi (6 ô × 10 hồ sơ) và "Ẩn nội dung riêng tư" | chọn/công tắc | `profiles.builtinPatch.<id>` | Đúng | chạy thật (nháp); lưu: test | chỉ đổi bản nháp, lưu khi bấm Lưu thay đổi |
| Hồ sơ: Lưu thay đổi | nút | `profiles.builtinPatch.<id>` | Sai → đã sửa | test | lưu cả hồ sơ dựng sẵn nên luôn bị coi là đã tùy chỉnh; nay chỉ lưu phần khác |
| Hồ sơ: phím tắt | phím tắt | `profiles.hotkey` | Sai → đã sửa | test | danh sách trùng phím thiếu và đọc phím tập trung nhầm chỗ |
| Hồ sơ: chuyển lên/xuống, nhân đôi, bỏ ứng dụng | nút | `profiles.priority/custom/…Apps` | Đúng | chạy thật |  |
| Tab trên island: lên/xuống | nút | `tabOrder` | Đúng | chạy thật |  |
| Island thông minh: chế độ từng ứng dụng, Bỏ | chọn/nút | `smart.overrides` | Đúng | thêm: chạy thật; đổi/bỏ: chỉ đọc |  |

### Tính năng

| Điều khiển | Kiểu | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|---|
| Theo dõi Claude Code | công tắc | `modules.agents` | Đúng | chạy thật (trước và sau sửa) |  |
| Nhạc / video | công tắc | `modules.media` | Đúng | chạy thật (trước và sau sửa) |  |
| Tự chọn phiên đang phát | công tắc | `ent.media.autoPrimary` | Đúng | chạy thật (trước và sau sửa) |  |
| Tô theo màu ảnh bìa | công tắc | `ent.media.tintFromCover` | Nhãn dễ nhầm → đã sửa | chạy thật (trước và sau sửa) | trùng nghĩa với công tắc ở Giao diện |
| Tóm tắt tin khi tạm dừng | công tắc | `ent.movie.summaryOnPause` | Đúng | chạy thật (trước và sau sửa) |  |
| Cuộc gọi / họp | công tắc | `modules.calls` | Đúng | chạy thật (trước và sau sửa) |  |
| Hiệu năng máy | công tắc | `modules.system` | Đúng | chạy thật (trước và sau sửa) | nút Đặt lại của mục này từng nằm sai chỗ, đã chuyển |
| Cảnh báo CPU từ | số/trượt | `cpuThreshold` | Đúng | chạy thật (trước và sau sửa) |  |
| Cảnh báo RAM từ | số/trượt | `ramThreshold` | Đúng | chạy thật (trước và sau sửa) |  |
| Đồng hồ tập trung | công tắc | `modules.pomodoro` | Đúng | chạy thật (trước và sau sửa) |  |
| Phiên tập trung | số/trượt | `focusMinutes` | Đúng | chạy thật (trước và sau sửa) |  |
| Giờ nghỉ | số/trượt | `breakMinutes` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật phiên tập trung | công tắc | `focus.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Không làm phiền khi tập trung | công tắc | `focus.muteNotifications` | Đúng | chạy thật (trước và sau sửa) |  |
| Tự vào giờ nghỉ | công tắc | `focus.autoBreak` | Đúng | chạy thật (trước và sau sửa) |  |
| Gợi ý việc cần làm | công tắc | `focus.askTask` | Đúng | chạy thật (trước và sau sửa) |  |
| Hiện thống kê tuần | công tắc | `focus.weeklyStats` | Đúng | chạy thật (trước và sau sửa) |  |
| Mục tiêu mỗi ngày | số/trượt | `focus.dailyGoalMin` | Đúng | chạy thật (trước và sau sửa) |  |
| Ghi chú nhanh | công tắc | `modules.notes` | Không tác dụng → đã sửa | chạy thật (trước và sau sửa); test | như Clipboard, với `notes.enabled` |
| Gắn thẻ theo ứng dụng đang dùng | công tắc | `notes.autoTagApp` | Đúng | chạy thật (trước và sau sửa) |  |
| Lịch sử clipboard | công tắc | `modules.clipboard` | Không tác dụng → đã sửa | chạy thật (trước và sau sửa); test | bật module mà `clip.enabled` tắt thì không ghi gì; nay bật cả hai |
| Bật lịch sử clipboard | công tắc | `clip.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Số mục tối đa | số/trượt |  | Đúng | chỉ đọc (đang khóa lúc chạy) |  |
| Thời gian giữ | chọn |  | Đúng | chỉ đọc (đang khóa lúc chạy) |  |
| Lưu ra đĩa (mã hóa) | công tắc |  | Đúng | chỉ đọc (đang khóa lúc chạy) |  |
| Chuỗi giống mật khẩu | công tắc |  | Đúng | chỉ đọc (đang khóa lúc chạy) |  |
| Mã OTP và mã xác minh | công tắc |  | Đúng | chỉ đọc (đang khóa lúc chạy) |  |
| Khóa và bí mật | công tắc |  | Đúng | chỉ đọc (đang khóa lúc chạy) |  |
| Trợ lý AI (Claude/Codex) + giọng nói | công tắc | `modules.assistant` | Đúng | chạy thật (trước và sau sửa) |  |
| Theo dõi Codex | công tắc | `modules.codex` | Đúng | chạy thật (trước và sau sửa) |  |
| Lịch & cuộc họp | công tắc | `modules.calendar` | Đúng | chạy thật (trước và sau sửa) |  |
| Nhắc trước giờ họp | số/trượt | `calendar.remindMin` | Không tác dụng → đã gỡ | chạy thật trước sửa; test | `calendar.remindMin` bị `reminders.offsets` thay thế; giữ khóa cũ để chuyển đổi |
| Tải lại mỗi | số/trượt | `calendar.refreshMin` | Đúng | chạy thật (trước và sau sửa) |  |
| Ẩn tiêu đề khi bật chế độ riêng tư | công tắc | `calendar.hideTitlesPrivate` | Đúng | chạy thật (trước và sau sửa) |  |
| Không làm phiền khi đang họp | công tắc | `calendar.dndInMeeting` | Đúng | chạy thật (trước và sau sửa) |  |
| Thêm mốc nhắc (số phút trước giờ họp) | số/trượt |  | Đúng | chạy thật (trước và sau sửa) | ô nháp, lưu khi bấm Thêm mốc |
| Tôn trọng nhắc của sự kiện | công tắc | `calendar.reminders.respectAlarms` | Đúng | chạy thật (trước và sau sửa) |  |
| Leo thang với sự kiện quan trọng | công tắc | `calendar.reminders.escalate` | Đúng | chạy thật (trước và sau sửa) |  |
| Họp vượt mọi hồ sơ | công tắc | `calendar.reminders.meetingBreaksProfiles` | Đúng | chạy thật (trước và sau sửa) |  |
| Thời gian di chuyển hoặc chuẩn bị | số/trượt | `calendar.reminders.travelMin` | Đúng | chạy thật (trước và sau sửa) |  |
| Thẻ Chuẩn bị trước họp | công tắc | `calendar.prepareCard` | Đúng | chạy thật (trước và sau sửa) |  |
| Gợi ý sau họp | công tắc | `calendar.afterMeetingHints` | Đúng | chạy thật (trước và sau sửa) |  |
| Điều khiển nhanh | công tắc | `modules.controls` | Đúng | chạy thật (trước và sau sửa) |  |
| Quét lại mạng Wi-Fi | công tắc | `controls.wifiScan` | Đúng | chạy thật (trước và sau sửa) |  |
| Âm lượng từng ứng dụng | công tắc | `controls.appVolumes` | Đúng | chạy thật (trước và sau sửa) |  |
| Hộp thư tổng hợp | công tắc | `modules.inbox` | Đúng | chạy thật (trước và sau sửa) |  |
| Hồ sơ làm việc | công tắc | `modules.profile` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Launcher | công tắc | `lnc.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Lập chỉ mục tệp | công tắc | `lnc.indexFiles` | Đúng | chạy thật (trước và sau sửa) |  |
| Quét cả ổ đĩa | công tắc | `lnc.scanDrives` | Đúng | chạy thật (trước và sau sửa) |  |
| Ứng dụng | công tắc | `lnc.sources.apps` | Đúng | chạy thật (trước và sau sửa) |  |
| Tệp | công tắc | `lnc.sources.files` | Đúng | chạy thật (trước và sau sửa) |  |
| Lệnh | công tắc | `lnc.sources.commands` | Đúng | chạy thật (trước và sau sửa) |  |
| Hộp thư | công tắc | `lnc.sources.inbox` | Đúng | chạy thật (trước và sau sửa) |  |
| Lịch | công tắc | `lnc.sources.calendar` | Đúng | chạy thật (trước và sau sửa) |  |
| Ghi chú | công tắc | `lnc.sources.notes` | Đúng | chạy thật (trước và sau sửa) |  |
| Clipboard | công tắc | `lnc.sources.clipboard` | Đúng | chạy thật (trước và sau sửa) |  |
| Việc cần làm | công tắc | `lnc.sources.tasks` | Đúng | chạy thật (trước và sau sửa) |  |
| Tính toán | công tắc | `lnc.sources.calc` | Đúng | chạy thật (trước và sau sửa) |  |
| Đổi đơn vị | công tắc | `lnc.sources.units` | Đúng | chạy thật (trước và sau sửa) |  |
| Múi giờ | công tắc | `lnc.sources.zones` | Đúng | chạy thật (trước và sau sửa) |  |
| Tìm web | công tắc | `lnc.sources.web` | Đúng | chạy thật (trước và sau sửa) |  |
| Giao cho agent | công tắc | `lnc.sources.agent` | Đúng | chạy thật (trước và sau sửa) |  |
| Hẹn giờ | công tắc | `lnc.sources.timer` | Đúng | chạy thật (trước và sau sửa) |  |
| Bản nháp | công tắc | `lnc.sources.draft` | Đúng | chạy thật (trước và sau sửa) |  |
| Ưu tiên mục hay dùng | công tắc | `lnc.frecency` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Việc cần làm | công tắc | `tasks.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Google Tasks | công tắc | `tasks.google` | Đúng | chạy thật (trước và sau sửa) |  |
| Microsoft To Do | công tắc | `tasks.microsoft` | Đúng | chạy thật (trước và sau sửa) |  |
| Hiện trong tab Hôm nay | công tắc | `tasks.showInToday` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật lời nhắc | công tắc | `tasks.remindersEnabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Nhắc theo ứng dụng | công tắc | `tasks.appReminders` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Shelf | công tắc | `shelf.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Tự dọn bản sao sau | chọn | `shelf.autoCleanMinutes` | Đúng | chạy thật (trước và sau sửa) |  |
| Không sao chép tệp lớn hơn | chọn | `shelf.maxCopyMB` | Đúng | chạy thật (trước và sau sửa) |  |
| Hiện dung lượng | công tắc | `shelf.showSize` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Chọn màu | công tắc | `quick.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Chụp màn hình | công tắc | `quick.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Đồng hồ nhiều múi giờ | công tắc | `quick.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Đổi đơn vị | công tắc | `quick.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Mở terminal | công tắc | `quick.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Hôm nay | công tắc | `quick.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Chuyển repo | công tắc | `quick.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Chuẩn bị họp | công tắc | `quick.enabled` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật điều khiển máy | công tắc |  | Đúng | chỉ đọc | cố ý không bấm (điều khiển chuột/phím) |
| Xóa mốc 2 phút trước | nút | `calendar.reminders.offsets` | Đúng | chạy thật |  |
| Thêm mốc | nút |  | Đúng | chạy thật | ô trống nên chỉ nhắc nhập số |
| Mặc định (10, 2, đúng giờ) | nút | `calendar.reminders.offsets` | Đúng | chạy thật |  |
| Thứ Bảy | nút | `calendar.workHours.days` | Đúng | chạy thật |  |
| Chủ nhật | nút | `calendar.workHours.days` | Đúng | chạy thật |  |
| Giữ đường dẫn | nút |  | Đúng | chạy thật | đang chọn sẵn |
| Sao chép | nút | `shelf.mode` | Đúng | chạy thật |  |
| Lập trình | nút | `quick.groups` | Đúng | chạy thật |  |
| Sáng tạo | nút | `quick.groups` | Đúng | chạy thật |  |
| Bỏ UTC | nút | `quick.clocks` | Đúng | chạy thật |  |
| Chặn thông báo từ ứng dụng | ô chữ | `focus.blockApps` | Đúng | chạy thật |  |
| Thư mục ghi chú | ô chữ | `notes.dir` | Đúng | chạy thật |  |
| Thư mục xuất nhanh | ô chữ | `notes.exportDir` | Đúng | chạy thật |  |
| Thêm ứng dụng | ô chữ | `clip.excludedApps` | Đúng | chạy thật |  |
| Microsoft Application (client) ID | ô chữ | `calendar.msClientId` | Đúng | chạy thật | chỉ lưu khi bấm Kết nối |
| Đường dẫn thư mục cần thêm | ô chữ | `lnc.folders` | Đúng | chạy thật |  |
| Ví dụ Asia/Tokyo | ô chữ | `quick.clocks` | Đúng | chạy thật |  |
| Mặc định: Ảnh › AgentIsland | ô chữ | `quick.shotDir` | Đúng | chạy thật |  |
| Link iCal bí mật | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Màu (Link iCal bí mật) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Tên lịch (Link iCal bí mật) | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa mốc 10 phút trước (Mốc nhắc mặc định) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa mốc Đúng giờ (Mốc nhắc mặc định) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ Hai (Ngày làm việc) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ Ba (Ngày làm việc) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ Tư (Ngày làm việc) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ Năm (Ngày làm việc) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thứ Sáu (Ngày làm việc) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Mở mục Kết nối Google Calendar | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Google Client ID | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Google Client secret | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kết nối Google Calendar | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Mở mục Kết nối Microsoft Outlook | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kết nối Microsoft Outlook | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Mở mục Kết nối CalDAV | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Địa chỉ máy chủ CalDAV (https) | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Tài khoản | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Mật khẩu ứng dụng | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kết nối CalDAV | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thêm thư mục | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa lịch sử | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Dựng lại chỉ mục | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Văn phòng | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Học sinh, sinh viên | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Chơi game | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xem phim, nghe nhạc | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Chọn thư mục | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Dùng mặc định | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Đặt lại mục này (6 nút) | nút |  | Sai → đã sửa | chạy thật 4, test 2 | "Đồng hồ" từng tắt cả Ghi chú và Clipboard; Lịch và Điều khiển đã ẩn lúc chạy nên chỉ có test |
| Lịch: màu, bật/tắt, xóa từng lịch | nút/công tắc | (kho lịch) | Lỗi im lặng → đã sửa | chỉ đọc | lỗi khi lưu nay hiện ra |
| Ghi chú: phím ghi nhanh; Launcher: phím mở | phím tắt | `notes.quickHotkey, launcherHotkey` | Đúng | chỉ đọc |  |
| Đồng hồ: bỏ múi giờ; Clipboard: thêm/bỏ ứng dụng; Kệ: Sao chép | nút | `quick.clocks, clip.excludedApps, shelf.mode` | Đúng | chạy thật |  |

### Thông báo

| Điều khiển | Kiểu | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|---|
| Tự thu lại sau | số/trượt | `collapseSec` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật module Thông báo | công tắc | `modules.notifications` | Đúng | chạy thật (trước và sau sửa) |  |
| Chép thông báo Windows | công tắc |  | Đúng | chỉ đọc | cố ý không bấm (xin quyền đọc thông báo của máy) |
| Hiện nội dung thông báo | công tắc | `notifications.showBody` | Đúng | chạy thật (trước và sau sửa) |  |
| Tin ưu tiên vượt Không làm phiền | công tắc | `notifications.vipBreakDnd` | Đúng | chạy thật (trước và sau sửa) |  |
| Tóm tắt tin bị lỡ | công tắc | `notifications.missedSummary` | Đúng | chạy thật (trước và sau sửa) |  |
| Nhắc việc vượt Không làm phiền | công tắc | `notifications.remindersBreakDnd` | Đúng | chạy thật (trước và sau sửa) |  |
| Bật Peeks | công tắc | `modules.peeks` | Đúng | chạy thật (trước và sau sửa) |  |
| Cắm / rút sạc | công tắc | `peeks.power` | Đúng | chạy thật (trước và sau sửa) |  |
| Đổi thiết bị âm thanh | công tắc | `peeks.audio` | Đúng | chạy thật (trước và sau sửa) |  |
| Caps Lock / Num Lock | công tắc | `peeks.locks` | Đúng | chạy thật (trước và sau sửa) |  |
| Âm lượng & tắt tiếng | công tắc | `peeks.volume` | Đúng | chạy thật (trước và sau sửa) |  |
| Thời gian hiện | số/trượt | `peeks.showMs` | Sai → đã sửa | chạy thật (trước và sau sửa); test | 2,5 giây từng hiện là 3; bước trượt 0,5 |
| Giữ lời đã tải | số/trượt | `media.lyricsCacheDays` | Đúng | chạy thật (trước và sau sửa) |  |
| Lưu tin sau khi tắt ứng dụng | công tắc |  | Đúng | chạy thật (trước và sau sửa) | mở hộp xác nhận trước khi lưu |
| Giữ tin nhắn trong | số/trượt | `inbox.retentionDaysMessages` | Đúng | chạy thật (trước và sau sửa) |  |
| Giữ lịch và lời mời trong | số/trượt | `inbox.retentionDaysCalendar` | Đúng | chạy thật (trước và sau sửa) |  |
| Số tin tối đa | số/trượt | `inbox.maxItems` | Đúng | chạy thật (trước và sau sửa) |  |
| Hiện đầy đủ nội dung nhạy cảm | công tắc | `inbox.showSensitive` | Đúng | chạy thật (trước và sau sửa) |  |
| Teams | nút | `notifications.vipList` | Đúng | chạy thật |  |
| Outlook | nút | `notifications.vipList` | Đúng | chạy thật |  |
| Không chép từ các app | ô chữ | `notifications.mutedApps` | Đúng | chạy thật |  |
| App hoặc người gửi ưu tiên | ô chữ | `notifications.vipList` | Đúng | chạy thật |  |
| Người quan trọng (VIP) | ô chữ | `inbox.vipNames` | Đúng | chạy thật |  |
| Từ khóa quan trọng | ô chữ | `inbox.keywords` | Đúng | chạy thật |  |
| Từ khóa nhạy cảm | ô chữ | `inbox.sensitiveKeywords` | Đúng | chạy thật |  |
| Thông báo | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Peeks, toàn màn hình & lời bài hát | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Hộp thư | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Zalo (App hoặc người gửi ưu tiên) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Slack (App hoặc người gửi ưu tiên) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Bật lời bài hát… (Module Lời bài hát đang tắt (mặc định).) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa bộ nhớ đệm (Bộ nhớ đệm) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa toàn bộ hộp thư | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thông báo: các công tắc khi lưu lỗi; Gửi thông báo thử; Thử (Peeks) | nút |  | Lỗi im lặng → đã sửa | chỉ đọc | lỗi nay hiện ra |
| Đặt lại mục này (Thông báo, Hộp thư) | nút |  | Đúng | chạy thật |  |

### Trợ lý AI

| Điều khiển | Kiểu | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|---|
| Model mặc định | chọn | `assistant.defaultModel*` | Đúng | chạy thật |  |
| Tự động chọn model | công tắc |  | Đúng | chạy thật | lưu ở tùy chọn cục bộ của giao diện, không ở config.json |
| Hiện token và chi phí | công tắc |  | Đúng | chạy thật | lưu ở tùy chọn cục bộ của giao diện, không ở config.json |
| Cho phép tra web (chỉ đọc) | công tắc | `assistantWeb` | Đúng | chạy thật |  |
| Kèm trạng thái agent | công tắc | `assistantWithAgents` | Đúng | chạy thật |  |
| Cho phép đưa tin hộp thư vào ngữ cảnh | công tắc | `assistant.inboxContext` | Đúng | chạy thật |  |
| Cho phép đưa "ghi nhớ" vào ngữ cảnh | công tắc | `assistant.memoryContext` | Đúng | chạy thật |  |
| Tự làm khi được giao | công tắc | `assistant.autoAct` | Đúng | chạy thật |  |
| Quyền khi trợ lý làm việc | chọn | `assistant.workLevel` | Đúng | chạy thật |  |
| Khi trợ lý làm việc thật, dùng | chọn | `assistant.workModel` | Đúng | chạy thật |  |
| Giới hạn token / ngày | số/trượt | `assistantDailyTokens` | Đúng | chạy thật |  |
| Thời gian chờ tối đa | số/trượt | `assistant.timeoutSec` | Đúng | chạy thật |  |
| Bật Chế độ làm việc | công tắc | `work.enabled` | Đúng | chạy thật |  |
| Thời gian tối đa (phút) | số/trượt | `work.maxMinutes` | Đúng | chạy thật |  |
| Số bước tối đa | số/trượt | `work.maxSteps` | Đúng | chạy thật |  |
| Số ảnh chụp tối đa | số/trượt | `work.maxScreenshots` | Đúng | chạy thật |  |
| Chờ duyệt tối đa (giây) | số/trượt | `work.approvalSec` | Đúng | chạy thật |  |
| Dùng cấu hình Claude Code của bạn (CLAUDE.md, kỹ năng, quy tắc) | công tắc | `work.userConfig` | Đúng | chạy thật |  |
| Nạp thêm máy chủ MCP của bạn | công tắc | `work.userMcp` | Đúng | chạy thật |  |
| Engine nhận dạng | chọn | `voiceEngine` | Đúng | chạy thật |  |
| Micro | chọn | `voiceMic` | Đúng | chạy thật |  |
| Lọc tiếng ồn | công tắc | `voiceNoise` | Đúng | chạy thật |  |
| Ngôn ngữ nói | chọn | `voiceLang` | Đúng | chạy thật |  |
| Đọc to câu trả lời | công tắc | `speak` | Đúng | chạy thật |  |
| Nói chen ngang | công tắc | `bargeIn` | Đúng | chạy thật |  |
| Chất lượng nhận dạng | chọn | `voiceQuality` | Đúng | chạy thật |  |
| Tăng tốc bằng GPU NVIDIA | công tắc | `voiceGpu` | Đúng | chạy thật |  |
| Allow / Deny ngay trên island | công tắc | `approveFromIsland` | Đúng | chạy thật |  |
| Tự duyệt lệnh an toàn | công tắc | `agents.safeList.enabled` | Đúng | chạy thật |  |
| Ghi nhật ký quyết định | công tắc | `agents.decisionLog.enabled` | Đúng | chạy thật |  |
| Giữ nhật ký (ngày) | số/trượt | `agents.decisionLog.keepDays` | Đúng | chạy thật |  |
| Kết quả | chọn |  | Đúng | chạy thật | bộ lọc nhật ký, không lưu |
| Agent | chọn |  | Đúng | chạy thật | bộ lọc nhật ký, không lưu |
| Phạm vi mặc định | chọn | `agents.rules.defaultScope` | Đúng | chạy thật |  |
| Hạn mặc định | chọn | `agents.rules.defaultExpiry` | Đúng | chạy thật |  |
| Báo cả khi agent chạy xong mà không cần tôi | công tắc | `agents.notify.onDone` | Đúng | chạy thật |  |
| Tóm tắt khi xong một lượt | công tắc | `agents.insight.completionSummary` | Đúng | chạy thật |  |
| Cảnh báo cửa sổ ngữ cảnh | số/trượt | `agents.insight.contextWarnPct` | Đúng | chạy thật |  |
| Cảnh báo hạn mức | công tắc | `agents.insight.usageWarn` | Đúng | chạy thật |  |
| Phát hiện bất thường | công tắc | `agents.insight.anomaly.enabled` | Đúng | chạy thật |  |
| Số lần lệnh lỗi liên tiếp | số/trượt | `agents.insight.anomaly.repeatFail` | Đúng | chạy thật |  |
| Chạy lâu không tiến triển (phút) | số/trượt | `agents.insight.anomaly.longRunMin` | Đúng | chạy thật |  |
| Âm báo khi agent cần bạn | công tắc | `sound` | Đúng | chạy thật |  |
| Coi là im lặng sau | số/trượt | `staleSec` | Đúng | chạy thật |  |
| Ẩn phiên đã kết thúc sau | số/trượt | `agents.sessions.hideOlderHours` | Đúng | chạy thật |  |
| Duyệt quyền Codex từ island | công tắc | `codex.permissions` | Đúng | chạy thật |  |
| Đọc giới hạn dùng của Codex | công tắc | `codex.readUsage` | Đúng | chạy thật |  |
| Kết thúc phiên Codex sau khi im lặng | số/trượt | `codex.quietMin` | Đúng | chạy thật |  |
| Theo dõi OpenCode | công tắc | `agents.adapters.opencode` | Đúng | chạy thật |  |
| Theo dõi Aider | công tắc | `agents.adapters.aider` | Đúng | chạy thật |  |
| Bật môi trường từ xa | công tắc | `agents.remote.enabled` | Đúng | chạy thật |  |
| Chế độ mạng WSL2 | chọn | `agents.remote.wslMode` | Đúng | chạy thật |  |
| Loại môi trường (thêm môi trường từ xa) | chọn |  | Đúng | chạy thật |  |
| Bật duyệt quyền từ điện thoại | công tắc | `pairing.enabled` | Đúng | chạy thật |  |
| Giao diện mạng | chọn | `pairing.iface` | Sai → đã sửa | chạy thật; test | đổi xong hiện giá trị cũ; nay hiện ngay, lỗi thì trả lại |
| Cho phép lệnh nguy hiểm từ điện thoại | công tắc |  | Đúng | chạy thật | bật thì hiện hộp cảnh báo, xác nhận mới lưu (đọc PhoneView.tsx); bước xác nhận chưa bấm |
| Giữ nhật ký ghép đôi | chọn | `pairing.logKeepDays` | Đúng | chạy thật |  |
| Lọc theo loại | chọn |  | Đúng | chạy thật | bộ lọc nhật ký, không lưu |
| CLI | nút |  | Đúng | chạy thật | đang chọn sẵn |
| Hỏi từng việc | nút |  | Đúng | chạy thật | đang chọn sẵn |
| Tự sửa tệp | nút | `work.level` | Đúng | chạy thật |  |
| Tự chọn: Claude, rồi Codex | nút |  | Đúng | chạy thật | đang chọn sẵn |
| Luôn dùng Codex | nút | `work.provider` | Đúng | chạy thật |  |
| Mặc định của công cụ | nút | `work.effort` | Đúng | chạy thật |  |
| low | nút | `work.effort` | Đúng | chạy thật |  |
| Thêm ghi nhớ | ô chữ | (kho ghi nhớ) | Đúng | chạy thật | chỉ gõ, chưa kiểm việc lưu |
| Model của Chế độ làm việc (để trống = mặc định | ô chữ | `work.model` | Đúng | chạy thật |  |
| Kết nối & model | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Chế độ làm việc | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Giọng nói | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Agent | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Claude Code | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Codex | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Agent khác | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Từ xa & điện thoại | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Cài đặt và đăng nhập (Nhà cung cấp) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Đường dẫn Claude CLI (Nhà cung cấp) | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Đường dẫn Codex CLI (Nhà cung cấp) | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kiểm tra lại (Nhà cung cấp) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| API key (Cách kết nối Claude) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Ví dụ: Tôi thích câu trả lời ngắn gọn (Ghi nhớ của trợ lý) | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa lịch sử (Xóa lịch sử trò chuyện) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Toàn quyền trong phiên (Mức quyền mặc định) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Luôn dùng Claude Code (Công cụ chạy Chế độ làm việc) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| medium (Mức suy nghĩ) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| high (Mức suy nghĩ) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| xhigh (Mức suy nghĩ) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| max (Mức suy nghĩ) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xác nhận một lần (Dùng khóa API cho điều khiển máy (tính phí)) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Tải về (≈ 1.3 GB) (Nhận dạng giọng nói) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kiểm tra lại (Đang dùng) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thử mic | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Tải về (Giọng đọc tiếng Việt (offline)) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Tùy chỉnh danh sách | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xuất JSON | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa nhật ký | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa phím tắt: Phím tắt “nhảy tới phiên cần tôi” | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Cài hook (Cài đặt hook Claude Code) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Cài hook (Cài đặt hook Codex) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Gỡ (Cài đặt hook Codex) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kiểm tra (Kiểm tra kết nối Codex) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Làm mới (Giới hạn dùng) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Làm mới trạng thái các agent (Kiểm tra lại các agent) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Ví dụ: WSL: Ubuntu | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Tạo và sinh kịch bản | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Ghép thiết bị mới | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Tìm theo tên thiết bị hoặc địa chỉ | ô chữ |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| API key: lưu / xóa | ô chữ/nút | (kho khóa của Windows) | Đúng | chỉ đọc; kênh có trong test nối dây | chỉ hiện ở chế độ API key |
| Tải danh sách model từ API | nút |  | Không tác dụng → đã sửa | chạy thật (gọi kênh); test | preload chặn `assistant:models` nên nút luôn lỗi |
| Agent khác: Cài hook cho Gemini/Cursor/Copilot; mở tài liệu | nút/liên kết |  | Đúng | chỉ đọc | cố ý không bấm |
| Biểu tượng ứng dụng của agent (hiển thị) | — |  | Không tác dụng → đã sửa | chạy thật (gọi kênh); test | preload chặn `app:icons` |
| Agent: phím "nhảy tới phiên cần tôi" | phím tắt | `agents.sessions.nextNeedsHotkey` | Sai → đã sửa | xóa: chạy thật; kiểm trùng: test | danh sách trùng phím thiếu |
| Đặt lại mục này (Trợ lý, Agent) | nút |  | Đúng | Trợ lý: chạy thật; Agent: chỉ đọc | không gồm Chế độ làm việc (xem phần chủ khác) |

### Phím tắt

| Điều khiển | Kiểu | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|---|
| Nhấn Ctrl hai lần để bung / thu | công tắc | `doubleCtrl` | Đúng | chạy thật |  |
| Nghe ngay khi mở bóng | công tắc | `orbchat.listen` | Đúng | chạy thật |  |
| Xóa phím tắt: Bung / thu island | nút | `hotkey` | Đúng | chạy thật |  |
| Xóa phím tắt: Mở trợ lý | nút | `assistantHotkey` | Đúng | chạy thật |  |
| Xóa phím tắt: Nói để ra lệnh | nút | `voiceHotkey` | Đúng | chạy thật |  |
| Xóa phím tắt: Phím tắt Trò chuyện với AI ( | nút | `orbchat.enabled` | Đúng | chạy thật |  |
| Xóa phím tắt: Tìm nhanh (launcher) | nút | `launcherHotkey` | Đúng | chạy thật |  |
| 5 ô ghi phím (bung/thu, trợ lý, nói, trò chuyện, launcher) | phím tắt | `hotkey, assistantHotkey, voiceHotkey, orbchat.hotkey, launcherHotkey` | Đúng | xóa phím: chạy thật; ghi phím: chỉ đọc |  |
| Tìm nhanh (launcher) khi Launcher tắt | phím tắt | `launcherHotkey` | Nhãn dễ nhầm → đã sửa | chỉ đọc | nay ghi rõ Launcher đang tắt |
| Trạng thái phím, Thử phím | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Đặt lại mục này | nút |  | Thiếu → đã sửa | chạy thật; test | thêm Ctrl hai lần |

### Riêng tư

| Điều khiển | Kiểu | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|---|
| Lưu bản rút gọn của prompt | công tắc | `storePrompt` | Đúng | chạy thật (trước và sau sửa) |  |
| Chế độ riêng tư | công tắc | `privacyMode` | Đúng | chạy thật (trước và sau sửa) |  |
| Ẩn island khỏi ảnh chụp / quay màn hình | công tắc | `hideFromCapture` | Đúng | chạy thật (trước và sau sửa) |  |
| Giữ tệp trên Kệ khi mở lại app | công tắc | `shelfKeep` | Đúng | chạy thật (trước và sau sửa) |  |
| Số phút giữ mã xác thực, từ 1 đến 30 | số/trượt | `priv.otpTtlMin` | Đúng | chạy thật (trước và sau sửa) |  |
| Che số và mã khi chia sẻ màn hình | công tắc | `priv.maskOnShare` | Đúng | chạy thật (trước và sau sửa) |  |
| Làm mới danh sách | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xuất dữ liệu | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xóa toàn bộ dữ liệu của tôi | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Đặt lại mục này | nút |  | Thiếu → đã sửa | bấm thật khi không có gì khác mặc định; test | thêm Kệ, che mã, thời hạn mã |
| Mở trang cài đặt: … (39 nút) | nút |  | Đúng | test | mọi đích đều là trang có thật |

### Giới thiệu

| Điều khiển | Kiểu | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|---|
| Tự kiểm tra định kỳ | công tắc | `modules.updater` | Đúng | chạy thật |  |
| Nhận bản thử nghiệm | công tắc | `updates.allowPrerelease` | Đúng | chạy thật |  |
| Cổng kết nối cục bộ | số/trượt | `port` | Đúng | chạy thật |  |
| Kèm nhật ký gần đây | công tắc |  | Đúng | chạy thật | chỉ là tùy chọn của lần xuất báo cáo, không lưu |
| Chạy lại (Hướng dẫn làm quen) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Mở (Thư mục dữ liệu) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Thoát (Thoát Agent Island) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kiểm tra ngay | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Nâng cao | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Mở (Thư mục nhật ký) | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Sức khỏe & chẩn đoán | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Làm mới | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Ẩn xem trước | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Xuất báo cáo chẩn đoán… | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Khắc phục sự cố | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kiểm tra tất cả | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kiểm tra tự động | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |
| Kiểm tra sau 5 giây | nút |  | Đúng | chỉ đọc; kênh có trong test nối dây |  |

### Hướng dẫn làm quen (onboarding)

| Lựa chọn | Khóa | Loại | Đã kiểm | Ghi chú |
|---|---|---|---|---|
| Ngôn ngữ | `language` | Đúng | test |  |
| Giao diện sáng/tối, độ trễ rê chuột | `ui.scheme`, `ui.hotzone` | Đúng | test |  |
| Âm báo | `sound` | Đúng | test | bỏ việc ghi thêm khóa chết `ui.urgentSound` |
| Nhóm người dùng (preset) | `modules`, `tabOrder`… | Đúng | test |  |
| Kết nối thông báo, lịch, hook | `modules.notifications`, `notifications.mirrorConsent`… | Đúng | chỉ đọc | không bấm trên máy thật |
