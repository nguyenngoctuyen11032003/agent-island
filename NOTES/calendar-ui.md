# Lịch M3: giao diện (vùng M3-ui)

Gói 3, Prompt mục 7.2, 7.3, 7.4, 7.5, 7.6, 11. Hợp đồng `src/core/calendar-types.ts` và `src/core/calendar-model.ts` giữ nguyên, không sửa. Main chưa tồn tại khi làm: toàn bộ giao diện chạy được với client giả và chịu được kênh trả rỗng/false/reject.

## Trạng thái kiểm chứng

| Hạng mục | Trạng thái |
| --- | --- |
| Logic thuần (dòng thời gian, thẻ nổi bật, xung đột, "Tôi không họp", Chuẩn bị, sau họp, offline, cài đặt M3, kiểm biểu mẫu kết nối), client IPC, hành động, i18n: 91 test `tests/calendar-ui/**` | ✅ đã chạy |
| Dựng HTML bằng `react-dom/server`: "Bạn lỡ", Hoãn, "Tôi không họp", banner múi giờ, trùng giờ, thẻ Chuẩn bị (không lộ link), Hôm nay (tải/lỗi/trống/offline/module tắt), Cài đặt (mốc nhắc, giờ làm việc, tài khoản) | ✅ đã chạy |
| `npm run typecheck`, `npm run build`, `npx vitest run` toàn bộ (kể cả `tests/calendar/**` cũ và `tests/integrate/**`) | ✅ đã chạy |
| Nhìn bằng mắt trong Edge headless với dữ liệu giả (trang thử tạm, đã xóa, không nằm trong repo): tab Hôm nay đầy đủ/trống/lỗi/đang tải/offline, thẻ lỡ họp, hoãn, chuẩn bị, sau họp, trang Cài đặt vi + en | ✅ đã xem ảnh chụp |
| Giao diện trong island thật (kích thước thật của notice, cuộn, tương phản cao Windows, Narrator, màu giao diện khác) | ⚠️ chưa nhìn: tab chưa đăng ký, main chưa có kênh M3 |
| Tương tác thật (click, mũi tên/Escape trong hàng Hoãn, tích việc lạc quan, kết nối OAuth) | ⚠️ chưa chạy: repo không có jsdom/testing-library; logic nằm trong `actions.ts` và đã test với client giả, phần React chỉ dựng tĩnh |
| Notice nhắc họp có hàng Hoãn (1/5/10/khi rảnh) + "Tôi không họp" nằm trong cùng hàng | ⚠️ nhãn đã rút gọn để vừa; chưa thử với chiều rộng notice thật, hàng cuộn ngang nếu thiếu chỗ |
| Kết nối Google/Microsoft/CalDAV thật, thu hồi, bật/tắt lịch của tài khoản | ❌ cần main (providers); UI mới gọi `connect/disconnect/toggleCalendar` qua client |
| Tạo việc từ gợi ý sau họp ("Tạo việc") | ❌ hợp đồng chưa có kênh tạo việc; UI gọi kênh ĐỀ XUẤT `calendar:addTask`, thất bại thì báo "chưa tạo được việc" |
| Mốc nhắc riêng từng lịch (`perCalendar`) và từng sự kiện (`override`) | ❌ chưa có giao diện (kênh `override` đã có trong client, chưa dùng) |
| Gắn Pomodoro với một việc (Prompt 7.6) | ❌ ngoài phạm vi nhiệm vụ này |
| Trả lời lời mời (quyền ghi) | ❌ UI chỉ hiển thị quyền "Có quyền ghi" nếu main báo; chưa có nút chấp nhận/từ chối |

## File

```
src/renderer/TodayTab.tsx                  container: useCalendar + useToday + actions lạc quan cho tích việc
src/renderer/tabs/today.ts                 định nghĩa tab "today" (theo mẫu tabs/inbox.ts); người tích hợp đăng ký
src/renderer/today/TodayView.tsx           giao diện thuần của tab (nhận props, dựng tĩnh test được)
src/renderer/today/TimelineRow.tsx         dòng sự kiện / việc / nhắc
src/renderer/today/useToday.ts             today() + missed/conflicts/tzChange (khi state thiếu) + prepare(key), gom 300 ms
src/renderer/calendar/client.ts            client IPC có kiểu, chuẩn hóa rỗng/sai dạng, openLink/saveNote qua kênh gốc
src/renderer/calendar/actions.ts           hành động + khóa thông báo (join, snooze, notMeeting, dismiss*, completeTask, openLink, ghi chú, connect…)
src/renderer/calendar/m3-model.ts          mô hình thuần (groupTimeline, pickHero, conflicts, safeLinks, offlineInfo…)
src/renderer/calendar/i18n.ts              makeTc/useTc/tcMaybe: tra chuỗi "calendar" có biến {n}, {title}
src/renderer/calendar/SnoozeMenu.tsx       hàng Hoãn (menu đúng chuẩn bàn phím) + SnoozeChoices dùng trong notice
src/renderer/calendar/MissedCards.tsx      "Bạn lỡ cuộc họp X lúc 09:00 (12 phút trước)"
src/renderer/calendar/TzBanner.tsx         banner "Múi giờ đã đổi"
src/renderer/calendar/ConflictList.tsx     cảnh báo trùng giờ
src/renderer/calendar/PrepareCardView.tsx  thẻ Chuẩn bị
src/renderer/calendar/AfterMeetingHint.tsx gợi ý sau họp (ô ghi chú ngay tại chỗ)
src/renderer/calendar/Placeholders.tsx     Empty/Skeleton dùng chung (tách khỏi CalendarTab)
src/renderer/calendar/keyboard.ts          xin/trả bàn phím của island khi tab được bấm
src/renderer/calendar/NowCard.tsx          (nâng) chip giai đoạn nhắc, Hoãn, Tôi không họp, trùng giờ; NowEvent nhận từ CalItem hoặc TimelineEntry
src/renderer/calendar/ReminderNotice.tsx   (nâng) thêm Hoãn và "Tôi không họp" ngay trên notice
src/renderer/calendar/settings-model.ts    (mở rộng) DEFAULT_M3, mergeM3, offsets, giờ làm việc, accountTone, checkConnect
src/renderer/calendar/settings/Sections.tsx        Mốc nhắc, Giờ làm việc, Họp (thẻ Chuẩn bị / gợi ý sau họp)
src/renderer/calendar/settings/AccountsSection.tsx Tài khoản + biểu mẫu kết nối Google/Microsoft/CalDAV
src/renderer/CalendarTab.tsx               (nâng) thêm "Bạn lỡ", banner múi giờ, trùng giờ, thẻ nổi bật M3; giữ phần cũ
src/renderer/settings-tabs/calendar.tsx    (nâng) giữ nguyên phần iCal, thêm bốn nhóm M3
src/renderer/i18n/calendar.ts              vi + en, cùng khóa
src/renderer/styles/calendar-m3.css        CSS island + Cài đặt (tiền tố .cal-)
src/renderer/styles/today.css              CSS dòng thời gian (tiền tố .today-)
tests/calendar-ui/*.test.ts                91 test
```

## Quyết định thiết kế

1. **Một client có kiểu, không đụng `types/calendar.d.ts`.** `calendar/client.ts` gọi `window.island.calendar.invoke(name, …)` và chuẩn hóa: mảng sai dạng thành `[]`, chỉ `=== true` mới là thành công, `prepare/tzChange` rỗng thành `null`, `connect` sai dạng thành `{ ok: false, error: "unavailable" }`. Lời gọi bị reject được giữ nguyên để giao diện phân biệt lỗi với rỗng (tab Hôm nay: lỗi lần đầu hiện "Không tải được", lỗi khi làm mới nền giữ dữ liệu cũ).
2. **Hợp nhất nguồn dữ liệu.** `CalendarState` (đẩy qua `calendar:changed`) là nguồn chính cho `missed`, `conflicts`, `tzChange`, `accounts`, `activeReminders`; trường nào thiếu (main bản cũ) thì tab tự hỏi kênh riêng (`mergeM3State`). Chỉ `today()` luôn được gọi.
3. **Không bao giờ vẽ link bản rõ.** Thẻ Chuẩn bị chỉ hiện nhãn + tên miền (`safeLinks`: chỉ https, bỏ trùng, tối đa 5); đường dẫn/token không vào DOM, không vào `title`/`aria`, không có `href`. Bấm gọi `window.island.invoke("open:link", url)` (kênh có sẵn của main, chỉ nhận http/https và dùng `shell.openExternal`), renderer cũng kiểm https trước. Không `window.open`. Link iCal vẫn chỉ ở dạng đã che.
4. **Client secret không vẽ lại.** Ô Client secret là `type="password"`, rỗng khi mở; đã lưu thì chỉ hiện chữ "Đã lưu" và placeholder "nhập để thay". Không có Client ID mặc định (Google/Microsoft), có hướng dẫn 3-4 bước tạo.
5. **Hoãn nằm trong luồng, không nổi tuyệt đối.** Island cắt phần tràn khung nên menu bật xuống sẽ bị cắt. Hàng lựa chọn (1/5/10 phút, "nhắc lại khi tôi rảnh") hiện ngay dưới nút Hoãn ở thẻ nổi bật; ở notice nó thay chỗ nội dung. Vẫn đúng chuẩn menu: `role=menu/menuitem`, mũi tên/Home/End, Escape đóng.
6. **"Tôi không họp" chỉ khi đang đoán họp** (`meetingCertainty` possible/certain; bản cũ: `inMeeting` + `meetingKey`), áp dụng cho `meetingKey`.
7. **Trạng thái luôn có chữ.** Giai đoạn nhắc, "Trùng giờ", trạng thái tài khoản, quyền "Chỉ đọc" đều có nhãn chữ (không chỉ màu). Icon lấy từ bộ có sẵn, không emoji.
8. **Tích việc lạc quan.** Hiện dấu tích ngay, gọi `completeTask`, thất bại thì hoàn tác và báo. Việc đã xong không bỏ tích được (hợp đồng chỉ có `completeTask`).
9. **Ghi chú nhanh sau họp** dùng kênh có sẵn `notes:save` (ghi file Markdown có tiêu đề + giờ họp + nội dung người dùng gõ; nội dung rỗng thì không lưu).
10. **Bàn phím.** Island mặc định không nhận phím: tab Hôm nay xin `island:keyboard` khi bấm vào tab và trả lại khi focus rời (cùng cơ chế Hộp thư) để Tab/mũi tên/Escape và ô ghi chú chạy.
11. **CSS.** Không hoạt ảnh lặp; chỉ chuyển màu/opacity ≤ 150 ms; `prefers-reduced-motion` và lớp `.rm` của app tắt chuyển; `forced-colors` có viền riêng (thẻ cảnh báo, hàng đang diễn ra, ngày làm việc đang chọn). Mục tiêu chạm: hàng Hôm nay cao ≥ 44 px, hộp tích có vùng bấm 44 px (`::before` mở rộng), nút trong thẻ ≥ 30 px. Hook "impeccable" không phát cảnh báo CSS nào trong lúc làm; tự rà: màu cảnh báo (`#ffc98a`, `#ffb347`, `#ff6b6b`) viết thẳng như `calendar.css` vì island chưa có token màu cảnh báo (để lại, có lý do), không dùng `transition: all`, không `!important`, quy tắc `.rm` viết dạng `:is(.rm *)` để qua bài kiểm tra chéo lớp CSS.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Đăng ký tab** trong `src/renderer/tabs-registry.ts`: `import { tabs as today } from "./tabs/today";` và thêm `...today` vào `buildTabs([...])`. Nhãn dùng khóa có sẵn `calendar.today`; `order: 29` (ngay trước tab Lịch, order 30); `show` khi `modules.calendar === true`; `badge` = số nhắc đang hiện. (Tab và `CalendarTab` cùng hiện khi module Lịch bật; nếu muốn chỉ một tab thì ẩn một trong hai.)
2. **`calendar:changed` nên mang các trường M3** của `CalendarState` (`activeReminders`, `meetingCertainty`, `missed`, `conflicts`, `tzChange`, `accounts`): giao diện dùng thẳng, khỏi gọi lẻ. Nếu thiếu, tab Hôm nay tự gọi `missed()/conflicts()/tzChange()`, còn Cài đặt gọi `accounts()`.
3. **Kênh còn thiếu trong hợp đồng:** `calendar:addTask(title: string) → boolean` (tạo việc, dùng cho gợi ý "Tạo việc" sau họp). Chưa có thì UI báo "Chưa tạo được việc" (đã chịu được). Nên thêm vào `CALENDAR_CHANNELS_M3`.
4. **Hình dạng `connect(provider, opts)`** mà UI gửi (`ConnectOpts` trong `calendar/client.ts`): Google `{ clientId, clientSecret }`, Microsoft `{ clientId }`, CalDAV `{ serverUrl, username, password }`. Trước khi gọi, UI cũng lưu `googleClientId/googleClientSecret/msClientId` bằng `setFeature("calendar", …)` (đúng `CalendarM3Settings`). Provider đọc từ opts hoặc từ cài đặt đều được. Mã lỗi `error` UI hiểu: `cancelled, unavailable, auth, network, revoked, rate-limit, http, invalid-response` (mã khác: "Kết nối không thành công"). Mật khẩu CalDAV chỉ đi qua opts, không lưu vào cài đặt.
5. **Trường cài đặt M3** (thêm vào fragment `settings-fragments/calendar.ts`, `validate` kẹp giá trị): `reminders{offsets, perCalendar, respectAlarms, escalate, meetingBreaksProfiles, travelMin}`, `workHours{days, startMin, endMin}`, `googleClientId`, `googleClientSecret`, `msClientId`, `prepareCard`, `afterMeetingHints`. Mặc định dùng `DEFAULT_M3` (export từ `calendar/settings-model.ts`: offsets `[10,2,0]`, giờ làm 9:00-18:00 T2-T6, `prepareCard: true`, `afterMeetingHints: true`). UI gửi `reminders` và `workHours` nguyên khối (ghi đè cả object). Quy tắc UI: offsets nguyên 0..1440, giảm dần, tối đa 8; `travelMin` 0..240; `startMin < endMin`.
6. **Bí mật trong snapshot.** `googleClientSecret` nằm trong `settings.features.calendar` nên đi tới renderer. UI không bao giờ vẽ lại giá trị (chỉ kiểm khác rỗng để hiện "Đã lưu"). Khuyến nghị: lưu mã hóa bằng safeStorage và trong snapshot trả chuỗi giữ chỗ không rỗng (ví dụ `"saved"`) thay vì secret thật.
7. **Notice nhắc họp** (`ReminderNotice`) tự gọi `calendar:state` để biết có đang đoán họp (`notMeetingTarget`). Nếu muốn khỏi gọi thêm, main có thể thêm vào `Activity.data` của nhắc họp: `{ key, join, meetingGuess: boolean }`; UI hiện chưa đọc trường này.
8. **Thẻ Chuẩn bị:** main trả `prepare(key)` cho sự kiện bất kỳ; UI chỉ hỏi trong cửa sổ từ 5 phút trước tới 2 phút sau giờ bắt đầu và chỉ khi `prepareCard` bật. Main vẫn phải tự lọc link (https, tối đa 5) và `inboxHints` (rỗng khi Hộp thư tắt).
9. **`TimelineEntry` kiểu `event`** không có địa điểm/dịch vụ họp: thẻ nổi bật lấy thêm từ `state.items` (cùng `key`) nếu có. Nếu muốn khỏi phụ thuộc, thêm `location?`/`joinService?` vào hợp đồng.
10. **`types/calendar.d.ts` (kiểu IPC chung)** chưa có các phương thức M3; UI không cần vì dùng client riêng, nhưng nếu muốn `api("calendar")` có kiểu thì bổ sung theo `CalendarClient` trong `calendar/client.ts`.
11. **Giờ nhắc theo múi giờ mới:** banner chỉ thông báo; việc tính lại giờ nhắc là của main. `dismissTz()` phải xóa `tzChange` khỏi state kế tiếp.
