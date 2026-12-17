# tools-remind (M8, Prompt 12.2): nhắc theo thời gian hoặc theo ngữ cảnh

Nhánh `feat/tools-remind`. Phạm vi: phân tích câu nhắc tiếng Việt + Anh, dịch vụ nhắc (theo giờ, theo ứng dụng), feature `rmd`, giao diện `RemindersPanel` + `RemindSettings`. Không sửa `modules/schedule`, `core/scheduler.ts`, `calendar-remind`, `inbox-remind` (chỉ tái dùng `Scheduler` qua giao diện `TimeScheduler`) và không động file chung.

## Đã làm (✅ = đã chạy thật và thấy kết quả đúng, ⚠️ = chưa)

| Phần | Tệp | Trạng thái |
| --- | --- | --- |
| Phân tích câu tự nhiên vi + en → `Reminder` (giờ, ngày, thứ, "sau N phút/tiếng", lặp mỗi ngày/các ngày trong tuần, mở ứng dụng), `confidence` + `notes` | `src/core/rmd-parse.ts` | ✅ 73 test + fuzz 6000 chuỗi ngẫu nhiên và 1500 câu ghép (không ném lỗi, `time` luôn > now) |
| Múi giờ tiêm vào, định dạng "hôm nay 15:00", lần lặp kế | `src/core/rmd-time.ts` | ✅ (múi giờ cố định UTC+7 trong test) |
| Bảng bí danh ứng dụng → tên tiến trình, khớp `*.exe`, nhóm tiến trình (Teams = `ms-teams.exe`/`teams.exe`) | `src/core/rmd-apps.ts` | ✅ |
| Kiểu chung main/renderer | `src/core/rmd-types.ts` | ✅ |
| Kho `reminders.json` (ghi nguyên tử, hỏng → `.corrupt-<ms>`, dọn 30 ngày / 50 mục đã bắn) | `src/main/remind/store.ts` | ✅ |
| Dịch vụ nhắc (giờ + ứng dụng, bền qua khởi động lại và máy ngủ, hoãn, hủy) | `src/main/remind/service.ts` | ✅ với `Scheduler` thật + `FakeClock` |
| Xử lý kênh `rmd:*` (tham số `unknown` kiểm chặt) | `src/main/remind/handlers.ts` | ✅ |
| Danh sách tiến trình (`tasklist /FO CSV /NH`, `run` tiêm được) | `src/main/remind/process-list.ts` | ✅ chạy thật trên máy: 110 tiến trình, 0,4 đến 0,5 s mỗi lần |
| Feature `rmd` | `src/main/features/rmd.ts` | ✅ test với electron giả + bộ hẹn thật (nhắc 1,2 s bắn đúng, toast và `rmd:fired` phát ra); ⚠️ chưa chạy trong Electron thật |
| `RemindersPanel` / `RemindersView` / `RemindSettings` / CSS `rmd-` / i18n vi+en | `src/renderer/remind/**`, `src/renderer/styles/remind.css` | ✅ render tĩnh + hành động bằng cầu IPC giả + cổng thiết kế; ⚠️ chưa xem trong cửa sổ thật |

Kiểm tra đã chạy: `npx vitest run tests/remind` (162 test xanh), `npm run typecheck` xanh. Chạy thêm (chỉ đọc, không sửa) `tests/design-gates`, `tests/integrate`, `tests/rails`, `tests/hardening`, `tests/island-css`: xanh, không phát sinh vi phạm do code mới.

⚠️ Chưa làm / chưa chạy: thử trong Electron thật (toast Windows, `powerMonitor` resume, mở giao diện), đo CPU thật của một lần `tasklist` (mới có thời gian thực), múi giờ máy có giờ mùa hè (`localZone`, test dùng múi giờ cố định), tương tác React của `RemindersPanel` (không có jsdom; phần logic đã tách ra `actions.ts` và test riêng).

## Hành vi chính

- **Câu nhắc → `ParseResult`**: `ok:true` có `text`, `trigger` (`{kind:"time",at}` hoặc `{kind:"app",app}`), `repeat` (`once|daily|weekdays`), `confidence` (`high|medium|low`), `notes[]` (song ngữ, có `code`), `needsConfirm = confidence !== "high"`. `ok:false` có `code` + `message {vi,en}`.
- **Giờ đã qua trong ngày → hôm sau**, kèm ghi chú `past-rolled` (confidence `medium`).
- **Mơ hồ sáng/chiều** (vd "7h"): chọn giờ sắp tới gần nhất, ghi chú `ampm-guess` (`medium`). Có ngày cụ thể ("ngày mai 3 giờ") hoặc nhắc lặp ("mỗi ngày 7h"): chọn theo thói quen (1 đến 6 = chiều, 7 đến 11 = sáng) vì "gần nhất" làm lệch ý lặp; cũng ghi chú. **Đây là chỗ lệch nhỏ so với câu "gần nhất" trong yêu cầu, có chủ ý.**
- **Không có giờ cụ thể** ("sáng mai", "ngày mai"): giờ mặc định (8, 12, 15, 20, hoặc 09:00), ghi chú `default-time`.
- **Chưa hỗ trợ**: lặp hàng tuần ("mỗi thứ hai") và lặp theo khoảng ("mỗi 2 giờ") được đổi thành MỘT lần kèm ghi chú `weekly-once` / `interval-once`; câu vừa có giờ vừa có ứng dụng giữ điều kiện ứng dụng, bỏ giờ (`time-ignored`, `low`).
- **Vị trí**: mọi câu nói nơi chốn ("khi tôi đến công ty", "when I get home", "near the gym", "theo vị trí") bị từ chối với `code:"location"` và thông báo rõ. Không có chế độ vị trí nào trong code. Câu có động từ mở ứng dụng không bao giờ bị coi là vị trí.
- **Ứng dụng lạ một từ** ("khi tôi mở foobar") đoán `foobar.exe` với `low` + `app-guess`; cụm lạ nhiều từ báo `unknown-app`.
- **Nhắc theo giờ**: mỗi lời nhắc là một tác vụ `once` (`rmd:t:<id>`, nhóm `rmd`) trong `TimeScheduler`. Lúc `start()`/`refresh()`, mọi lời nhắc quá hạn bắn bù ĐÚNG MỘT lần (`late:true`, tiêu đề "Nhắc việc (trễ 35 phút)"); nhắc lặp được dời sang lần kế sau hiện tại. Máy ngủ rồi `onResume()` của Scheduler và `refresh()` của dịch vụ cùng chạy vẫn chỉ bắn một lần (đã test). Đồng hồ lùi: không bắn sớm.
- **Nhắc theo ứng dụng**: tác vụ `every` `rmd:apps` (5 s) chỉ tồn tại khi có ít nhất một nhắc loại app đang chờ và cả hai cài đặt bật; không có thì không timer nào, không gọi `listProcessNames` (test đếm số lần gọi). Lần dò đầu là mốc nền; chỉ bắn khi tên tiến trình chuyển từ chưa chạy sang chạy; ứng dụng đã chạy sẵn lúc đặt nhắc không bắn cho tới khi tắt rồi mở lại; danh sách rỗng hoặc lỗi dò bị bỏ qua (không bị hiểu là "vừa tắt"); chống dội 30 s theo ứng dụng; hoãn = bỏ qua lần mở trong thời gian hoãn. Nhắc app chỉ bắn một lần (không lặp).
- Mọi chuỗi nội dung nhắc cắt tối đa 200 ký tự, tối đa 100 lời nhắc đang chờ, hạn xa nhất 5 năm.

## API

### Kênh IPC (`window.island.rmd.invoke("<tên>", …)`), đúng `RMD_CHANNELS`
| Kênh | Tham số | Trả về |
| --- | --- | --- |
| `list` | không | `RmdListResult { pending, fired, enabled, appsEnabled }` |
| `add` | `string` (câu tự nhiên) hoặc `{ text, trigger, repeat? }`; tùy chọn thứ hai `{ confirm?: boolean }` | `RmdAddResult`: `{ok:true, reminder, parsed?}` hoặc `{ok:false, code, message{vi,en}, parsed?}`. Câu `needsConfirm` mà chưa `confirm:true` trả `code:"needs-confirm"` kèm `parsed` (không lưu). Mã lỗi: `invalid disabled apps-disabled limit past needs-confirm empty too-long location no-trigger invalid-time unknown-app` |
| `cancel` | `id: string` | `{ ok }` |
| `snooze` | `id`, `minutes?` (mặc định 10, kẹp 1..1440) | `{ ok, reminder? }` |
| `parse` | `text: string` | `ParseResult` (xem trước, không lưu) |

Sự kiện main → mọi cửa sổ: `rmd:changed` (`RmdListResult`), `rmd:fired` (`RmdFiredEvent { reminder, title, text, late, missedMs }`).

### Lõi và dịch vụ
- `parseReminder(input, { now, zone? }) → ParseResult`; `fixedZone(offsetMin)`, `localZone`.
- `createRemindService({ store, scheduler, listProcessNames, notify, settings, now, zone?, lang?, onChanged?, pollMs?, cooldownMs?, lateAfterMs?, newId?, log? })` → `{ start, stop, refresh, list, add, cancel, snooze, pollNow, armedCount }`.
- `TimeScheduler` = tập con của `core/scheduler.Scheduler` (`once`, `every`, `cancel`): truyền thẳng một `Scheduler` được (đã kiểm bằng kiểu và test).
- `features/rmd.ts` xuất thêm: `configureRmd({ scheduler?, listProcessNames?, notify?, file? })`, `refreshRmd()`, `stopRmd()`.
- Dữ liệu: `~/.agent-island/reminders.json` (theo `AGENT_ISLAND_HOME`), dạng `{ v:1, items:[Reminder + snoozeUntil?] }`. `snoozeUntil` là trường nội bộ thêm vào bản ghi (nhắc lặp: thêm một lần nhắc sớm; nhắc app: bỏ qua lần mở tới mốc đó). `Reminder` trong `m8-types.ts` không đổi.
- Renderer: `RemindersPanel({ vi?, api?, now?, zone?, parseDelayMs? })`, `RemindSettings({ vi, settings, onSettings })`, `RemindersView` (thuần, để test). Lớp CSS tiền tố `rmd-`, chỉ `var(--ai-*)`, có nhánh `forced-colors` và `prefers-reduced-motion`. Chuỗi vi+en tự chứa ở `src/renderer/remind/i18n.ts` (cổng `i18n-parity` tự quét, đã xanh).

## Giới hạn

- Chỉ tiếng Việt và Anh. Không hiểu: "T2" viết tắt, "cuối tuần", "đầu tháng", ngày lễ, "mỗi tháng", lặp hàng tuần/khoảng giờ (đổi thành một lần có ghi chú), ngày tháng ghi chữ tiếng Việt ngoài dạng "ngày 25 tháng 12".
- Nhắc theo ứng dụng so khớp TÊN TIẾN TRÌNH (`tasklist`). Ứng dụng Store/UWP hay có tên tiến trình khác (`ms-teams.exe`…): bảng bí danh phủ phổ biến, còn lại người dùng gõ `*.exe`. Ứng dụng mở và tắt trong chưa tới 5 s có thể bị bỏ lỡ. Mỗi lần `tasklist` tốn khoảng 0,4 đến 0,5 s thời gian thực trên máy thử (chạy nền, ẩn cửa sổ; chưa đo CPU); chỉ chạy khi có nhắc app đang chờ.
- Bộ lập lịch riêng mặc định (`maxSleepMs` 5 phút) thức tối đa 5 phút một lần khi còn nhắc theo giờ đang chờ; không còn nhắc nào thì không có timer.
- Nếu cắm `Scheduler` dùng chung: khi chế độ `paused` (màn hình tắt/khóa) bộ hẹn dừng, nhắc sẽ đến muộn tới khi dậy (rồi bắn bù, ghi trễ). Mặc định dùng bộ riêng không bị `paused`.
- Nhắc theo ứng dụng khi tắt lời nhắc rồi bật lại: nhắc theo giờ quá hạn trong lúc tắt sẽ bắn bù (ghi trễ).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

Feature `rmd` đã nằm trong `features/index.ts`, `preload` NAMESPACES và `global.d.ts`; nó TỰ CHẠY ĐƯỢC với mặc định (bộ lập lịch riêng, `tasklist`, toast Windows + sự kiện `rmd:fired`). Các việc còn lại (file chung, tôi không sửa):

1. **Cắm các phần phụ thuộc (tùy chọn)** trước `registerFeatures` trong `main/index.ts`:
   ```ts
   import { configureRmd, refreshRmd, stopRmd } from "./features/rmd";
   configureRmd({
     // scheduler: sharedScheduler,            // một core/scheduler.Scheduler dùng chung (xem lưu ý paused ở trên); bỏ trống = bộ riêng
     // listProcessNames: async () => [...],   // đã có sẵn danh sách tiến trình đầy đủ thì cắm vào; bỏ trống = tasklist
     notify: (n) => {                          // n = { title, text, reminder, late, missedMs }
       // Ví dụ: hiện trên island như nhắc việc hiện có (modules/schedule dueActivity) + âm báo,
       //        hoặc ctx.chime("done") và một Activity priority 3 breakThrough theo cài đặt "Nhắc việc vượt Không làm phiền".
       // Không truyền notify thì feature tự hiện toast Windows.
     },
   });
   ```
2. **Thoát app**: gọi `stopRmd()` ở `before-quit` (gỡ bộ hẹn; dữ liệu đã nằm trên đĩa).
3. **Máy dậy / đổi giờ**: feature đã nghe `powerMonitor` `resume` và `unlock-screen` để gọi `refreshRmd()`. Nếu dùng Scheduler dùng chung thì nơi gọi `scheduler.onResume()` / `onTimeChange()` hãy gọi thêm `refreshRmd()`.
4. **Trang Cài đặt "Công cụ"**: `import { RemindSettings } from "./remind"` rồi
   `<RemindSettings vi={lang === "vi"} settings={features.tasks} onSettings={(p) => setFeature("tasks", p)} />`.
   Cặp công tắc ghi `tasks.remindersEnabled` / `tasks.appReminders` (mảnh `tasks` đã có đủ trường, không đổi).
5. **Màn hình**: đặt `<RemindersPanel />` (từ `src/renderer/remind`) vào tab Việc cần làm / Công cụ / Today. CSS tự nạp từ `styles/remind.css`; chuỗi tự chứa (không cần thêm vào `i18n.ts`). Nghe thêm `rmd:fired` nếu muốn island bung ra khi đến giờ.
6. **Launcher (tùy chọn)**: `parseReminder` là hàm thuần ở `core/rmd-parse.ts`, dùng được cho tiền tố lệnh nhanh; luôn hiện `needsConfirm` + `notes` trước khi gọi `rmd:add` với `{confirm:true}`.
7. **E2E cô lập**: nên thử trong app thật với `AGENT_ISLAND_HOME` tạm: đặt nhắc "sau 1 phút", đóng app trước giờ rồi mở lại sau giờ (kỳ vọng bắn bù một lần, tiêu đề có "trễ"), và đặt "nhắc khi tôi mở Notepad" rồi mở Notepad.
