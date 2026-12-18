# Onboarding+ (nhánh feat/onboarding-plus)

Mục tiêu: sau khi cài, màn đầu tiên là hướng dẫn làm quen để người dùng chọn theo nhu cầu và kết nối nhanh những thứ cần thiết.

## Luồng lần chạy đầu (đã kiểm bằng chạy thật, userData tạm)

- `src/main/index.ts` cuối `boot()`: `!onboarded` → `openSettings("#welcome")`. Island hiện trước (ưu tiên số 1 của khởi động), cửa sổ làm quen hiện
  ~0,3 s sau đó, `document.hasFocus() === true`, focus ở tiêu đề bước 1, đặt dưới vùng island (y = 72) nên island không che.
- Trình cài NSIS (`oneClick: false`) có trang kết thúc với ô "Chạy Agent Island" (mặc định tích); đã ghi rõ `runAfterFinish: true` ở `electron-builder.yml`.
- Đóng cửa sổ bằng nút X ở lần đầu cũng ghi `onboarded:true` (như nút Thoát) để không hiện lại mỗi lần mở máy; xem lại ở Cài đặt › Giới thiệu › Hướng dẫn làm quen › Chạy lại.
- Chưa kiểm được bằng trình cài thật (cần đóng gói + chạy NSIS trên máy sạch): phần đó chỉ kiểm bằng đọc cấu hình.

## Sáu bước (`src/renderer/onboarding/model.ts`, máy trạng thái thuần)

1. Chào + ngôn ngữ · 2. Bạn làm gì? (nhiều nhóm, "Chọn tất cả", tóm tắt "Sẽ hiện các tab") · 3. Kết nối nhanh · 4. Vị trí và độ nhạy ·
5. Thử trực tiếp · 6. Tổng kết (tab, nhóm, kết nối, ngôn ngữ, phím tắt thật) + nút "Bắt đầu dùng".

## Kết nối nhanh (`connectItems.ts` thuần + `useConnectSystem.ts` + `StepConnect.tsx`)

Trạng thái đọc THẬT từ hệ thống qua `onbApi.connectSnapshot()` (từng nguồn lỗi → "chưa rõ", không ném):
`onb:env` (main: tự khởi động đăng ký được/đang bật/bị tắt trong Startup apps, có `~/.claude`), `assistant:cli-status`, `codex:status`,
thăm dò micro, `calendar:state`, `inbox:health`.

| Mục | Hiện khi | Bật một chạm | Vào "Bật tất cả đề xuất" |
| --- | --- | --- | --- |
| Khởi động cùng Windows | bản NSIS đã cài (dev/di động ẩn) | `settings:set {autostart:true}` rồi đọc lại hệ thống | có (trừ khi bị tắt ở Windows) |
| Claude Code | có lệnh `claude` hoặc `~/.claude`, hoặc đã cài hook | `hooks:install` | có |
| Codex | thấy Codex và có Node.js | `codex:hooks-install` (+ nút thử) | có |
| Thông báo Windows | Windows | bật module + đồng ý chép thông báo (+ kiểm quyền) | có |
| Micro | có thiết bị thu âm | mở micro một khoảnh khắc rồi đóng (không thu, không tải) | không |
| Lịch | luôn | bật module + mở Cài đặt › Lịch (thoát hướng dẫn) | không |
| Hộp thư | có module inbox | mở Cài đặt › Hộp thư | không |

Mục không dùng được: ẩn, có dòng giải thích ở cuối ("Không hiện trên máy này"). Lỗi từng mục: thông điệp + "Cách khắc phục", không treo.
Giọng nói: chưa phụ thuộc nhánh voice-better; thẻ micro chỉ kiểm quyền và dẫn tới Cài đặt › Giọng nói.
"Khởi động cùng Windows" chuyển hẳn từ bước 4 sang bước 3 (một chỗ duy nhất).

## Kiểm thử

`tests/onboarding/*` (model, connect-items, tab-summary, connect-api, render, static), `tests/cfg/features.test.ts` (kênh `onb:env`).
Ảnh chụp bằng `scripts/e2e/lib/app.mjs` (userData tạm), không chạy `visual:update`.
