# M3-core: lõi lịch thuần (nhắc, đang họp, xung đột, dòng thời gian)

Vùng của agent core (OWNERSHIP.md, "Vùng của M3"). Chỉ tạo file mới; không sửa `calendar-types.ts`, `calendar-model.ts`, `ical.ts`.
Mọi hàm THUẦN: không Electron, không I/O, không `Date.now()` (nhận `now` epoch ms UTC), không đổi đầu vào, cùng đầu vào cùng đầu ra.

| File | Nội dung (Prompt) |
|---|---|
| `src/core/calendar-remind.ts` | 7.2: `fireTimes`, `reminderPoints`, `planReminders`, `deliverable`, `snoozeUntil`, `releaseFreeSnoozes`, `missedOnWake` |
| `src/core/calendar-meeting.ts` | 7.3: `meetingState`, `learnNotMeeting`, `uidKeyOf` |
| `src/core/calendar-conflicts.ts` | 7.5: `findConflicts`, `conflictsWithin`, `isWorkingTime`, `nextWorkStart`, `normalizeZone`, `detectTzChange` |
| `src/core/calendar-timeline.ts` | 7.4, 7.6: `buildTimeline`, `buildPrepareCard`, `prepareCardDue`, `afterMeetingHint`, `afterMeetingWakeAt` |
| `tests/calendar/core-*.test.ts` | 5 file, 111 test |

## Mô hình nhắc (để người tích hợp và người đọc sau hiểu nhanh)

Mỗi sự kiện có dãy **mốc nhắc** (điểm thời gian) = `start − (di chuyển + mốc phút)`. Nguồn mốc, ưu tiên giảm dần:
ghi đè `EventOverride.offsets` > `alarms` (VALARM, khi `respectAlarms`) > `perCalendar[calId]` > `offsets`.
Sự kiện quan trọng (>= 3 người, có link họp, hoặc gắn sao, kể cả qua ghi đè) được thêm mốc leo thang 15/5/1 phút
(trừ khi tắt `escalate`, là tentative, hoặc người dùng đã ghi đè `offsets` rõ ràng cho sự kiện đó).
Lời nhắc đang hiện = mốc gần nhất đã qua, cho tới `start + REMIND_GRACE_MS` (10 phút, hằng số của calendar-model).

Giai đoạn (theo mốc `o` đang áp dụng, kèm điều kiện thực tế "còn <= 2 phút" như cơ chế cũ `URGENT_MIN`):

| Giai đoạn | Khi nào | Thường | Leo thang |
|---|---|---|---|
| early | o > 5 | mức 2, brief | mức 2, brief |
| soon | 2 < o <= 5 | mức 2, brief | mức 3, floating |
| imminent | 0 < o <= 2, hoặc còn <= 2 phút | họp: mức 4, hold | họp: mức 4, hold, **âm khi o <= 1**; không phải họp: mức 3, hold+âm khi o <= 1 |
| now | mốc 0, tới 1 phút sau giờ bắt đầu | họp: mức 4, hold, **âm** | thêm âm cả với sự kiện không phải họp |
| started | từ 1 phút sau giờ bắt đầu tới hết 10 phút | họp: mức 4, hold, không âm (`offsetMin = -1`) | như thường |

- "Họp" = bận hoặc có link họp, và không tentative. Sự kiện không phải họp (rảnh, không link): tối đa mức 3, floating, không vượt yên lặng.
- Tentative (`tentative` hoặc `response = "tentative"`): không leo thang, không mức 4, không âm, không `breaksQuiet`.
- `breaksQuiet` = họp + `meetingBreaksProfiles` + còn <= 2 phút (hoặc đã bắt đầu, trong thời gian giữ lời nhắc).
- Đã `declined`, cả ngày, hoặc dãy mốc rỗng: không nhắc.
- Hoãn (`snoozedUntil`) hoặc "free" (hồ sơ yên lặng): ẩn; khi quay lại thì ít nhất mức 3 và floating (không lặng lẽ bung ngắn).
- `wakeAt` được TÍNH bằng cách thử từng điểm ứng viên và lấy điểm đầu tiên làm kết quả đổi thật sự, nên chính xác tới mili-giây và không có thức dậy thừa.

## Bảng trạng thái

| Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|
| Mốc nhắc (VALARM, perCalendar, offsets, ghi đè, di chuyển) | ✅ | `core-remind.test.ts` (7 ca `fireTimes`), chạy xanh |
| Giai đoạn, mức, presence, âm, breaksQuiet, leo thang, tentative | ✅ | `core-remind.test.ts` (25 ca `planReminders`) |
| `wakeAt` chính xác tới mili-giây | ✅ | quét mỗi 997 ms trên 65 phút (3.7 nghìn điểm) + 500 trạng thái ngẫu nhiên (cài đặt, hoãn, yên lặng, mốc lẻ 0,5 phút): trước `wakeAt − 1` không đổi, tại `wakeAt` đổi; đảo/xáo thứ tự đầu vào cho cùng kết quả |
| Mô phỏng đồng hồ ảo + timer theo `wakeAt` + máy ngủ | ✅ | `core-sim.test.ts`: 6 chuỗi × 1000 sự kiện ngẫu nhiên có hạt giống, 7 lần ngủ 5 phút tới 10 giờ mỗi chuỗi, 2.5 đến 3.5 nghìn lần thức dậy mỗi chuỗi, 1.4 đến 2.4 nghìn mốc nhắc được đối chiếu mỗi chuỗi: 0 bỏ lỡ, 0 trùng; trễ tối đa 0 ms khi timer chuẩn, 1500 ms khi timer trễ ngẫu nhiên 0 đến 1500 ms (ngưỡng nghiệm thu 2000 ms) |
| Đúng giờ sai lệch <= 2 giây với `setTimeout` thật (đồng hồ giả của vitest) | ✅ | `core-sim.test.ts`, ca cuối: mọi mốc đúng từng mili-giây |
| Thẻ "bạn lỡ" (`missedOnWake`) | ✅ | 7 ca đơn vị + 127 đến 181 thẻ lỡ mỗi chuỗi mô phỏng; không bao giờ trùng với lời nhắc đang hiện |
| Hoãn 1/5/10, "free", `releaseFreeSnoozes` | ✅ | `core-remind.test.ts` |
| `meetingState`, học "Tôi không họp" | ✅ | `core-meeting.test.ts` (16 ca) |
| Xung đột O(n log n) | ✅ | khớp vét cạn O(n²) trên 400 sự kiện ngẫu nhiên; 60 000 sự kiện không chồng: 15 ms; 20 000 sự kiện chồng nhẹ (20 000 cặp): 10 ms (đo một lần trên máy dev, không phải điểm chuẩn) |
| Giờ làm việc, `nextWorkStart`, ca đêm, DST (New York 8/3 và 1/11/2026) | ✅ | `core-conflicts.test.ts` |
| `detectTzChange` + bí danh múi giờ | ✅ | `core-conflicts.test.ts`: 12 bí danh đều cùng độ lệch với tên chuẩn theo `Intl` |
| Dòng thời gian Hôm nay, thẻ Chuẩn bị, gợi ý sau họp | ✅ | `core-timeline.test.ts` (20 ca) |
| Test cũ không hỏng | ✅ | `tests/calendar`: 13 file, 218 test xanh (107 cũ nguyên văn + 111 mới) |
| `npm run typecheck` | ✅ | sạch (chạy sau khi sửa lỗi `noUncheckedIndexedAccess`) |
| Hiệu năng `planReminders` | ✅/⚠️ | 1000 sự kiện: 0.16 ms/lần (đầu vào sắp tăng hoặc ngẫu nhiên), 1.3 ms nếu sắp GIẢM dần theo giờ (cắt tỉa kém); 5000 sự kiện: 0.4 ms và 7 ms. Cache 7 ngày chỉ vài trăm sự kiện nên dư |
| Nối vào `modules/calendar.ts`, IPC, giao diện | ❌ | ngoài vùng; xem mục dưới |
| Thử trên Windows thật với máy ngủ thật, `powerMonitor` | ❌ | chưa làm: mô phỏng chỉ kiểm lõi; chưa kiểm timer của Node có chạy tiếp lúc ngủ không |
| Dữ liệu link tài liệu cho thẻ Chuẩn bị | ⚠️ | `CalItem` không có trường link đính kèm; `buildPrepareCard` nhận `links` từ ngoài (xem yêu cầu 7) |
| Đổi múi giờ máy với sự kiện giờ trôi nổi | ⚠️ | lõi dùng epoch nên mốc nhắc không lệch; sự kiện "giờ trôi nổi" phải được mở rộng lại ở `ical.ts` (xem yêu cầu 8) |

## Quyết định thiết kế cần người tích hợp biết

1. `offsetMin` của giai đoạn `started` luôn là `-1` (không đếm số phút đã trôi) để kết quả chỉ đổi tại các điểm rời rạc.
2. `missedOnWake`: chỉ báo "lỡ" khi `now >= start + REMIND_GRACE_MS` (trước đó `planReminders` vẫn đang hiện lời nhắc started, báo thêm thẻ lỡ là trùng). Điều kiện (lastCheckAt, now] đóng vai trò dò "vừa ngủ": khi đồng hồ chạy đều, ranh giới này không bao giờ bắt trúng sự kiện nào.
3. `missedOnWake` bỏ sự kiện đã kết thúc quá 2 giờ; ngủ > 24 giờ chỉ giữ buổi còn đang diễn ra. Không cắt số lượng thẻ (người tích hợp có thể `.slice(-5)`).
4. Ghi đè `offsets` rõ ràng cho một sự kiện thì sự kiện đó KHÔNG leo thang (người dùng đã chọn đúng các mốc).
5. `buildTimeline` giữ cả sự kiện đã xong trong ngày và việc quá hạn chưa xong (đặt ở đầu phần có giờ). Sự kiện từ chối vẫn có mặt với `response: "declined"`; giao diện quyết định ẩn hay làm mờ.
6. `buildPrepareCard` bỏ link: không https, có userinfo, có ký tự trắng/điều khiển, > 300 ký tự, hoặc có tham số mang tên bí mật (token, key, sig, password...). Nhãn rút còn 80 ký tự; tối đa 5 link và 5 gợi ý Hộp thư.
7. `findConflicts` coi tentative là bận (vẫn có thể trùng); chỉ loại rảnh, từ chối, cả ngày, độ dài 0.
8. `nextWorkStart` trả lần bắt đầu ca SAU `t` hẳn (đang trong ca thì trả ngày làm việc kế tiếp).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

### Cách nối vào `src/main/modules/calendar.ts`

Thay `activeReminders`/`reminderPriority`/`nextWakeAt` (calendar-model) bằng `planReminders`. Các hàm cũ vẫn còn nguyên để test cũ chạy. Vòng nhắc:

```ts
import { planReminders, deliverable, snoozeUntil, releaseFreeSnoozes, missedOnWake, overrideKey } from "../../core/calendar-remind";

function tick(reason: "timer" | "resume" | "change" | "clock") {
  const now = deps.now();
  if (reason === "resume" || reason === "clock") missed = missedOnWake({ items, lastCheckAt, now, handled: dismissed /* ∪ đã đóng thẻ lỡ */, settings: rem, overrides });
  const { active, wakeAt } = planReminders({ items, now, settings: rem, overrides, dismissed, snoozedUntil, freeSnoozed, quietNow });
  const { show } = deliverable(active, quietNow);   // yên lặng: chỉ breaksQuiet được hiện, còn lại chờ hết yên lặng
  // phát Activity cho `show`; chime khi (key, stage, offsetMin) mới và sound === true
  lastCheckAt = now;
  clearTimeout(timer);
  timer = setTimeout(() => tick("timer"), Math.min(wakeAt === undefined ? 60_000 : Math.max(0, wakeAt - now), 60_000));
}
```

Điểm bắt buộc:

1. **Gọi `tick` khi**: hết timer; `powerMonitor.on("resume")` (truyền `reason: "resume"`); đồng hồ hệ thống đổi; đổi cài đặt; có dữ liệu lịch mới; bấm Bỏ qua/Hoãn/Tham gia; hồ sơ yên lặng đổi; múi giờ máy đổi.
2. **Đặt timer tối đa 60 giây** dù `wakeAt` xa hơn (watchdog): `planReminders` rẻ và lũy đẳng. Timer của Node có thể không chạy trong lúc ngủ (chưa kiểm trên Windows thật), nên không được chỉ dựa vào một timer dài. Độ trễ của timer theo mô phỏng chấp nhận được tới 2 giây; `wakeAt` đã tính tới mili-giây.
3. **Phát hiện "lời nhắc mới"** để chime/bung island: so `(key, stage, offsetMin)` với lần trước; khác thì là lời nhắc mới. `sound` chỉ nên phát ở lần mới. `started` không có âm.
4. **Ánh xạ**: `priority` → priority của Activity; `presence`: `brief` bung ngắn rồi về viên thuốc, `floating` nổi ở Compact, `hold` bung và giữ tới khi xử lý; `breaksQuiet` → cờ vượt hồ sơ yên lặng của arbiter.
5. **Bỏ qua/Tham gia** → thêm khóa vào `dismissed` (như cũ, lưu và `pruneDismissed`). Đóng thẻ "lỡ" → thêm vào cùng tập (hoặc tập `handled` riêng).
6. **Hoãn**: `snoozeUntil(choice, now)` → số ms thì `snoozedUntil.set(key, ms)`; `undefined` ("free") thì `freeSnoozed.add(key)`. Khi hồ sơ yên lặng đổi: `const r = releaseFreeSnoozes(freeSnoozed, quietNow, now)`; gán `freeSnoozed = r.free` và với mỗi `[key, t]` của `r.released` làm `snoozedUntil.set(key, t)` để lời nhắc quay lại ở mức nổi.
7. **Thẻ Chuẩn bị**: `prepareCardDue(item, now)` (5 phút trước) rồi `buildPrepareCard(item, { inboxHints, links })`. `CalItem` hiện KHÔNG có link tài liệu đính kèm: cần agent ical/providers thêm trường tùy chọn, ví dụ `CalItemExtra.links?: Array<{ label: string; url: string }>`, rồi người tích hợp truyền vào `links`. Thêm mốc đánh thức: `item.start − 5 phút` (`PREPARE_LEAD_MS`).
8. **Đổi múi giờ**: lưu `lastZone`; mỗi lần khởi động và khi `tick` do đồng hồ đổi: `detectTzChange(lastZone, Intl.DateTimeFormat().resolvedOptions().timeZone, now)`. Khác thì hiện "Múi giờ đã đổi", kèm mở rộng lại sự kiện giờ trôi nổi (floating) ở `ical.ts` theo múi giờ mới; sự kiện có TZID/UTC không cần vì lõi chỉ dùng epoch.
9. **Đang họp**: `meetingState({ now, items, callActive, notMeeting, learnedNotMeeting })`. `notMeeting` là tập khóa sự kiện (calId|uid|giờ) người dùng bấm; `learnNotMeeting(counts, key)` cập nhật `counts` TẠI CHỖ và trả tập uid (calId|uid) đã học, truyền làm `learnedNotMeeting`; lưu `counts` qua các lần chạy. `certain` thì bật hồ sơ Họp. Mốc đánh thức vẫn gồm `start`/`end` của sự kiện (đã có trong `nextWakeAt` cũ; `planReminders` chỉ lo lời nhắc, không lo cờ đang họp).
10. **Xung đột**: tính `findConflicts(items)` mỗi lần dữ liệu đổi; cảnh báo trước họp 10 phút bằng `conflictsWithin(items, now, 10)`. `CalendarState.conflicts` nhận `Conflict[]`.
11. **Hôm nay**: `buildTimeline({ items, tasks, reminders: active, conflicts, now })`; truyền `dayStartOf` theo múi giờ muốn dùng nếu không phải múi giờ máy. Sau họp: `afterMeetingHint(item, now)` và mốc đánh thức `afterMeetingWakeAt(items, now)`.
12. **Giờ làm việc cho gói 4**: `isWorkingTime(t, workHours, zone?)`, `nextWorkStart(t, workHours, zone?)`.

### Đề nghị đổi hợp đồng (không tự sửa)

- Thêm `CalItemExtra.links?: Array<{ label: string; url: string }>` (tài liệu đính kèm) cho thẻ Chuẩn bị.
- Không cần đổi `ActiveReminder`; nếu giao diện muốn biết "vừa quay lại sau hoãn" thì suy ra từ `snoozedUntil` của chính người tích hợp.
- `ReminderSettings.offsets` thay cho `CalSettings.remindMin` cũ: người tích hợp ánh xạ `remindMin` → `offsets` khi nâng cấp cài đặt (ví dụ `remindMin = 5` → `[5, 2, 0]`), rồi mới xóa `remindMin`.

## Cách chạy kiểm thử

```
D=$(pwd -W | sed 's#^d:#D:#'); cd "$D" && npx vitest run tests/calendar/core
npm run typecheck
```
Trong worktree không có `node_modules`: dùng junction tới `node_modules` của repo chính (`mklink /J`), file này không vào git (đã có trong `.gitignore`).
