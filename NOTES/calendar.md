# Agent D — Lịch iCal và nút Tham gia cuộc họp

Phần code đã vào main qua PR #13 (logic, IPC, tab, Cài đặt) và PR #18 (CSS tab Lịch). Thiết kế: `NOTES/calendar-spec.md`, kế hoạch: `NOTES/calendar-plan.md`.

## Đã làm

1. **Link iCal bí mật.**
   - Dán link Google, Outlook, iCloud hoặc `.ics` bất kỳ. `webcal://` được đổi sang `https://`.
   - Link bị từ chối khi là `http://`, có `user:pass`, hoặc dài quá 2048 ký tự.
   - Link lưu mã hoá bằng `safeStorage` trong `~/.agent-island/calendars.json`. Khi `safeStorage` không khả dụng thì app từ chối thêm lịch, không lưu bản rõ.
   - Renderer chỉ nhận link đã che (`https://host/••••/file.ics`).
   - Tối đa 20 lịch. Mỗi lịch có tên, màu, bật/tắt và nút xoá; xoá thì xoá cả link đã lưu.
2. **Parser tự viết** `src/core/ical.ts`, không thêm dependency.
   - Đọc được dòng gập, escape, VEVENT, DTSTART/DTEND (UTC, TZID, cả ngày) và DURATION.
   - RRULE hỗ trợ DAILY/WEEKLY/MONTHLY/YEARLY với INTERVAL, COUNT, UNTIL, BYDAY (cả `2TU`, `-1FR`), BYMONTHDAY, BYMONTH, BYSETPOS và WKST.
   - Có EXDATE, RDATE, RECURRENCE-ID ghi đè và STATUS:CANCELLED.
   - Sự kiện lặp được mở rộng theo giờ tường, nên vẫn đúng giờ qua ngày đổi giờ (DST).
   - Có VTIMEZONE cơ bản và bảng đổi tên múi giờ Windows sang IANA.
   - Sự kiện hỏng bị bỏ, phần còn lại của lịch vẫn được giữ.
3. **Tải định kỳ ở main.**
   - Chu kỳ mặc định 15 phút, có backoff khi lỗi, gửi ETag/If-Modified-Since.
   - Giới hạn: timeout 15 s, tối đa 5 MB, tối đa 3 redirect và chỉ redirect sang `https`.
   - Khi offline, app dùng bộ nhớ đệm và báo "Dữ liệu cũ lúc …".
4. **Link họp** `src/core/meeting-link.ts`.
   - Lấy từ LOCATION, DESCRIPTION, URL và CONFERENCE/X-GOOGLE-CONFERENCE/X-MICROSOFT-SKYPETEAMSMEETINGURL.
   - Nhận Teams, Meet, Zoom và Webex. Chỉ chấp nhận `https`, đúng domain whitelist, không `user@`, không cổng.
   - IPC `calendar:join` chỉ nhận khoá sự kiện, không nhận URL. Main kiểm lại whitelist trước khi gọi `shell.openExternal`.
5. **Nhắc họp.**
   - Hoạt động mức ưu tiên 2 qua `ctx.emit` của module, không sửa `core/arbiter.ts`. Nhắc trước N phút, mặc định 5, chỉnh được từ 0 đến 60.
   - Bỏ qua hoặc bấm Tham gia thì khoá `lịch|uid|giờ bắt đầu` được nhớ, kể cả sau khi mở lại app, nên không nhắc lại.
   - Sự kiện dời giờ có khoá mới nên được nhắc lại. Sự kiện bị huỷ thì lời nhắc biến mất.
   - Cờ `inMeeting` có trong trạng thái lịch. Tuỳ chọn "Không làm phiền khi đang họp" gọi `ctx.setDnd`.
6. **Tab Lịch.**
   - Hiện hôm nay và ngày mai, có thẻ nổi bật cho cuộc họp đang diễn ra hoặc sắp bắt đầu.
   - Bấm một dòng để xem chi tiết ngay tại chỗ.
   - Có trạng thái rỗng, lỗi kèm dữ liệu cũ, và đang tải.
   - Hàm đọc cho Trợ lý: `calendar.getUpcoming(hours)` trong `src/main/modules/calendar.ts`. Nó đã áp chế độ riêng tư và chưa được ai gọi.
7. **Riêng tư.**
   - Bộ nhớ đệm chỉ giữ tiêu đề, giờ, địa điểm và link họp, không giữ mô tả. Không gửi dữ liệu đi đâu.
   - Ở chế độ riêng tư, tiêu đề và địa điểm được thay bằng "Bận" (mặc định bật).
8. **Test** `tests/calendar/` có 7 file và 100 test. Chúng phủ:
   - parser với fixture Google và Outlook;
   - RRULE, múi giờ và DST;
   - link họp, kể cả domain giả như `meet.google.com.evil.io`;
   - lịch nhắc, che link;
   - tải thật qua server HTTPS 127.0.0.1: 304/ETag, chặn redirect sang `http`, quá kích thước, timeout.

## Đã chạy thật trên Windows 11

App chạy cô lập với HOME tạm và module `calendar` bật. Lịch lấy từ server HTTPS 127.0.0.1 (chứng chỉ test qua `NODE_EXTRA_CA_CERTS`), có một cuộc họp Google Meet bắt đầu sau 3 phút.

- **Thêm lịch bằng `webcal://…`:** lịch được đổi sang https và tải được 2 sự kiện. Trạng thái renderer chỉ có link đã che. `calendars.json` không chứa link bản rõ.
- **Tab Lịch:** thẻ "Bắt đầu sau 3 phút" có nút Tham gia và Bỏ qua, có danh sách hôm nay và mục "Ngày mai · Trống lịch". Biểu tượng Lịch trên thanh dưới có huy hiệu 1.
- **Bấm Tham gia:** `shell.openExternal` được gọi đúng với `https://meet.google.com/abc-defg-hij`. Lần thử chặn hàm này, nên trình duyệt không mở thật. Sau đó lời nhắc được gỡ.
- **Island thu gọn:** hiện biểu tượng lịch và đếm ngược "2:49" tới giờ họp.
- **Phiên trước (PR #13, #18):**
  - trang Cài đặt từ chối `http://` và link chứa mật khẩu;
  - lịch ngày lễ công khai của Google tải được;
  - đổi tên, màu, bật/tắt và số phút nhắc đều được lưu;
  - xoá bấm hai lần;
  - tắt server thì vẫn giữ sự kiện đã lưu và báo dữ liệu cũ.

## Cách kiểm thử thủ công

1. Vào Cài đặt › Tính năng, bật **Lịch**.
2. Vào Cài đặt › Lịch, dán link iCal bí mật (Google: Cài đặt lịch › "Địa chỉ bí mật ở định dạng iCal"), rồi bấm Thêm.
3. Tạo một cuộc họp có link Meet, Teams hoặc Zoom, bắt đầu sau khoảng 4 phút. Bấm tải lại.
4. Island phải hiện đếm ngược. Tab Lịch phải có thẻ nổi bật và nút Tham gia. Bấm Tham gia thì trình duyệt mở đúng link họp.
5. Bấm Bỏ qua: lời nhắc mất và không quay lại sau khi khởi động lại app. Dời cuộc họp sang giờ khác thì app nhắc lại.

## Chưa kiểm chứng

- Lịch thật của Outlook và iCloud qua mạng. Đã kiểm bằng fixture và lịch công khai của Google.
- Mở trình duyệt thật khi bấm Tham gia. Đã kiểm URL được truyền cho `shell.openExternal`.
- Không làm phiền khi đang họp với một cuộc họp đang diễn ra thật.
- Các theme khác ngoài Classic, chế độ Liquid Glass, và khung chờ khi đang tải.

## Nguồn tham khảo

Hành vi đối chiếu với `quiera-island` (`src-tauri/src/calendar.rs`, `src/modules/calendar/*`; GPL-3.0, chỉ đọc). Không chép mã: parser, RRULE và whitelist link họp đều tự viết và có test riêng.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Bấm lời nhắc họp trên island thu gọn để mở tab Lịch.** Hoạt động mang `data: { key, join }`. Nơi xử lý bấm vào hoạt động (`App.tsx` hoặc host) cần mở tab `calendar` khi `icon === "calendar"`.
2. **Cờ "Đang họp" cho module khác.** `calendar:state` và `calendar:changed` có `inMeeting`. Nếu muốn module Cuộc gọi (`calls`) hoặc âm thanh biết đang họp, cần nối trong `src/main/index.ts` hoặc `host.ts`, vì Agent D không được sửa các file đó.
3. **Trợ lý (Agent A/B) muốn biết lịch:** gọi `calendar.getUpcoming(hours)` từ `src/main/modules/calendar.ts`. Hàm chỉ trả tiêu đề, giờ, địa điểm và dịch vụ họp, và đã áp chế độ riêng tư.
