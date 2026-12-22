# Lỗi tìm được: các bảng tab và thẻ xin quyền

Phương pháp: đọc mã, lần theo tới IPC ở main. **Chưa tái hiện trên app thật** (không chạy app, build, test); các bước dưới đây là cách tái hiện suy ra từ mã. Đường dẫn tính từ `src/`.

## P0

### F01. Thẻ xin quyền cắt mất lệnh, vẫn cho bấm "Cho phép"
- Vị trí: `renderer/island.css:63`, `renderer/Notice.tsx:144`
- Tái hiện: agent xin chạy một lệnh Bash 4-10 dòng (dưới 400 ký tự). Thẻ chỉ hiện khoảng 2 dòng, không cuộn được; nút Cho phép và "duyệt tất cả" vẫn bật.
- Nguyên nhân: `.cmd { max-height: var(--ai-sp-10) (40px) × cỡ chữ; overflow: hidden }`, không có quy tắc nào ghi đè cho `.perm .cmd` (chỉ `.cmd.plan` cuộn được). `truncated` chỉ bật khi quá 400 ký tự (`core/permission-info.ts:109`), nên phần bị CSS cắt không được cảnh báo.
- Sửa: cho `.perm .cmd` `max-height` rộng hơn và `overflow:auto` (như `.diff`), thêm mép mờ báo còn nội dung; test layout với lệnh 8 dòng. Nên gắn `tabIndex=0` để cuộn bằng phím.

## P1

### F02. "Bắt đầu tập trung" chết với mọi việc Google Tasks / Microsoft To Do
- Vị trí: `main/focus/validate.ts:5,18`, `core/task-remote.ts:9`, `renderer/ToolsTab.tsx:107`
- Tái hiện: bật đồng bộ việc, bấm biểu tượng tập trung ở một việc từ xa: không có gì xảy ra. Chọn việc đó từ gợi ý rồi Bắt đầu: báo "không bắt đầu được".
- Nguyên nhân: id việc từ xa là `google:<listId>|<taskId>`; `ID_RE = /^[A-Za-z0-9_.:@-]{1,64}$/` không nhận `|` và giới hạn 64. `parseStart` trả null. ToolsTab bỏ qua kết quả.
- Sửa: dùng trần/ký tự khớp `TASK_ID_MAX` (300, gồm `|`) cho taskId ở focus (cả `setTask` và nơi lưu `focus.json`); ToolsTab hiện lỗi khi `ok:false`. Test đỏ: `parseStart({task:"a",taskId:"google:L|T"})`.

### F03. Mở tab Clipboard tự bật lại lịch sử clipboard người dùng đã tắt
- Vị trí: `renderer/clip/ClipPanel.tsx:135`
- Tái hiện: tắt lịch sử clipboard trong Cài đặt, mở tab Clip: bị bật lại (`settings:set`).
- Nguyên nhân: `autoOn` là ref theo lần gắn component; mỗi lần mở tab lại tự bật. Trạng thái "Đang tắt" gần như không bao giờ thấy. Đây là chủ ý của commit 620cf43 ("clipboard tự chạy") nhưng trái quy tắc riêng tư ở prompt (không tự bật module đang tắt).
- Sửa (**cần chủ dự án quyết**): bỏ tự bật, trạng thái trống có nút "Bật"; hoặc chỉ tự bật khi người dùng chưa từng đặt giá trị này.

## P2

### F05. "Dọn kệ" xóa ngay, kể cả bản sao do Shelf giữ
- `renderer/ShelfTab.tsx:162`; `main/shelf/store.ts:276`. Một lần bấm xóa hết mục và mọi bản sao (tệp gốc còn). Nếu gốc đã mất, bản sao là bản cuối. Sửa: dùng `ConfirmButton`.

### F06. "Xóa lịch sử" phiên agent không xác nhận
- `renderer/AgentsTab.tsx:156`; `main/store.ts:99`. Bấm một lần là xóa mọi phiên đã kết thúc. Sửa: `ConfirmButton`.

### F07. Ô số phút tập trung không xóa để gõ lại được
- `renderer/focus/FocusView.tsx:109`. Bôi đen "25", nhấn Backspace: ô nhảy thành 1; gõ "45" ra "145". Nguyên nhân: `Number("") = 0` bị kẹp lên 1 ngay trong onChange. Sửa: giữ chuỗi nháp, kẹp khi blur/Enter/Bắt đầu.

### F08. Thêm thẻ ghi nhớ / hạn nộp thất bại thì mất chữ đã gõ
- `renderer/ent/StudyView.tsx:77,94`. Form xóa ô ngay sau khi gọi `onAdd`, trước khi main trả lời. Sửa: `onAdd` trả Promise<boolean>, chỉ xóa khi thành công.

### F09. "Tắt cảnh báo 1 giờ" không phản hồi
- `renderer/SystemTab.tsx:59,74`; `main/app/ipc-settings.ts:26`. Bấm xong giao diện không đổi gì, trông như nút chết; bấm lại thì lùi mốc. Sửa: toast hoặc đổi nhãn "Đã tắt đến HH:mm" kèm "Bật lại".

### F10. Xóa thẻ ghi nhớ và hạn nộp không xác nhận/hoàn tác
- `renderer/ent/StudyView.tsx:65,119`. "Xóa thẻ" nằm sát "Dừng ôn". Sửa: `ConfirmButton`.

### F11. Các thao tác phá hủy khác chạy ngay
- Hủy/xóa lời nhắc `remind/RemindersView.tsx:113,136`; xóa lịch hẹn `ToolsTab.tsx:119`; "Xóa hết" thông báo `NotificationsTab.tsx:69`. Sửa: xác nhận hai bước hoặc hoàn tác.

### F12. Tab Việc: lỗi bị nuốt, có lúc báo thành công giả
- `renderer/tasks/TasksPanel.tsx:45-54`. `toggle` bỏ qua `{ok:false}`; `remove` trả `false` vẫn hiện "Đã xóa"; xóa không hoàn tác; Enter hai lần nhanh tạo hai việc (không có cờ đang gửi). Sửa: kiểm kết quả, cờ busy, hoàn tác khi xóa.

### F13. Bấm đúp "Dán" dán hai lần
- `renderer/clip/ClipPanel.tsx:158`. Không có trạng thái đang xử lý. Sửa: khóa nút đến khi IPC trả lời.

### F14. Thả tệp ở tab Kệ ngoài ô thả thì mất im lặng
- `renderer/Expanded.tsx:71`; `ShelfTab.tsx`. `onDragOver` của cả island nhận tệp (con trỏ báo thả được), nhưng `onDropAnywhere` thoát sớm khi `view === "shelf"`; thả lên danh sách tệp không thêm gì. Sửa: cả tab Kệ là vùng thả (kiểm `e.defaultPrevented` để khỏi thêm hai lần).

### F15. Công cụ nhanh chạy hai lần khi bấm đúp
- `renderer/quick/QuickPanel.tsx:106,121`. Công cụ chạy ngay (terminal) và mục repo không khóa khi đang chạy, mở hai cửa sổ. Sửa: cờ busy theo công cụ.

### F16. Giữ phím E/H xử lý hàng loạt tin, không hoàn tác
- `renderer/InboxTab.tsx:110`, `inbox/keys.ts:8`. Không lọc `e.repeat`; mỗi nhịp lặp xử lý/hoãn tin kế tiếp. Sửa: bỏ qua repeat cho `handled`/`snooze`.

## P3

- F18. `notes/NotesPanel.tsx:33`: nội dung xem trước đã nạp không nạp lại khi ghi chú đổi ở ngoài; lỗi đọc dính mãi đến khi gắn lại.
- F19. `MirrorTab.tsx:37`: camera đã chọn bị rút thì "Thử lại" vẫn đòi đúng `deviceId` cũ; nên rơi về camera mặc định. `controls/keys.ts`: không lọc `e.repeat` (giữ M bật/tắt liên tục); một phím A bật chế độ máy bay.
- F20. `Notice.tsx:275` (CopyCode): chép thất bại không báo gì.
- F21. Mã chết: `useNoteVoice`/`voice-flow`/`RecordingDot` và chú thích ở `NotesPanel` còn nhắc nút ghi âm, nhưng nút đã bị bỏ chủ ý ở commit 90dc9bd; hiện không có lối ghi âm ghi chú trên island. Kiểm tài liệu/Cài đặt còn quảng cáo không, rồi dọn.
- F22. `agents/board/BoardView.tsx:102`: "Ẩn" phiên không có hoàn tác hay danh sách mục đã ẩn trên bảng.
- F23. Hiệu năng: `InboxTab.tsx:69` gọi `getComputedStyle` sau mỗi lần render; `InboxTab.tsx:217` tạo `style` mới mỗi lần nên `memo(ItemRow)` vô tác dụng. Chưa đo.
- F24. Thiếu trạng thái đang xử lý/a11y: nút thẻ quyền chỉ khóa khi "gone"/hết hạn, không khi đang gửi (`Notice.tsx:129`, đã chặn gửi đôi); lựa chọn câu hỏi thiếu `aria-pressed` (`Notice.tsx:79`); nút hành động Live không khóa khi đang gửi (`live/LivePanel.tsx:113`).

## Đã kiểm và không thấy lỗi
- Ô nhập trong island tự xin bàn phím ở một chỗ chung (`App.tsx:250-260`).
- IME: LaunchBar, đổi tên, ghi chú, tìm hộp thư, ô tập trung đều chặn Enter khi đang ghép.
- Timer/listener ở các hook đã đọc đều có hàm hủy.
