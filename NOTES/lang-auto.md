# Ngôn ngữ: theo Windows mặc định (feat/lang-auto)

## Quyết định
- Lưu trữ giữ cặp có sẵn `languageAuto` (bool) + `language` ("vi"|"en"); control Cài đặt là 3 trạng thái: Theo hệ thống / Tiếng Việt / English (`languageSettingOf` trong src/core/lang.ts). Không thêm giá trị "auto" vào `language` để mọi chỗ cũ (`=== "vi"`, `=== "en"`) không bao giờ thấy "auto".
- `language` luôn là giá trị ĐÃ RESOLVE: `sanitize()` (main/app/settings-apply.ts) tính lại khi khởi động (boot) và mỗi lần lưu, từ `app.getPreferredSystemLanguages()`. vi* → vi; en* và mọi ngôn ngữ khác hoặc không đọc được → en. Windows đổi ngôn ngữ → lần khởi động sau theo.
- Cài mới: `languageAuto = true`. Cấu hình cũ chưa có khóa `languageAuto`: đặt `false` (giữ nguyên lựa chọn tường minh). Cấu hình đã có khóa: giữ.
- Onboarding nhận `language` đã resolve nên màn Chào bạn đúng ngôn ngữ từ giây đầu; bấm đổi ở đó = lựa chọn tường minh (`languageAuto: false`).
- Hàm thuần: `resolveLanguage(setting, osLocales)`, `langFromLocales` (src/core/lang.ts); `prefs.resolveLanguage(auto, chosen, langs)` và `guessLanguage` của onboarding ủy quyền cho nó. Hành vi đổi: danh sách locale rỗng + auto → "en" (trước: giữ lựa chọn).

## Chuỗi đã sửa
- Menu khay + tooltip: trước chỉ tiếng Việt → bảng `TRAY_TEXT`/`trayTip` (vi+en); menu dựng lại khi đổi ngôn ngữ hoặc bật/tắt không làm phiền.
- `rosterTooltip` nhận tham số ngôn ngữ.
- features/release.ts (thông báo lỗi, hộp thoại cập nhật/rollback): trước theo `app.getLocale()`, nay theo ngôn ngữ đã resolve của app.
- ErrorBoundary: theo `<html lang>` (do syncHtmlLang giữ).
- Tên tệp xuất cấu hình theo ngôn ngữ.

## Còn sót / lưu ý
- Trang điện thoại (phone.ts/phone/server.ts) chọn theo `Accept-Language` của trình duyệt điện thoại — cố ý, vì là thiết bị khác.
- Tiêu đề hộp thoại hệ thống đều là "Agent Island" (không chuỗi ngôn ngữ).
- CLI/hook trong src/cli in chuỗi kỹ thuật, chưa đưa vào i18n.
