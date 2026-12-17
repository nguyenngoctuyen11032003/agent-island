# Báo cáo M3 (Lịch và lịch trình)

Chi tiết từng vùng: `NOTES/calendar-ical.md`, `calendar-core.md`, `calendar-providers.md`, `calendar-ui.md`. Mục tiêu theo Prompt mục 7: nhắc đúng giờ, không trùng, đúng múi giờ, kể cả khi máy ngủ hoặc mất mạng; biết lúc nào đang họp; tham gia họp một lần bấm.
CI GitHub vẫn không chạy được (lỗi thanh toán); mọi kiểm tra là chạy local.

## Đã làm (≤ 8 gạch)

1. **Trình phân tích iCal nâng cấp** (`src/core/ical.ts`): `VALARM`, số người tham dự, tentative, gắn sao, địa điểm vật lý, `BUSYSTATUS`, `RANGE=THISANDFUTURE`, `BYWEEKNO/BYYEARDAY`, trần mở rộng chuỗi lặp. 109 test mới, **10 lỗi thật ở mã cũ đã sửa** (giờ mùa hè Mỹ lệch 1 giờ trong 31/10–7/11, chuỗi lặp vô hạn chạy 19 s, `EXDATE;VALUE=DATE` không loại được buổi họp, v.v.). Tệp 5 MB: ~1 060 ms → ~300–450 ms.
2. **Lõi nhắc thuần** (`calendar-remind/meeting/conflicts/timeline`): mốc 10/2/0 phút (chỉnh theo lịch, theo sự kiện, theo VALARM), leo thang 15/5/1 phút cho họp quan trọng, thời gian di chuyển, hoãn 1/5/10 phút hoặc "khi tôi rảnh", họp vượt hồ sơ yên lặng trong 2 phút, bù "bạn lỡ" khi máy ngủ, đang họp theo lịch + mic/camera + "Tôi không họp" (có học), xung đột, giờ làm việc, đổi múi giờ, dòng thời gian, thẻ Chuẩn bị. 111 test.
3. **Nối vào module lịch** (`modules/calendar.ts`): bộ nhắc cũ thay bằng `planReminders`, timer chính xác theo `wakeAt` kèm watchdog 60 s, `resume`/`unlock-screen`/nhảy đồng hồ → quét họp đã lỡ, con trỏ `lastCheckAt` bền qua lần tắt app. 16 kênh IPC `calendar:*` mới, kiểm kiểu tham số.
4. **Tài khoản**: Google Calendar (`syncToken`, 410 → đồng bộ lại), Microsoft Graph (`calendarView/delta`), CalDAV, Google Tasks, Microsoft To Do; OAuth PKCE vòng lặp loopback; token mã hóa bằng `safeStorage`; mặc định chỉ đọc. 153 test với máy chủ giả, không đụng tài khoản thật. Không có client ID/khóa nào đóng gói sẵn: người dùng tự nhập trong Cài đặt.
5. **Giao diện**: tab "Hôm nay" (dòng thời gian lịch, việc, nhắc), thẻ "Bạn lỡ", hoãn, "Tôi không họp", thẻ Chuẩn bị, cảnh báo trùng giờ, banner đổi múi giờ, Cài đặt (mốc nhắc, giờ làm việc, tài khoản). 91 test, vi và en.
6. **Cài đặt** (`settings-fragments/calendar.ts`): `reminders`, `workHours`, client ID, thẻ Chuẩn bị; kiểm giá trị xấu; cài đặt cũ chỉ có `remindMin` được suy ra thành mốc nhắc. Cài đặt đổi thì áp ngay (thay vòng hỏi 10 s).
7. **Đồng bộ tài khoản mỗi 60 s khi island đang bung**, theo chu kỳ cài đặt (mặc định 15 phút) khi rảnh.
8. Đăng ký tab "Hôm nay" (icon riêng, không trùng chấm số với tab Lịch).

## Số đo

| Chỉ số | Kết quả | Nguồn |
|---|---|---|
| Toàn bộ test | **173 file, 2571+ pass, 5 skipped** (trước M3: 148 file, 2088) | `npx vitest run`, typecheck sạch, build đạt |
| Nhắc đúng giờ, mô phỏng 6 chuỗi × 1000 sự kiện ngẫu nhiên có ngủ/dậy | 0 bỏ lỡ, 0 trùng; trễ tối đa 0 ms (timer chuẩn), 1 500 ms (timer trễ cố ý) | `tests/calendar/core-*.test.ts` |
| Nhắc đúng giờ trên app thật | lời nhắc 15 phút xuất hiện trong khoảng −300 ms…+200 ms quanh giờ đến hạn (đo bằng vòng hỏi 200 ms; giờ sự kiện trong iCal làm tròn giây) | app cô lập, 1 lần |
| `planReminders` 1000 sự kiện | 0,16 ms/lần | agent core |
| `findConflicts` 60 000 sự kiện | 15 ms | agent core |
| iCal 5 MB, 9 166 sự kiện | ~300–450 ms (trước ~1 060 ms) | agent ical |

## Bảng trạng thái

| Mục (Prompt 7.7) | Trạng thái | Bằng chứng |
|---|---|---|
| Bộ test iCal ≥ 40 ca (DST, TZID Windows, lặp phức tạp, ngoại lệ, cả ngày, đổi múi giờ) | ✅ | 109 ca mới + 107 cũ |
| Nhắc sai lệch ≤ 2 s | ✅ mô phỏng, ✅ 1 lần trên app thật | như bảng số đo |
| Ngủ/tắt app qua giờ họp thì có thẻ "bạn lỡ" | ✅ test; ✅ app thật khi **tắt app** rồi mở lại: thẻ "Bạn lỡ cuộc họp … (10 phút trước)" hiện, bỏ qua được | ảnh chụp renderer, CDP |
| Máy ngủ thật (`powerMonitor` resume) | ⚠️ | đã nối `resume`/`unlock-screen` + phát hiện đồng hồ nhảy > 90 s; chưa thử ngủ thật |
| Mất mạng vẫn nhắc từ cache | ✅ iCal (cache đĩa, báo "dữ liệu cũ"); ✅ test engine (`offline-cache`) | test |
| Xung đột, thẻ Chuẩn bị, tab Hôm nay trong island thật | ✅ nhìn bằng ảnh chụp | app cô lập |
| Đang họp = lịch + mic/camera + "Tôi không họp" | ✅ test; ⚠️ mic/camera thật chưa thử với cuộc gọi thật | `wire-m3.test.ts` |
| Google, Outlook, CalDAV, Tasks, To Do | ⚠️ chỉ với máy chủ giả | `tests/calendar-providers` (153) |
| Tạo/sửa/xóa sự kiện thật → island cập nhật ≤ 60 s | ❌ chưa thử với tài khoản thật | cần tài khoản + OAuth client của bạn |
| Trả lời lời mời (quyền ghi) | ❌ | mới có bộ scope, chưa có PATCH người tham dự, chưa có nút |
| Tạo việc từ gợi ý sau họp | ❌ | chưa có kênh `calendar:addTask` |
| Thu hồi token Microsoft | ❌ | Microsoft không có endpoint cho client công khai; `disconnect` chỉ xóa trên máy |
| Gắn Pomodoro với việc | ❌ | ngoài phạm vi |
| Mốc nhắc riêng từng lịch/sự kiện trong giao diện | ❌ | kênh `override` và `perCalendar` có ở main, chưa có UI |
| Thẻ Chuẩn bị: tin gần đây từ người tham dự trong Hộp thư | ⚠️ | khung có, chưa nối (iCal không có tên người tham dự) |
| Bản tóm tắt cho thẻ Chuẩn bị bằng trợ lý | ❌ | chưa làm |
| Windows ARM64 | ⚠️ chưa thử | |

## Giới hạn và rủi ro

- iCal bí mật không cho biết bạn đã chấp nhận lời mời hay chưa, và không tách được "chính mình" khỏi danh sách người tham dự: các tín hiệu này chỉ có khi nối tài khoản (API).
- Microsoft có thể từ chối đăng ký redirect `http://127.0.0.1` cho ứng dụng máy tính (tài liệu của họ nghiêng về `localhost`): nếu portal Azure từ chối thì phải sửa `src/main/calendar/oauth.ts`. Chưa thử được.
- `googleClientSecret` nằm trong cài đặt thường (Google xếp nó là "không bí mật" cho ứng dụng máy tính) nên đi tới renderer; giao diện không vẽ lại giá trị.
- Chưa có ghi chú/việc sau họp tự tạo; chỉ gợi ý.

## Việc cần bạn làm

1. Sửa thanh toán GitHub Actions (CI vẫn đỏ vì lỗi thanh toán).
2. Muốn dùng Google/Outlook: tạo **OAuth client Google (loại Desktop)** và **app Azure (public client, redirect `http://localhost` hoặc `http://127.0.0.1`)**, dán Client ID vào Cài đặt › Lịch › Tài khoản. Tôi không tự tạo hay nhập khóa. Hướng dẫn từng bước: `NOTES/calendar-providers.md`.
3. Gửi một lịch có sự kiện lặp phức tạp thật của bạn (đã xóa thông tin riêng tư) để thêm vào bộ test.
4. Dùng thử vài ngày: ngủ máy qua giờ họp, đổi múi giờ, và báo lại họp nào nhắc sai.

## Gói tiếp theo

M4: hồ sơ ngữ cảnh và trọng tài nâng cấp (Prompt mục 8). M3 đã để sẵn: cờ `meetingBreaksProfiles`, trạng thái họp `certain/possible`, giờ làm việc (`isWorkingTime`, `nextWorkStart`).
