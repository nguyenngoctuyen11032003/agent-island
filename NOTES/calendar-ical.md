# M3-ical: nâng cấp trình phân tích iCal (`src/core/ical.ts`)

Vùng: `src/core/ical.ts`, `tests/calendar/ical-m3*.test.ts`, `tests/calendar/fixtures/m3/**`, tài liệu này. Không đụng `calendar-types.ts`, `calendar-model.ts` hay file nào khác. Không thêm gói npm. Mục tiêu theo Prompt mục 7.1 (dòng "iCal URL và file `.ics`").

## Đã làm

1. `Occurrence` có thêm 5 trường (đúng tên để người tích hợp ánh xạ sang `CalItem`): `alarms`, `attendees`, `tentative`, `starred`, `physicalLocation`. `busy` giờ tôn trọng cả `X-MICROSOFT-CDO-BUSYSTATUS:FREE` lẫn `TRANSP:TRANSPARENT`.
2. Đọc `VALARM` (TRIGGER tương đối/tuyệt đối, `RELATED=END`, bỏ `ACTION:NONE`), `ATTENDEE`, `PRIORITY`.
3. RRULE: thêm `BYWEEKNO`, `BYYEARDAY` (trước đây cả chuỗi bị rút còn đúng một lần).
4. `RECURRENCE-ID;RANGE=THISANDFUTURE`: giờ mới, thời lượng, tiêu đề, địa điểm… của bản sửa áp cho mọi lần từ đó về sau.
5. `EXDATE;VALUE=DATE` trên sự kiện có giờ loại cả buổi trong ngày đó.
6. Sự kiện cả ngày lặp qua ngày đổi giờ (23 h / 25 h) kết thúc đúng nửa đêm kế tiếp.
7. VTIMEZONE: RRULE có `UNTIL`/`COUNT` được tôn trọng; tìm mốc đổi giờ xa hơn khi quy tắc đã hết hạn; năm 0001–0099 đúng.
8. Độ bền và hiệu năng: trần số lần xuất hiện, `try/catch` theo từng sự kiện, UID tự sinh cho sự kiện không UID, bỏ giới hạn 20 000 sự kiện, nhớ offset múi giờ IANA theo khối 6 giờ.

## Lỗi thật tìm được (test viết trước, thấy đỏ, rồi mới sửa)

Chạy lần đầu: 41 trong 109 test mới đỏ. Phần lớn là tính năng chưa có (alarms…). Các LỖI cũ đã tái hiện được:

| # | Lỗi trong mã cũ | Triệu chứng | Test chứng minh |
|---|---|---|---|
| 1 | RRULE trong VTIMEZONE bỏ qua `UNTIL` | Quy tắc Mỹ trước 2007 (CN đầu tháng 4 → CN cuối tháng 10) vẫn chạy song song quy tắc mới, giờ sai 1 giờ cho 31/10–7/11 | `ical-m3-tz` "RRULE có UNTIL trong VTIMEZONE" |
| 2 | `Date.UTC(1, …)` đổi năm 1 thành 1901 | `DTSTART:00010101…` (Exchange tùy biến) sai năm | `ical-m3-tz` "DTSTART năm 0001" |
| 3 | Thời lượng sự kiện cả ngày lặp tính theo mili-giây của buổi đầu | Ngày đổi giờ: kết thúc lệch 1 giờ, `dayBuckets` đưa sự kiện vào cả "hôm nay" lẫn "ngày mai" | `ical-m3-tz` hai test "LỖI THẬT" mục cả ngày |
| 4 | `EXDATE;VALUE=DATE` so với nửa đêm | Không loại được buổi 09:00 của ngày đó | `ical-m3-rrule` "EXDATE;VALUE=DATE" |
| 5 | `DTSTART:…t…z` chữ thường không khớp regex | Sự kiện bị bỏ hẳn (đã chạy mã cũ xác nhận: 0 kết quả) | `ical-m3-robust` "viết thường" |
| 6 | Sự kiện không UID dùng khóa `noid:<số hỏng>:<tiêu đề>` | Hai sự kiện cùng tiêu đề: cái thứ hai mất RRULE (mã cũ trả 3 lần thay vì 4) và UID rỗng | `ical-m3-robust` "không UID" |
| 7 | `MAX_EVENTS = 20 000` cắt âm thầm | Tệp lớn mất sự kiện (mã cũ chỉ giữ 20 000/25 000) | `ical-m3-robust` "20.000 sự kiện tối thiểu" |
| 8 | Không có trần tổng số lần xuất hiện | 200 chuỗi `FREQ=DAILY` vô hạn trên cửa sổ 300 năm: 10 000 000 lần, 19 giây (mã cũ). Nay: 100 000 lần, 0,16 giây | `ical-m3-rrule` "nhiều sự kiện vô hạn" |
| 9 | BYWEEKNO/BYYEARDAY → cả chuỗi chỉ còn lần đầu | Lặp "thứ Hai tuần 20", "ngày 1/100/200 mỗi 3 năm" sai | `ical-m3-rrule` ba test BYYEARDAY/BYWEEKNO |
| 10 | `RANGE=THISANDFUTURE` bị bỏ qua | "Sửa mọi buổi từ đây về sau" (Apple/Outlook) không có tác dụng | `ical-m3-rrule` ba test THISANDFUTURE |

## Bảng trạng thái (✅ chỉ khi đã chạy thật bằng test)

| Hạng mục | Trạng thái | Bằng chứng |
|---|---|---|
| `alarms`: tương đối âm, tuyệt đối, `RELATED=END`, bỏ `ACTION:NONE`, bỏ nhắc sau giờ bắt đầu, bỏ trùng, tăng dần, tối đa 50 | ✅ | `ical-m3-fields` (11 test VALARM) |
| `alarms` theo từng lần của sự kiện lặp, bản sửa riêng dùng VALARM của nó | ✅ | `ical-m3-fields` |
| `alarms` tuyệt đối trên sự kiện LẶP | ⚠️ chỉ áp cho lần đầu (DTSTART). Lần sau cách mốc hàng ngày/tuần nên vô nghĩa | test "nhắc tuyệt đối chỉ ở lần nằm gần mốc" |
| `attendees` (đếm ATTENDEE, bỏ trùng, không đếm ORGANIZER) | ✅ | `ical-m3-fields` |
| `attendees` "không tính chính mình" | ⚠️ iCal không cho biết ai là mình; đếm đúng số ATTENDEE, gồm cả phòng/tài nguyên | — |
| `tentative` (STATUS:TENTATIVE), `starred` (PRIORITY 1–4) | ✅ | `ical-m3-fields` |
| `tentative` từ `BUSYSTATUS:TENTATIVE` | ❌ không suy ra (theo đặc tả chỉ dùng STATUS); sự kiện đó vẫn `busy` | — |
| `physicalLocation` (rỗng, URL thuần, tel:, link họp, nhãn "Teams Meeting"/"Zoom Meeting"/"Online"…) | ✅ | `ical-m3-fields` |
| `physicalLocation` với nhãn họp tiếng nước khác ngoài Anh/Việt | ⚠️ coi là địa điểm thật | — |
| `busy` tôn trọng TRANSP và BUSYSTATUS:FREE; CANCELLED vẫn bị bỏ | ✅ | `ical-m3-fields` |
| TZID tên Windows (SE Asia, Pacific, India, AUS Eastern), có ngoặc kép, khác hoa/thường | ✅ | `ical-m3-tz` |
| TZID Windows kiểu hiển thị `(UTC+07:00) Bangkok, Hanoi, Jakarta` khi KHÔNG có VTIMEZONE | ⚠️ không nhận ra, rơi về giờ máy (không test) | — |
| TZID IANA kể cả tên cũ, `/mozilla.org/…`, TZID không biết → giờ máy | ✅ | `ical-m3-tz` |
| VTIMEZONE tự định nghĩa: RRULE+UNTIL, RDATE, năm 0001 | ✅ | `ical-m3-tz` |
| VTIMEZONE dùng `X-LIC-LOCATION` | ❌ không dùng | — |
| Giờ trôi nổi theo `localZone`, kể cả lặp qua DST | ✅ | `ical-m3-tz` |
| Cả ngày: một/nhiều ngày, DTEND loại trừ, không DTEND, DURATION, ngày 23/25 giờ, lặp qua DST | ✅ | `ical-m3-tz` |
| DST: giờ không tồn tại, giờ lặp đôi (đơn và lặp), Paris, New York, Sydney, tên Windows | ✅ | `ical-m3-tz` |
| EXDATE: nhiều giá trị/dòng, DATE vs DATE-TIME, khác TZID, UTC, floating | ✅ | `ical-m3-rrule` |
| RDATE: nhiều giá trị, TZID, trùng quy tắc, bị EXDATE | ✅ | `ical-m3-rrule` |
| `RDATE;VALUE=PERIOD` | ⚠️ lấy giờ bắt đầu, bỏ thời lượng riêng của khoảng | — |
| RECURRENCE-ID: sửa riêng, dời giờ/thời lượng, ra/vào cửa sổ, TZID, CANCELLED, cả ngày, mồ côi | ✅ | `ical-m3-rrule` |
| `RANGE=THISANDFUTURE` (kể cả chồng với bản sửa riêng và qua DST) | ✅ | `ical-m3-rrule`, fixture Apple |
| THISANDFUTURE nhiều bản sửa chồng nhau | ⚠️ bản có RECURRENCE-ID muộn nhất đến trước mốc thắng, không cộng dồn | — |
| RRULE: BYSETPOS, WKST (ví dụ RFC), BYDAY thứ tự, BYMONTHDAY âm, BYYEARDAY, BYWEEKNO, COUNT+UNTIL, INTERVAL, tháng 31, 29/2 | ✅ | `ical-m3-rrule` (ví dụ RFC 5545 đối chiếu kết quả công bố) |
| BYWEEKNO: ngày của tuần 1/tuần cuối nằm ngoài năm đang xét | ⚠️ bị loại | — |
| `FREQ=HOURLY/MINUTELY/SECONDLY`, `BYHOUR/BYMINUTE/BYSECOND` | ⚠️ chỉ giữ lần đầu, không ném lỗi (hiếm gặp trong lịch sự kiện) | test "chỉ lần đầu" |
| `EXRULE` (đã bị RFC 5545 bỏ) | ❌ bỏ qua | — |
| RRULE vô hạn/không bao giờ khớp không treo | ✅ | `ical-m3-rrule` |
| Sự kiện hỏng chỉ bị bỏ chính nó; thiếu END; VALARM hở; VTODO lẫn | ✅ | `ical-m3-robust` |
| Dòng gập, CRLF/LF/CR lẫn lộn, BOM, escape, tên thuộc tính/giá trị chữ thường | ✅ | `ical-m3-robust`, fixture `messy.ics` |
| UID trùng giữa các lịch (khóa CalItem phân biệt theo `calId`); trùng trong một tệp | ✅ | `ical-m3-robust` |
| Tệp 5 MB dưới 2 giây | ✅ xem "Số đo" | `ical-m3-robust` |

## Số đo

Máy: Windows 11, Node 24.19 (vitest), ICU đầy đủ. Tệp tổng hợp 5,00 MB (ký tự, ~5,3 MB UTF-8), 9 166 sự kiện (TZID `Europe/Paris`, DESCRIPTION dài, gập dòng 75 ký tự, 1/5 sự kiện lặp `WEEKLY;BYDAY=MO,WE;COUNT=200`, 1/7 có VALARM), cửa sổ 90 ngày, `localZone=Asia/Ho_Chi_Minh`, 20 563 lần xuất hiện:

| | Parse | Mở rộng 90 ngày | Tổng |
|---|---|---|---|
| Mã cũ (đo trước khi sửa) | 179 ms | 880 ms | ~1 060 ms |
| Mã mới (3 lần chạy) | 146–194 ms | 155–250 ms | ~300–450 ms |

Ngưỡng của test: tổng < 2 000 ms. Khác: một dòng DESCRIPTION gập 40 000 đoạn (~3 MB) < 1 s (đo ~17 ms); 200 chuỗi `FREQ=DAILY` vô hạn trên cửa sổ 300 năm: 0,16 giây (cũ: 19 giây, 10 triệu phần tử).

Giới hạn cố ý: 10 000 lần/chuỗi, 100 000 lần/lần mở rộng (`ExpandOptions.maxOccurrences`, giữ các lần sớm nhất), 100 000 VEVENT/tệp, 200 VALARM thô/sự kiện (tối đa 50 mốc nhắc trả về), 5 000 ATTENDEE/sự kiện.

## Quy ước đã chọn

- `alarms`: phút làm tròn gần nhất; mốc sau giờ bắt đầu bị bỏ; sự kiện cả ngày tính từ nửa đêm theo giờ máy.
- Sự kiện không có UID nhận `uid = "noid:<hash tiêu đề|địa điểm|RRULE>:<giờ bắt đầu>"`: ổn định giữa các lần tải nên khóa nhắc không đổi.
- EXDATE kiểu DATE loại mọi lần trong ngày đó (theo giờ tường của sự kiện); EXDATE kiểu DATE-TIME so theo thời điểm thật (nên khác TZID vẫn khớp). EXDATE luôn đối chiếu với giờ GỐC, trước khi áp bản sửa `THISANDFUTURE`.
- `THISANDFUTURE`: cùng TZID (hoặc cùng cả ngày) thì dời theo giờ tường, giữ đúng giờ qua DST; khác múi giờ thì dời đúng bằng hiệu thời điểm thật.
- Hàm mới xuất ra: `isPhysicalLocation(location)` (người tích hợp/provider có thể dùng chung để đồng nhất cách tính với Google/Graph), `ExpandOptions.maxOccurrences`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `src/core/calendar-model.ts` → `toItems`: ánh xạ từ `Occurrence` sang `CalItem` (các trường đã có trong `CalItemExtra`):

   | `Occurrence` | `CalItem` |
   |---|---|
   | `alarms` (number[]) | `alarms` (chỉ gán khi không rỗng để cache gọn) |
   | `attendees` | `attendees` (gán khi > 0) |
   | `tentative` | `tentative` (gán khi true) |
   | `starred` | `starred` (gán khi true; sau đó `EventOverride.starred` ghi đè) |
   | `physicalLocation` | `physicalLocation` (gán khi true) |
   | (hằng) | `provider: "ical"` |
   | `busy` | `busy` (đã có; nay đã tính BUSYSTATUS) |

   `response` để `"none"`/bỏ trống: iCal bí mật không cho biết trả lời của chính người dùng.
2. `src/main/modules/calendar.ts` (dòng gọi `expand(parsed, now - PAST_MS, now + HORIZON_MS)`): không cần đổi để chạy; tùy chọn truyền `{ localZone }` lấy từ cài đặt nếu muốn tái hiện được trong test. Kiểm tra bộ lọc đọc cache (`rawCache`) không loại các trường mới. Nhớ `description` vẫn không được lưu cache.
3. `uid` có thể bắt đầu bằng `noid:` (sự kiện nguồn không có UID); khóa `${calId}|${uid}|${start}` vẫn duy nhất.
4. Sự kiện có `alarms` rỗng nghĩa là không có VALARM hợp lệ trước giờ bắt đầu: logic `respectAlarms` (core/remind) nên dùng `offsets` mặc định, không coi là "không nhắc".
5. Trần 100 000 lần/lần mở rộng không bao giờ chạm với cửa sổ thực tế (7 ngày đến vài tháng); nếu provider khác tái dùng `expand`, hãy đặt `maxOccurrences` hợp lý.
