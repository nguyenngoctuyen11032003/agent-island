# Lỗi tìm thấy: vỏ island

Phương pháp: đọc mã, chưa chạy app, chưa đo. Mọi đường dẫn tính từ `src/`. Mỗi lỗi cần test đỏ hoặc tái hiện trên app trước khi sửa; IS-02, IS-05, IS-11 phụ thuộc hành vi Windows/Chromium nên phải xác nhận trên máy thật.

## P1

### IS-01 (P1) "Bấm xuyên qua viên thuốc" không còn tác dụng
- Vị trí: main/window.ts:113; main/app/ipc-core.ts:18; renderer/App.tsx:487.
- Tái hiện: bật Cài đặt "Bấm xuyên qua viên thuốc", bấm vào viên thuốc đang nằm trên thanh tab trình duyệt. Cú bấm bị island ăn.
- Gốc: viên thuốc cũng gửi `island:shape`, nên `setIslandShape` đặt `setIgnoreMouseEvents(false)` và `shapeOn=true`; sau đó mọi `island:hit(false)` của chế độ xuyên chuột bị bỏ qua.
- Sửa: gửi cờ passThrough kèm shape; khi passThrough và mode pill thì `setIgnoreMouseEvents(true,{forward:true})` (hoặc coi là `off` và điều khiển bằng island:hit). Thêm test cho ipc/window.

### IS-02 (P1, cần xác nhận trên app) Island kẹt bung sau khi vẩy chuột nhanh ra khỏi
- Vị trí: renderer/App.tsx:189-199; main/window.ts:109; main/app/pointer-watch.ts.
- Tái hiện: rê để bung, chờ >1 s, vẩy chuột nhanh xuống vùng soạn thảo ngay dưới island (vẫn trong khung cửa sổ 660x820). Island không thu.
- Gốc: renderer chỉ biết "đã rời" nhờ mousemove nằm ngoài lề 14 px; ngoài vùng shape (lề 24 px) Windows không gửi mousemove, dải phát hiện chỉ rộng 10 px. `mouseout` có toạ độ giữa cửa sổ nên `isWindowExit` bỏ qua; pointer-watch chỉ so với khung CỬA SỔ.
- Sửa: main gửi kèm chữ nhật island cho pointer-watch và so con trỏ với chữ nhật đó (cộng HIT_EXIT_PAD), hoặc renderer khi nhận mouseout(null) thì hỏi `island:cursor` rồi xét lại.

### IS-03 (P1) Esc / phím tắt / vuốt lên / nút Ghim không thu được island trong 6 s hoặc 12 s
- Vị trí: renderer/App.tsx:213, 393.
- Tái hiện: gõ bản nháp rồi gửi (hoặc Live/trả lời vừa xong), trong 6 s nhấn Esc hay phím bung/thu: không có gì xảy ra. Tương tự 12 s sau thông báo "hoạt động đã kết thúc".
- Gốc: `setForceClosed(true)` chỉ khi `isHeld` còn đúng, nhưng trong ân hạn `holds` đã rỗng mà `keep` vẫn true; `noticeOpen` không bị `requestCollapse` xóa.
- Sửa: trong `requestCollapse` (quyết định khác ignore/consume) luôn `setForceClosed(true)` và `setNoticeOpen(false)`; xóa forceClosed khi có hold mới, không theo `holds.length===0`.

### IS-04 (P1) Đang phát nhạc: thu island xong nó tự bung lại
- Vị trí: renderer/App.tsx:232-244; renderer/Pill.tsx (setMediaPill).
- Tái hiện: có nhạc, con trỏ để yên trên island đang bung, nhấn Esc/phím tắt hoặc vuốt lên. Sau khoảng 450 ms island bung lại.
- Gốc: viên thuốc gắn lại gọi `setMediaPill(true)` làm `holdTick` đổi; effect rê chạy lại với `inside=true` và hẹn `setHoverOpen(true)`.
- Sửa: cờ "đã thu chủ ý" chặn tự bung tới khi con trỏ rời rồi vào lại; holdTick chỉ được dời hẹn giờ đang chờ, không tạo mới.

### IS-05 (P1, cần xác nhận bằng computed style) Thu về viên thuốc bị giật/méo do CSS transition đè lên FLIP
- Vị trí: renderer/island.css:937 (và :59, :178 cùng kiểu rò lớp).
- Tái hiện: đóng island/thông báo về viên thuốc, quay chậm khung hình.
- Gốc: lớp `pill` được gắn lên `.iv-clip` (`island pill`); quy tắc `.pill { transition: transform, opacity }` làm trễ scale do Motion ghi từng khung, trong khi `.iv-comp` bù ngược tức thì. `.pill:active` cũng làm mờ cả khung; `.notice` thêm padding/cursor lên khung.
- Sửa: đổi các bộ chọn thành `button.pill`, `.content .notice`; thêm test tĩnh cấm transition trên `.iv-clip`.

### IS-06 (P1) Tắt "Rê để bung": bấm thông báo không mở gì
- Vị trí: renderer/App.tsx:394, 494.
- Tái hiện: tắt rê để bung, bấm thông báo xin quyền (hoặc peek/nhắc việc còn hạn). Island đứng nguyên.
- Gốc: `openFromClick` chỉ `setHoverOpen(true)`, mà `wantExpanded` chặn hoverOpen khi `arb.mode==="notice"`.
- Sửa: dùng `pin("click-open")` cho cả hai chế độ (ghim mềm đã tự thu khi rời).

### IS-07 (P1) Chip tải xuống, MovieEdge, huy hiệu hồ sơ trên viên thuốc bị cắt mất
- Vị trí: renderer/App.tsx (khối `cmode === "pill"`), island.css:39, styles/ent.css:131,192.
- Tái hiện: bật Chips, tải một tệp; hoặc hồ sơ phim edge-reveal; nhìn viên thuốc.
- Gốc: chúng là anh em tĩnh đứng SAU `button.pill` cao 100% trong khung cao 36 px `overflow:hidden`; không có CSS định vị (huy hiệu hộp thư và chấm ghi âm thì có).
- Sửa: cho phần phụ vào trong hàng flex của pill (hoặc `.content` thành flex khi pill) và tính vào bề rộng đo.

### IS-08 (P1) Thông báo xin quyền/câu hỏi cao hơn 340 px bị cắt cả đầu lẫn nút
- Vị trí: renderer/island.css:59; App.tsx (size notice, permMaxH).
- Tái hiện: AskUserQuestion 3-4 câu nhiều lựa chọn, hoặc lệnh dài kèm lý do nguy hiểm.
- Gốc: `.notice` `justify-content:center`, không có vùng cuộn; khung bị kẹp `permMaxH`.
- Sửa: thân thẻ cuộn được (`min-height:0; overflow:auto`), hàng nút dính đáy, `justify-content: safe center`.

## P2

### IS-09 Viên thuốc ngừng co giãn theo nội dung sau Orb hoặc bong bóng
- Vị trí: renderer/App.tsx:539-547.
- Tái hiện: vào Orb (game/toàn màn hình) rồi ra, đổi bài nhạc: bề rộng đứng yên, chữ bị cắt hoặc thừa chỗ.
- Gốc: effect đo phụ thuộc `[mode, !!snap]`; `cmode`/`bubblesOn` đổi làm `button.pill` bị dựng mới mà observer vẫn bám nút cũ (effect đo thông báo cũng vậy).
- Sửa: dùng callback ref, hoặc thêm `cmode`, `bubblesOn` vào deps.

### IS-10 Chiều cao island không đo lại sau khi đổi tab
- Vị trí: renderer/useMeasured.ts:60.
- Tái hiện: bung ở Trang chủ, sang tab nạp dữ liệu chậm (danh sách về sau): island giữ cỡ cũ, phải cuộn hoặc thừa khoảng đen.
- Gốc: ResizeObserver chỉ theo dõi `firstElementChild` lúc gắn; MutationObserver chỉ đo một lần khi con trực tiếp đổi, không theo dõi con mới. Toast ngoài `.scroll` cũng không kích hoạt đo.
- Sửa: trong callback MO, unobserve con cũ và observe mọi con mới của `.scroll`.

### IS-11 (cần xác nhận) Cửa sổ Orb chặn cú bấm ở vùng trong suốt
- Vị trí: main/window.ts:100-105.
- Tái hiện: island chuyển sang Orb, chưa rê vào Orb, bấm góc trong suốt cạnh Orb (nhất là khi cửa sổ rộng có bong bóng).
- Gốc: `setIslandShape(null)` không khôi phục `setIgnoreMouseEvents(true)`; renderer chỉ gửi `island:hit` khi trạng thái ĐỔI (đang false).
- Sửa: nhánh null gọi `setIgnoreMouseEvents(true,{forward:true})`, renderer đặt lại orbInsideRef.

### IS-12 Kéo tệp qua island rồi mang đi nơi khác: island kẹt mở tới 60 s
- Vị trí: renderer/holds.ts:89.
- Gốc: chỉ thả hold khi toạ độ `dragleave` chạm mép CỬA SỔ, mà ra khỏi vùng shape thì toạ độ còn nằm giữa cửa sổ; `dragend` không tới với tệp kéo từ Explorer.
- Sửa: thả hold khi `dragleave` có `relatedTarget===null` và không nhận `dragover` mới trong ~150 ms.

### IS-13 Chỉnh âm lượng bằng touchpad trên viên nhạc lại bung island; cử chỉ âm lượng là mã chết
- Vị trí: renderer/input/use-island-gestures.ts (defaultMusic); Pill.tsx:182.
- Tái hiện: viên nhạc, vuốt hai ngón để tăng âm lượng quá khoảng 110 px: island bung.
- Gốc: không phần tử nào có `data-gesture-zone="music"` và App không truyền `onVolume`, nên wheel trên pill được nhận là vuốt dọc.
- Sửa: bỏ qua cử chỉ dọc khi Pill đã dùng wheel (preventDefault + kiểm `defaultPrevented`), gỡ hoặc nối đúng vùng nhạc.

### IS-14 Dải gợi ý phím của chế độ tập trung không nhìn thấy
- Vị trí: renderer/App.tsx:646; styles/input.css:11.
- Gốc: `position:fixed; bottom` ở đáy cửa sổ, ngoài vùng setShape nên Windows không vẽ.
- Sửa: đặt trong khung island, hoặc hợp chữ nhật của dải vào shape.

### IS-15 Viền chết 24 px quanh island chặn cú bấm xuống ứng dụng phía sau
- Vị trí: main/window.ts:109.
- Tái hiện: bấm nút/tab nằm ngay dưới viên thuốc 5-20 px: không tới ứng dụng.
- Sửa: thu đệm về vùng hysteresis thật (4 px khi chưa vào, rộng khi đang trong), giữ đủ chỗ cho bóng nếu cần.

### IS-16 Vuốt "tab kế" ở Trang chủ bỏ qua tab đầu
- Vị trí: renderer/App.tsx:465-467.
- Gốc: `view="home"` cho `indexOf=-1`, bị ép 0 rồi cộng 1.
- Sửa: khi i<0: dir=1 lấy phần tử 0, dir=-1 lấy phần tử cuối; đồng thời xóa detailId.

### IS-17 Mở tab bằng phím tắt khi đang ghim mềm vẫn tự thu khi chuột rời
- Vị trí: renderer/App.tsx:340.
- Gốc: `setPinned(true)` giữ nguyên "soft", trái chính sách "mở tab chủ động = hard" (core/pin-policy). Chế độ tập trung cũng vậy.
- Sửa: `pin("pin-hard")`.

### IS-18 Không mở được thông báo và hàng Trang chủ bằng bàn phím
- Vị trí: renderer/Notice.tsx:247; Home.tsx:133 (cả sys-card, mini-card).
- Gốc: div/li/section chỉ có onClick, không role/tabIndex/phím.
- Sửa: dùng button phủ hoặc role="button" + Enter/Space (IME an toàn).

## P3

- IS-19 (App.tsx:592): "bấm nền khung" không bao giờ chạy vì `.iv-comp` phủ kín `.iv-clip` nên `e.target !== boxRef`. Sửa: xét `closest("button,input,...")` hoặc bỏ hẳn.
- IS-20 (Notice.tsx:236, 262, 270): PermCard, AgentNotice, CopyCode không có `key`; trạng thái "đã mất/đã xem/đã chép/lựa chọn câu hỏi" có thể dính sang yêu cầu mới thay tại chỗ. Sửa: key theo perm.id, session.id, a.createdAt.
- IS-21 (Pill.tsx:197): các nấc lăn đầu tiên trước khi đọc xong âm lượng đều tính từ cùng mức gốc nên mất nấc. Sửa: dùng chung một promise, cộng dồn ticks.
- IS-22 (Expanded.tsx:53): `openSession` không được xóa, lần bung sau mở lại chi tiết phiên cũ nếu vào tab Agent bằng vuốt/phím tắt. Sửa: tiêu thụ một lần.
- IS-23 (use-island-gestures.ts onWheel): touchpad vuốt dọc trên dock đang tràn vừa cuộn ngang dock vừa thu island. Sửa: bỏ qua khi `e.defaultPrevented`.
- IS-24 (Notice.tsx:37): giữ chuột phải/giữa 900 ms cũng "Cho phép" lệnh nguy hiểm. Sửa: chỉ nhận `e.button===0`.
- IS-25 (profiles/ProfilePopover.tsx:81 và các Esc chỉ stopPropagation): Esc vừa đóng popover vừa thu island vì App không thấy phím đã dùng. Sửa: thêm preventDefault và nghe keydown ở pha capture.
- IS-26 (useDockScroll.ts:100): nhấn ở mép dock, đưa ra ngoài trước ngưỡng kéo rồi nhả: rê lại là dock bám chuột. Sửa: kiểm `e.buttons & 1`.
- IS-27 (App.tsx:235-244): thông báo tắt khi con trỏ đang để yên trên nó: viên thuốc không bung cho tới khi rời rồi vào lại. Sửa: đưa `mode==="notice"` vào deps.
