# Gói G5: module còn lại, sửa lỗi logic, nhắc việc không bỏ lỡ

Nhánh `feat/g5-module` (từ `9756deb`). Mỗi mục một commit nhỏ, có test đỏ → xanh trong `tests/g5-module/`. Quy ước: ✅ chỉ khi đã chạy thật; còn lại ghi rõ "test thuần/server giả".

## Kết quả từng mục

| # | Mục | Trạng thái | Cách sửa | Test |
|---|---|---|---|---|
| 1 | E-C1 iCal 304 làm cạn sự kiện lặp | Xong (server giả, đồng hồ giả) | Cache có `parsedAt`; quá 24 giờ kể từ lần expand cuối thì không gửi ETag/Last-Modified, tải lại thân iCal và expand theo cửa sổ hiện tại (`REEXPAND_MS`). Cache cũ không có `parsedAt` được coi là cũ nên tự sửa ngay lần đầu. | `ical-304-expand.test.ts`: 20 ngày × 304 vẫn có ≥ 12 lần lặp trong 14 ngày tới (đỏ trên mã cũ); còn mới thì vẫn dùng 304 |
| 2 | E-C2 delta Google/Graph đóng băng cửa sổ | Xong (server giả của `tests/calendar-providers`) | `AccountCache.fullAt[calId]`; delta chỉ dùng khi lần đồng bộ toàn bộ gần nhất < 24 giờ (`FULL_RESYNC_MS`), quá hạn thì bỏ cursor ⇒ lấy lại toàn bộ với `timeMin/timeMax` mới và thay thế cache. Làm trong `engine.ts` nên dùng chung cho Google, Graph, CalDAV; không phải sửa `google.ts`/`graph.ts`. | `engine-full-resync.test.ts` (3) |
| 3 | E-C3/C4 PARTSTAT + dedupe chéo lịch | Xong | `ical.ts`: đọc `PARTSTAT`; suy ra "tôi" thận trọng (tên lịch là email có trong người dự, hoặc địa chỉ duy nhất có mặt ở ≥ 80% sự kiện có người dự, ≥ 3 sự kiện; mơ hồ ⇒ không đoán). `Occurrence.response` → `CalItem.response`. Lõi nhắc/xung đột đã sẵn xử lý `declined`/`tentative`. `dedupeCrossCalendar` (calendar-model.ts) gộp theo (uid, start), giữ bản nhiều thông tin hơn, dùng trong `allItems()`. | `ical-partstat.test.ts` (7) |
| 4 | E-I1 nhắc hộp thư lặp sau Join/Dismiss | Xong | `kind === "reminder"` không bao giờ đủ điều kiện nhắc lại (`inbox-remind.ts`); service truyền `kind`. Tin cũ đã có `next_remind_at` tự được gỡ hạn ở lần tick đầu. Đây là cách "lọc kind reminder" nên không cần liên kết Join/Dismiss. | `inbox-reminder-no-reremind.test.ts` |
| 5 | B2 nhắc lại bị đốt trong DND/yên lặng | Xong (phần hộp thư) | `tick()` bỏ bước nhắc khi `dnd/quietProfile/locked/screenShare/fullscreen`; hạn giữ nguyên nên hết yên lặng thì nhắc đủ 3 lần; "tin lỡ" do `digest` sẵn có phụ trách. Phần B2 ngoài hộp thư ("lời nhắc mức 3 chỉ là chữ 12 giây") chưa làm. | `inbox-remind-quiet.test.ts` (6, gồm 5 loại yên lặng) |
| 6 | E-I2 `classifySensitivity` quá rộng | Xong | Bỏ từ trần `statement/sd/balance/stk/acct/test results/diagnosis/pin code`; thay bằng cụm có ngữ cảnh (bank statement, SD/balance kèm số tiền, `covid/lab/blood… test results`, `your diagnosis`, `your pin`…). `patternsOnly` cho nguồn agent/lịch (chỉ khóa/bí mật, số tài khoản, thẻ Luhn). Ngân hàng/y tế thật vẫn bị che (bộ test dương tính cũ + mới đều xanh). | `sensitivity-scope.test.ts` (35) |
| 7 | E-I3 hai bộ dò OTP | Xong | `notif-rules.detectOtp` chỉ là vỏ gọi `otp-detect.detectOtp`; bỏ bộ lỏng; `inbox-normalize` bỏ nhánh dự phòng. Để không mất ca thật: `otp-detect` nhận "Verify your email: 482913" và tin ngân hàng "Mã OTP … 5,000,000 VND tới STK … là 482913" (số tiền/số tài khoản không chặn, không tính vào khoảng cách). | `otp-single-detector.test.ts`; chạy lại `peeks-media/notif-rules`, `hardening`, `redact` |
| 8 | B1 ẩn toàn màn hình che việc mức 4 | Xong phần logic; chưa thử màn hình thật | `decideSmart`: toàn màn hình + `attention ≥ 4` ⇒ Orb (lý do `fullscreen`), ghi đè "ẩn" và ẩn khi chụp vẫn thắng. `fullscreenWindowAction` (thuần) quyết định show/hide/leave; `index.ts applyFullscreen` chỉ thực thi, `features/smart.ts applyHidden` cũng tôn trọng. Nguồn "khẩn" là `arb.primary.priority ≥ 4` do trọng tài tính (đã qua DND/hồ sơ) qua `urgentTap` trong `snapshot.ts`. Smart tắt ⇒ island thu gọn vẫn hiện thay vì ẩn. Sửa `docs/features.md` F2. | `fullscreen-urgent.test.ts` (11) |
| 9 | E-L1, L2, L3 launcher | Xong | "mai" thường = ngày mai trừ khi sau "chị/với/gặp…"; "Mai" viết hoa chỉ là ngày khi đứng đầu câu và không theo sau là chữ hoa; "nay" riêng không còn là ngày. `rmd-parse` đã có luật tương đương (chỉ "mai" thường, sát giờ/ngày) nên không đổi. `parseEventDraft(..., {lang})`: a/b đọc theo ngôn ngữ giao diện, chỉ một thứ tự hợp lệ thì dùng thứ tự đó, `dateAmbiguous` làm dòng kết quả ghi "đọc là ngày/tháng" hay "tháng/ngày". Bỏ `flush()` mỗi lần record (Frecency đã debounce, `before-quit` vẫn flush). | `lnc-date-words.test.ts` (11; L3 là test đọc mã nguồn nên yếu) |
| 10 | B5 ModuleHost | Xong | `activities`: dọn mục không giữ lại đã quá hạn, trần 100 (bỏ ưu tiên thấp/cũ trước, không bỏ mức 4 hay mục vừa phát). `startModule/stopModule` tuần tự theo từng module, `sync` qua hàng đợi. `media.ts` start lần hai giết tiến trình cũ, `exit` của bản cũ không làm hỏng bản mới. `inbox.ts` start lần hai gọi `stop()` trước khi dựng timer. | `module-host.test.ts` (8): 24 giờ giả lập ≤ 100 mục; 3 sync chồng ⇒ 1 lần start; media spawn 2 lần ⇒ bản cũ bị giết. Phần inbox chỉ có test đọc mã nguồn |
| 11 | I4 listener thông báo Windows | Xong, đã chạy thử script thật | `core/poll-pace.ts: notifPollMs`: 100 ms (≤ 2 phút từ lần hoạt động cuối) → 300 ms → 600 ms (≥ 10 phút); dùng pin 250/500/1000 ms; không bao giờ quá 1 s. Script PowerShell sinh từ cùng hằng số, nhận lệnh `eco:1|0` (đổi chế độ pin không tính là hoạt động); `notifications.ts` gửi `eco` theo `onPowerSaving`. | `notif-poll-pace.test.ts`. Script đã qua trình phân tích PowerShell (0 lỗi) và chạy thật vài giây: `access: Allowed`, nhận `eco:1/0`, thoát khi đóng stdin |
| 12 | Sửa nhỏ | Một phần | Nhãn digest theo ngôn ngữ (`inbox-digest.ts` + `inbox-labels.ts`, có test). `docs/features.md` cập nhật: lịch (PARTSTAT, dedupe, full resync), thông báo/OTP, launcher, nhịp đọc thông báo, nhường chỗ toàn màn hình. **TTL lời bài hát: không cần sửa**, đã có sẵn (`lyricsCacheDays` mặc định 30, tìm không thấy 24 giờ, `sweep()`). **Snooze thông báo lưu bền: không làm**, vì bản ghi chứa tiêu đề/nội dung thông báo và module này cam kết "không ghi đĩa"; lưu bền phải mã hóa và thêm vòng đời, không rẻ. | `inbox-reminder-no-reremind.test.ts` (phần digest) |

## Kiểm chứng đã chạy (nhánh `feat/g5-module`, máy Windows 11 dùng chung)

- `npm run typecheck`: sạch (exit 0).
- `node scripts/i18n-check.mjs`: 56 từ điển, 4916 khóa vi: 0 lỗi, 13 cảnh báo. Gói này không thêm khóa i18n của giao diện nên số cảnh báo là sẵn có.
- `vitest run tests/calendar tests/calendar-providers tests/calendar-ui tests/inbox tests/inbox-ui tests/notif tests/peeks-media tests/hardening`: 100 tệp, 1698 đạt, 2 bỏ qua.
- `vitest run tests/launcher-ui tests/launcher-v2 tests/launcher*.test.ts tests/smart tests/dock-smart.test.ts tests/perf-debt tests/redact tests/qa/store tests/g5-module tests/docs tests/media-polish tests/media-pro`: 72 tệp đạt, 1 bỏ qua; 1011 test đạt.
- `vitest run tests/qa/ci tests/qa/integ`: 13 tệp, 155 đạt.
- Không chạy cả bộ vitest. Một lần chạy cả `tests/qa` (có fuzz nặng) khi máy tải thì vài test fuzz hết thời gian; `tests/qa/store`, `ci`, `integ` đạt khi chạy riêng.

## Tệp chạm ngoài vùng của gói (nêu theo yêu cầu)

- `src/main/app/snapshot.ts`: thêm 4 dòng (`urgentTap` + một lời gọi sau khi tính `arb`).
- `src/main/index.ts`: `applyFullscreen` dùng `fullscreenWindowAction`; nối `urgentTap`.
- `src/main/features/smart.ts`: `smartUrgent`, `hasUrgentShown`; `applyHidden` không bỏ qua việc khẩn.
- Không đụng `reducer.ts`, `agent-board.ts`, `store.ts`, `spool.ts`, `renderer/agents`, `assistant`, `cu`; không đổi `notices.ts`.

## Điều chưa kiểm chứng trên máy thật

- B1: island thu về Orb khi phim/game toàn màn hình thật và có thẻ xin quyền của agent; bấm Orb để mở thẻ; việc khẩn hết thì ẩn lại. Mới có test hàm quyết định và `decideSmart`. Chưa thử `urgentTap` với agent thật; trọng tài còn cho việc mức 4 vượt DND nên họp khẩn trong khi trình chiếu cũng sẽ làm Orb hiện (đúng luật trọng tài, nên xem lại nếu thấy phiền).
- E-C3: suy ra "tôi" trong iCal với lịch Outlook/iCloud/Google thật (Google đặt tên lịch = email; Outlook thì chưa biết). Mơ hồ sẽ không đoán nên chỉ mất tính năng, không giấu nhầm.
- E-C2: Google/Microsoft thật (chỉ server giả); hành vi `syncToken` Google khi full resync định kỳ chưa thử với tài khoản thật. Mỗi ≥ 24 giờ sẽ tốn thêm một lần tải toàn bộ cửa sổ −7/+14 ngày cho mỗi lịch.
- E-I3: các định dạng OTP thật của ngân hàng Việt Nam ngoài các mẫu trong test; bộ dò chặt hơn bộ cũ nên có thể bỏ sót một số mẫu lạ (nút "Chép mã" không hiện thay vì chép nhầm).
- I4: độ trễ thật của thông báo sau khi rảnh > 10 phút và đang dùng pin (lý thuyết ≤ 1 s + thời gian một lần gọi API); chưa đo bằng thông báo thật.
- B5: không có test chạy thật cho `inbox.ts` start hai lần (module nặng Electron), chỉ test đọc mã nguồn kiểm thứ tự dọn trước khi dựng timer.
- B2: phần "lời nhắc mức 3 chỉ là chữ 12 giây" (hình thức nhắc) và tóm tắt "N tin lỡ" cho nhắc trong họp mới dựa vào digest sẵn có, chưa xem lại trên giao diện.
- Cổng phát hành (E-U1, khóa cập nhật) và đề xuất thu gọn E-A1/Q1 nằm ngoài gói này.
