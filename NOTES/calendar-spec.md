# Spec: Lịch iCal + nút Tham gia họp (Agent D, nhánh `feat/calendar`)

Nguồn yêu cầu: brief D (ràng buộc). Không có hỏi đáp với người dùng (sub-agent): brief được coi là phần đã duyệt;
các lựa chọn dưới đây ghi rõ là "quyết định của D".

## Mục tiêu
Người dùng dán link iCal bí mật (Google/Outlook/iCloud, `webcal://`), island hiện lịch hôm nay/ngày mai, nhắc trước họp
N phút (mặc định 5) với nút "Tham gia" mở đúng link Teams/Meet/Zoom/Webex, và báo cờ "đang họp" cho module khác.

## Phạm vi kỹ thuật
| Phần | File | Thuần? |
|---|---|---|
| Parser RFC 5545 + RRULE + múi giờ | `src/core/ical.ts` | thuần (Intl) |
| Trích + kiểm link họp | `src/core/meeting-link.ts` | thuần |
| Mô hình: occurrence trong cửa sổ, nhắc, đang họp, che URL, backoff, chính sách URL | `src/core/calendar-model.ts` | thuần |
| Dịch vụ main: lưu link (safeStorage), tải (https, ETag, timeout, giới hạn), cache, lịch nhắc | `src/main/modules/calendar.ts` | Electron |
| IPC `calendar:*` | `src/main/features/calendar.ts` | |
| Cài đặt không bí mật | `src/main/settings-fragments/calendar.ts` | |
| Tab island + chi tiết | `src/renderer/CalendarTab.tsx`, `src/renderer/calendar/**`, `tabs/calendar.ts`, `styles/calendar.css` | |
| Trang Cài đặt (thêm/xóa lịch, màu, bật/tắt, N phút) | `settings-tabs/calendar.tsx` | |
| Chuỗi vi/en, kiểu IPC | `i18n/calendar.ts`, `types/calendar.d.ts` | |

## Quyết định (của D)
- **Lưu link**: `~/.agent-island/calendars.json` chứa metadata (id, tên, màu, bật) + link đã mã hóa `safeStorage` (base64).
  safeStorage không khả dụng → từ chối thêm (không lưu bản rõ). Renderer chỉ thấy link đã che (`https://calendar.google.com/…/••••.ics`).
- **Tải**: `node:https` (không dependency, cho phép inject `ca`/agent khi test với server 127.0.0.1). Chỉ `https:`;
  `webcal:`/`webcals:` → `https:`. Redirect tự xử lý tối đa 3 lần, chỉ sang `https:`. Timeout 15 s, tối đa 5 MB,
  `If-None-Match`/`If-Modified-Since`, 304 → giữ cache. Chu kỳ 15 phút; lỗi → backoff 1,2,4,…,60 phút.
  Không theo proxy hệ thống (giới hạn đã biết).
- **Cache**: `~/.agent-island/calendar-cache.json` chỉ chứa occurrence đã rút gọn (tiêu đề, giờ, địa điểm, link họp) + ETag/Last-Modified
  + thời điểm tải. Không lưu DESCRIPTION/người tham dự. Offline → dùng cache, hiện "dữ liệu cũ lúc …".
- **Múi giờ**: TZID IANA trực tiếp; tên Windows → IANA bằng bảng; tiền tố `/mozilla.org/…/` bỏ đi; TZID lạ → VTIMEZONE cơ bản
  (STANDARD/DAYLIGHT, TZOFFSETTO, RRULE YEARLY BYMONTH+BYDAY); không có gì → giờ máy. Mở rộng RRULE trên "giờ tường" rồi đổi sang UTC
  (đúng qua DST).
- **RRULE**: FREQ DAILY/WEEKLY/MONTHLY/YEARLY, INTERVAL, COUNT, UNTIL, BYDAY (kể cả `2TU`, `-1FR`), BYMONTHDAY, BYMONTH, WKST;
  EXDATE, RDATE, RECURRENCE-ID (ghi đè/hủy), STATUS:CANCELLED. Không hỗ trợ BYSETPOS/BYWEEKNO/BYYEARDAY/HOURLY… (bỏ qua quy tắc →
  chỉ lần đầu). Giới hạn 2000 vòng lặp mỗi sự kiện.
- **Link họp**: thứ tự X-GOOGLE-CONFERENCE/X-MICROSOFT-SKYPETEAMSMEETINGURL/CONFERENCE → URL → LOCATION → DESCRIPTION.
  Chỉ `https:`, không user:pass, không cổng, host = hoặc `.`-đuôi của: teams.microsoft.com, teams.live.com, meet.google.com,
  zoom.us/zoomgov.com (đường dẫn /j/, /my/, /w/, /s/), webex.com. Main kiểm lại trước `shell.openExternal`; IPC `join` nhận khóa
  occurrence, không nhận URL tùy ý.
- **Nhắc**: hoạt động mức 2 (`persistent`, notice 6 s rồi compact) trong `[start − N phút, start + 10 phút)`. Bỏ qua → nhớ khóa
  `uid|startUtc` (lưu file nhỏ), không nhắc lại. Dời giờ → khóa mới → nhắc theo giờ mới; hủy → gỡ hoạt động. Nút "Tham gia" ở tab Lịch
  (GenericNotice không có nút; mở tab cần người tích hợp).
- **Đang họp**: occurrence không cả ngày, đang diễn ra, có link họp hoặc bận → `inMeeting` trong `setData` + `calendar:status`;
  tùy chọn "Không làm phiền khi đang họp" (mặc định tắt) gọi `ctx.setDnd`.
- **Riêng tư**: chế độ riêng tư + tùy chọn `hideTitlesPrivate` (mặc định bật) → tiêu đề thay bằng "Bận" ở cả hoạt động và tab.
- **calendar.getUpcoming(hours)**: hàm xuất từ module (và IPC `calendar:upcoming`) cho Trợ lý.

## Lệnh
`npm run typecheck` · `npm test` · `npm run build` · `node scripts/check-ownership.mjs calendar HEAD`

## Kiểm thử
Vitest `tests/calendar/*.test.ts`: parser (fold, escape, Google/Outlook fixture), RRULE, múi giờ + DST, link họp (kể cả domain giả),
nhắc/hủy/dời, che secret, chính sách URL, backoff, tải thật qua HTTPS server 127.0.0.1 (cert tự ký trong fixture) gồm 304/ETag,
redirect sang http bị chặn, quá kích thước, timeout.

## Ranh giới
- Luôn: validate tham số IPC, không log link, chỉ file trong OWNERSHIP mục D.
- Hỏi trước (→ NOTES YÊU CẦU TÍCH HỢP): mở tab khi bấm thông báo, mức ưu tiên mới, thêm dependency.
- Không bao giờ: lưu link bản rõ, mở URL ngoài whitelist, chạy file, gọi mạng ngoài trong test.

## Tiêu chí xong
Như PHẦN CHUNG mục 12 + các test trên xanh + chạy app thật trên Windows 11 với server cục bộ.
