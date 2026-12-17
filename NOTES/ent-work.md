# M5 — chip tiến độ và học tập (agent "work")

Hợp đồng: `src/core/ent-types.ts` (không sửa). Mọi file mới đều không import `electron`; đường dẫn, fs, đồng hồ đều truyền vào.

## Đã làm

### `src/core/ent-study.ts` (thuần)
- SM-2 rút gọn: `newCard`, `isNew`, `gradeCard(card, 0..3, now)`, `pickNext(cards, now, {maxNew, newToday, subject})`, `countDue`. `interval` tính bằng NGÀY; thẻ mới có `due = 0`; thẻ vừa quên hỏi lại sau 10 phút (`due > 0` nên không còn là thẻ mới). Ease kẹp 1.3..3, khoảng tối đa 365 ngày. `gradeCard` ném `RangeError` nếu điểm không phải số nguyên 0..3 (dịch vụ đã kiểm trước).
- `extractCards(markdown, src, max=500)`: `hỏi :: đáp` (cũng `Q:: A`; sau `::` phải có khoảng trắng nên `std::string` không bị nhận nhầm), `Q: ...` + `A: ...` hai dòng liền (cũng `Hỏi:/Đáp:`, in đậm, gạch đầu dòng), `{{cloze}}`/`{{c1::cloze}}` (hỏi có `[…]`, đáp = các chỗ trống nối bằng ", "). Bỏ khối code (``` và ~~~) và front matter YAML. Hỏi > 300 hoặc đáp > 600 ký tự thì BỎ thẻ (không cắt). Mã thẻ = băm cyrb53 của nội dung đã bỏ dấu/hạ chữ, dùng để bỏ trùng.
- `deadlinesFrom(calendarItems, manual, now, subjects, opts)`: từ khóa `deadline, hạn nộp, due, nộp bài, assignment, bài tập` (bỏ dấu, theo ranh giới từ). Mục cả ngày tính hạn = `end − 1`. Mặc định bỏ mục quá hạn, chỉ lấy trong 120 ngày, tối đa 30. Gắn môn theo tên xuất hiện trong tiêu đề (tên dài nhất thắng); mục thủ công giữ môn người dùng chọn.
- `addFocus`, `focusBySubject`, `pruneFocus`, `dayKey`: nhật ký ngày → môn → ms (giờ địa phương).

### `src/main/study/store.ts`
- `openStudyStore(dir, fs?, now?)`: `study.json`, ghi tạm rồi `rename` (nguyên tử), trần 8 MB, JSON hỏng/rỗng/quá lớn → đổi tên `study.json.corrupt-<ms>` và bắt đầu rỗng; phần tử sai hình dạng bị bỏ riêng lẻ (`sanitizeData`).
- `createStudyService(deps)`: `state, setSubjects, setActive, importNotes(dir), nextCard, grade, addCard, removeCard, addDeadline, removeDeadline` (đúng STUDY_CHANNELS) cộng `recordFocus(subject, ms)`, `activeSubject()`, `seedSubjects(list)`. Tham số kiểm chặt (kiểu, độ dài, môn phải tồn tại, màu `#hex` hoặc tên chữ, id môn `[A-Za-z0-9_-]{1,40}`).
- Giới hạn: 5000 thẻ, 24 môn, 200 hạn thủ công, hỏi ≤ 300 / đáp ≤ 600 ký tự, tiêu đề hạn ≤ 120, hạn mức thẻ mới/ngày mặc định 10 (`deps.maxNewPerDay`).
- `importNotes`: CHỈ ĐỌC (`readdir` + `stat` + `readFile`); không đệ quy, bỏ liên kết; chỉ `.md/.markdown/.txt`; ≤ 300 file, ≤ 256 KB/file, ≤ 4 MB tổng; ghi chú mới sửa gần đây được đọc trước. Thẻ người dùng đã xóa được nhớ (tối đa 3000 mã) nên nhập lại không đưa về; thêm tay lại thì được bỏ khỏi danh sách.
- Hạn nộp từ lịch lấy qua `deps.getCalendarItems()` (CalItem thỏa `CalendarLike`) và `deps.deadlinesFromCalendar()`.

### `src/main/modules/pomodoro.ts`
- `PomodoroState.subject?`, `begin(mode, minutes, label?, subject?)` (chỉ phiên `focus` mang môn; lời gọi cũ không đổi), `createPomodoro({ onFocusDone? })` và `mod.setOnFocusDone(fn)`.
- `onFocusDone(subject|undefined, ms)` gọi với thời lượng THỰC (≤ tổng của phiên; máy ngủ qua giờ không phình) khi: hết giờ, `cancel()`, `begin()` thay phiên tập trung đang chạy, `stop()`. Chỉ gọi khi ms > 0; callback ném lỗi bị nuốt.
- `sessionsToday` vẫn chỉ tăng khi phiên hết giờ tự nhiên (như cũ).

### `src/main/chips/downloads.ts`, `service.ts`
- `createDownloadsTracker({dir, fs?, now?, onChange?, totalHint?})`: `scan/list/dismiss/pathOf/start/stop`. `fs.watch` (gộp 150 ms) + quét định kỳ 1 s khi có tải, 5 s khi rảnh. CHỈ `readdir` + `stat` (kiểu `DlFs` không có hàm đọc nội dung).
- Nhận diện: `.crdownload` (Chrome/Edge), `.part` (Firefox), `.opdownload` (Opera) hiện ngay nếu tệp vừa được ghi ≤ 15 s; `.tmp`/`.download` chỉ hiện sau khi THẤY kích thước tăng. Tệp tạm cũ bỏ dở không thành chip. Tốc độ EMA (α = 0.3). `stalled` sau 20 s không đổi (rate = 0), tải tiếp thì về `active`. `done` khi tệp tạm biến mất và tệp cuối xuất hiện (tên bỏ đuôi; nếu trùng tên cũ thì tìm tệp MỚI có kích thước ≥ đã thấy; Chrome/Windows dùng tên tạm `Unconfirmed N.crdownload` rồi đổi thẳng sang tên cuối cũng được xử lý bằng cách này). Tệp tạm biến mất mà không có tệp cuối = hủy → chip biến mất, không báo xong. Chip `done` tự dọn sau 30 s; tối đa 5 chip (đang tải trước, xong sau); bỏ theo dõi tệp bỏ dở quá 30 phút.
- Tổng dung lượng: KHÔNG có cách đọc tổng của tệp tạm bằng metadata (và vài trình tải cấp phát trước nên kích thước tệp không phải tổng), nên `totalBytes`/`pct` để TRỐNG khi đang tải; chỉ điền khi người tích hợp cấp `totalHint(name)`. Khi xong: `totalBytes = bytes`, `pct = 100`.
- `createChipsService({defaultDownloadsDir, onChange, fs?, now?, totalHint?})`: `configure({downloads, downloadsDir})` (gọi lại bất kỳ lúc nào; thư mục trống → mặc định), `state()`, `dismiss(id)`, `pathOf(id)`, `stop()`. Phát `ProgressChip[]` tối đa 2 lần/giây (phát ngay nếu đã ≥ 500 ms, không thì hẹn một lần phát cuối với trạng thái mới nhất; không phát nếu không đổi).

## KHÔNG làm: chip sao chép file (`src/main/chips/copies.ts`)
Explorer không có API công khai để một ứng dụng khác xem tiến độ sao chép của tiến trình khác. `IFileOperationProgressSink` chỉ báo cho CHÍNH tiến trình thực hiện thao tác (qua `IFileOperation`); hook vào Explorer cần chèn mã vào tiến trình khác (không chấp nhận). Suy từ kích thước tệp đích thì không biết đích ở đâu, không biết nguồn và tổng, nên chỉ có thể đoán, mà quy tắc là không giả tiến độ. `service.ts` xuất `copiesSupported = false`; cài đặt `chips.copies` nên bị ẩn hoặc ghi chú "chưa hỗ trợ" ở giao diện. Nếu sau này ứng dụng tự sao chép tệp (vd kệ/shelf) thì có thể đẩy chip `kind: "copy"` từ chính thao tác đó.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Khởi tạo** (main): `createStudyService({ dir: join(app.getPath("userData"), "study"), getCalendarItems: () => <CalItem[] hiện có>, deadlinesFromCalendar: () => settings.ent.study.deadlinesFromCalendar, onChange: broadcastStudyState, onSubjectsChanged: (s) => <chép vào settings.ent.study.subjects> })`; gọi `study.seedSubjects(settings.ent.study.subjects)` lúc khởi động.
2. **Pomodoro**: `pomodoroMod.setOnFocusDone((subject, ms) => study.recordFocus(subject, ms))`; trong IPC `pomodoro:begin` (ipc-core.ts) thêm tham số thứ 4 `subject`, mặc định `study.activeSubject()` khi `mode === "focus"`. Gọi `onChange` của study sau `recordFocus` đã có sẵn.
3. **Kênh STUDY_CHANNELS**: nối 1-1 vào `createStudyService` (tham số đã kiểm kiểu bên trong; truyền thẳng `unknown`). `importNotes` nên gọi `study.importNotes(settings.notesDir || defaultNotesDir())` (từ `modules/notes.ts`).
4. **Chips**: `createChipsService({ defaultDownloadsDir: app.getPath("downloads"), onChange: (chips) => <phát tới renderer / island> })`, rồi `chips.configure({ downloads: settings.ent.chips.downloads, downloadsDir: settings.ent.chips.downloadsDir })` lúc khởi động và mỗi khi cài đặt đổi; `chips.stop()` khi thoát. `CHIPS_CHANNELS`: `state` → `chips.state()`; `dismiss` → `chips.dismiss(id)`; `openDir` → `const p = chips.pathOf(id); if (p) shell.showItemInFolder(p)`.
5. **Quyền/riêng tư**: chips chỉ đọc tên và kích thước tệp trong thư mục tải; nên liệt kê "Theo dõi thư mục Tải xuống (chỉ tên và dung lượng)" ở trang "Dữ liệu của bạn". `settings.ent.chips.copies` chưa có tác dụng (xem mục KHÔNG làm).
6. Tùy chọn: nếu có nguồn tổng dung lượng (vd tiện ích trình duyệt), truyền `totalHint` để chip hiện phần trăm; mặc định không có phần trăm.
7. Preload/renderer: chưa làm phần giao diện (ngoài vùng).

## Kiểm thử
`tests/work/` (5 file, 96 test): `study-core` (SM-2, extractCards, deadlinesFrom, tập trung theo môn), `study-store` (thư mục tạm thật: hỏng/rỗng/quá lớn/ghi nguyên tử/đổi tên lỗi/importNotes chỉ đọc/kiểm tham số), `chips-downloads` (fs giả + thư mục tạm thật với fs.watch), `chips-service` (giảm nhịp, cấu hình), `pomodoro-subject`.
