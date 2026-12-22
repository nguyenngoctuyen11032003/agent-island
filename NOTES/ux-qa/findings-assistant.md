# Lỗi vùng Trợ lý / Orb / Live

Phương pháp: đọc mã theo đủ đường gọi; CHƯA tái hiện trên app thật (không được chạy). Mỗi mục cần test đỏ trước khi sửa. `AV` = `src/renderer/assistant/AssistantView.tsx`. Không thấy lỗi P0.

## P1

### AS-01 Câu hỏi bị mất ở hộp "Chuyển nhà cung cấp?"
- Chỗ: AV:392, AV:796, AV:81.
- Tái hiện: chế độ Tự động, nhà cung cấp ưu tiên không dùng được, gõ câu hỏi, Enter. Hộp hỏi hiện. Gõ một ký tự (hoặc bấm Cuộc mới, mở hội thoại khác, thu island).
- Gốc: `submit` xóa ô ngay (`setText("")`), câu hỏi chỉ còn trong state `confirm.q`; gõ thì `setConfirm(null)`, gỡ cây thì state mất.
- Sửa: giữ chữ trong ô cho tới khi gửi thật (chỉ xóa khi bấm "Chuyển"), hoặc trả `confirm.q` về ô khi hủy ngầm.

### AS-02 Gửi thất bại là mất chữ đã gõ
- Chỗ: AV:389-401 (submit), AV:360 (doSend), AV:363-369 (send); `orb/OrbBubble.tsx:62,108`; AV:236.
- Tái hiện: tắt mạng, gõ, Enter: toast "offline", ô trống. Tương tự: đang sửa tin cuối lúc offline; `chat:send` trả `ok:false` (main còn bận); ô nhập của bong bóng Orb lúc offline hoặc lúc trợ lý đang trả lời (`send` trả về im lặng).
- Gốc: xóa ô trước khi biết kết quả; `send`/`onOrbText` không trả kết quả.
- Sửa: `send` trả `Promise<boolean>`; thất bại thì khôi phục chữ (nối vào phần người dùng đã gõ thêm). `sendOrbText` trả kết quả để bong bóng giữ chữ.

### AS-03 Đổi/xóa hội thoại lúc đang trả lời: giao diện báo rảnh trong khi main còn bận
- Chỗ: AV:654-662 (openConv), AV:673-683 (del, delAll).
- Tái hiện: gửi câu dài; mở Lịch sử, mở cuộc khác (hoặc xóa cuộc đang chạy). Nút thành "Gửi", không còn "Dừng". Gửi: main từ chối "Trợ lý đang trả lời", chữ mất (AS-02). Quay lại cuộc đang chạy: `busy:false` nên nội dung đã stream biến mất cho tới khi xong.
- Gốc: `busy` suy từ state của cuộc đang xem (`live$.current.busy && convId===c.id`), không hỏi main; `del` không gọi `io.stop()`.
- Sửa: hỏi `chat:status` khi load; giữ trạng thái "bận ở cuộc khác" (nút Dừng vẫn có, Gửi khóa); xóa cuộc đang chạy thì dừng trước.

### AS-04 Autoscroll giằng với người dùng khi đang stream (touchpad, cuộn chậm)
- Chỗ: AV:321, AV:336-343; `assistant/scroll.ts` (STICK_PX = 48).
- Tái hiện: trong lúc trả lời dài, cuộn lên bằng touchpad từ từ (dưới 48px giữa hai lần cập nhật khoảng 40ms): bị kéo về đáy.
- Gốc: còn trong 48px thì `stick` vẫn true, lô chữ kế tiếp đặt lại `scrollTop`. Trong 700ms của cú "Xuống cuối" mượt, sự kiện cuộn của người dùng cũng bị bỏ (`gliding`).
- Sửa: `wheel` deltaY<0, `touchmove`, phím PageUp/mũi tên lên: đặt `stick=false`, `gliding=0` ngay; chỉ bật lại khi người dùng về sát đáy (slack nhỏ hơn).

## P2

### AS-05 Báo cáo việc giao và lỗi tức thì không được đọc to / không xử lý trong Live
- Chỗ: AV:266-291; `main/chat-controller.ts:313-328` (postResult).
- Tái hiện: đang Live, giao việc; khi xong, tin hiện trong chat nhưng không đọc. Tương tự lỗi ném ngay (chạm hạn token ngày): Live không báo gì.
- Gốc: `start` và `done`/`error` tới liền nhau, gom chung một khung (useFrameBatch) nên `activeId` không bao giờ hiện ra cho effect đọc to; `sp.id` không được gán.
- Sửa: dò tin trợ lý mới theo id trong `msgs` (không chỉ theo `activeId`), hoặc xử lý từ luồng sự kiện.

### AS-06 Model đã nhớ của hội thoại cũ bị ghi đè khi mở nó từ màn trống
- Chỗ: AV:239-247.
- Tái hiện: chọn model cụ thể X làm mặc định; hội thoại A nhớ model Y; Cuộc mới (hoặc thu rồi mở lại island), mở A. A bị đổi thành X (localStorage và main qua `chat:set-model`).
- Gốc: effect coi mọi chuyển `convId null -> có id` là "hội thoại mới vừa tạo", kể cả `load`.
- Sửa: chỉ ghi khi id đến từ sự kiện `start` của lượt đang chờ (trạng thái trước đó là `waiting`).

### AS-07 Quay về từ Chế độ làm việc: khung chat ở đầu, mất bám đáy và ResizeObserver
- Chỗ: AV:321, AV:324-333.
- Tái hiện: hội thoại dài, mở khung Làm việc (hoặc giao việc từ chat), đóng: thấy tin cũ nhất trong cửa sổ 60 tin.
- Gốc: `.aix-thread` bị gỡ/dựng lại theo `work` nhưng hai effect chỉ phụ thuộc `[st.msgs, drawer, live]` và `[live]`.
- Sửa: thêm `work` vào deps, hoặc dùng callback ref.

### AS-08 Câu hỏi dài hơn 8000 ký tự bị cắt âm thầm
- Chỗ: `main/chat-controller.ts:157`, `main/chat.ts` (`str(text, 8000)`); `Composer.tsx` không giới hạn.
- Tái hiện: dán log 20k ký tự, gửi: tin lưu chỉ còn 8000, không báo gì. Khi "Sửa tin cuối" thì ngược lại, bị từ chối và mất chữ (AS-02).
- Sửa: đếm ký tự ở composer, chặn gửi kèm thông báo; main trả lỗi thay vì `slice`.

### AS-09 Phím tắt của trợ lý vẫn chạy khi tab bị ẩn (Live nền)
- Chỗ: AV:642-651; `Expanded.tsx:124` (keepAssistant, `display:none`).
- Tái hiện: đang Live, sang tab Ghi chú, bấm Esc: Live kết thúc. Ctrl+Shift+M bật đọc chính tả vào ô đang ẩn; Ctrl+/ mở popover ẩn.
- Gốc: listener gắn ở `window`, không kiểm tra khung có đang hiện.
- Sửa: bỏ qua khi gốc `.aix` không hiển thị (hoặc nhận prop `active`).

### AS-10 "Sửa tin cuối" ghi đè bản nháp; trạng thái sửa không sống qua thu island
- Chỗ: AV:691, AV:786, AV:79.
- Tái hiện: (a) đang gõ dở, bấm Sửa: nháp mất; Hủy: ô trống. (b) Bấm Sửa, thu island, mở lại: chữ cũ còn (bản nháp) nhưng `editing=false`, Enter tạo tin trùng mới.
- Sửa: cất nháp khi vào chế độ sửa, trả lại khi Hủy; lưu `editing` cùng nháp trong `holds.ts`.

### AS-11 "Cuộc mới" và phím tắt bóng trò chuyện xóa bản nháp
- Chỗ: AV:664-667; AV:235 (`r.fresh`).
- Tái hiện: gõ dở, bấm Cuộc mới hoặc phím tắt bóng Orb: chữ mất, không hoàn tác.
- Sửa: giữ chữ khi sang cuộc mới (hoặc chỉ xóa khi đang sửa tin).

### AS-12 Không dừng được giọng đọc ở khung chat
- Chỗ: `Composer.tsx` (nút Dừng chỉ theo `busy`), AV:402.
- Tái hiện: bật đọc to (`speak`) hoặc hỏi bằng phím mic; câu trả lời đã stream xong nhưng còn đọc dài: không có nút, không có Esc; chỉ Cuộc mới hoặc mở cuộc khác mới im.
- Sửa: khi `speaking && !live`, nút Dừng gọi `hush()`; Esc cũng vậy.

### AS-13 Hủy thu âm trong lúc đang mở mic không có tác dụng
- Chỗ: `voiceClient.ts:222-249`.
- Tái hiện: bấm mic (mở mất 0,3-1s), ngay đó đổi tab / thu island / bấm mic lần nữa: mic vẫn bật bíp và ghi tới khi im lặng hoặc 30s; chữ có thể được GỬI đi sau khi giao diện đã gỡ (chế độ oneshot).
- Gốc: `cancel`/`stop` chỉ tác động `handle.current`, còn null trong lúc `await MicSession.open` / `record`; unmount cleanup cũng vậy.
- Sửa: số thế hệ hoặc cờ `cancelled` kiểm sau mỗi `await`; đóng phiên và bỏ kết quả.

### AS-14 Bật Live khi đang đọc chính tả: hai luồng lẫn nhau
- Chỗ: AV:797 (`onLive`), AV:525, AV:623.
- Tái hiện: bấm mic đọc chính tả, rồi bấm Live. Màn Live báo "đang nghe" nhưng lời nói vào ô nhập đang ẩn; với Windows STT thì mic của main chạy song song suốt Live, không nút tắt.
- Gốc: `onLive` không dừng `mic`/`winDict`.
- Sửa: trước `setLive(true)` dừng đọc chính tả (`winDict.stop()` / `mic.stop()`), chờ xong mới nghe Live.

### AS-15 Giọng Piper đã hủy vẫn có thể phát
- Chỗ: `speaker.ts:60-84`.
- Tái hiện: Kết thúc Live / nói chen đúng lúc WAV vừa tới (nhất là lần đầu, `ctx.resume` tới 250ms): vẫn nghe cả câu, không dừng được (`this.audio` đã null).
- Gốc: `cancel()` gọi `pause()` lên phần tử chưa phát (không sinh sự kiện), sau đó `tapAudio(a).then(() => a.play())` vẫn chạy.
- Sửa: trong `then` kiểm `g === this.gen`, sai thì `fin()` và không phát.

### AS-16 Rời Live lúc đang nghe vẫn gửi âm thanh đi nhận dạng
- Chỗ: AV effect phiên mic (khoảng AV:505-523) + `voiceClient.ts` (`session.subscribe(..., () => finish())`).
- Tái hiện: đang nói thì bấm Kết thúc: `MicSession.close()` gọi `finish()` (không phải cancel) nên bản ghi vẫn đi `voice:transcribe`; trạng thái "đang chép lời" còn treo ở khung chat, chiếm `busy` của mic nên bấm mic ngay không ăn. Chữ cuối bị bỏ đúng (`mode=null`).
- Sửa: cleanup gọi `mic.cancel()` trước `liveMic.close()`.

### AS-17 Stream render lại và phân tích Markdown cả câu mỗi token/khung; nhịp gộp 40ms của main bị vô hiệu
- Chỗ: `main/chat-controller.ts:257`, `assistant/chat-state.ts:81,110`; `Markdown.tsx` (`parseMarkdown(text)`).
- Gốc: main phát cả `chat:event` delta từng token lẫn `chat:stream` đã gộp; kênh cũ tới trước nên giành `owner`, kênh gộp bị bỏ. Mỗi khung parse lại toàn bộ tin (và tô màu lại khối code): tổng O(n²).
- Sửa: bỏ delta ở kênh cũ (hoặc để renderer ưu tiên `stream`); memo theo khối (chỉ parse lại khối cuối). Cần đo long task với câu trả lời 10k ký tự trước/sau.

### AS-18 Chế độ làm việc: mất chữ và gửi đôi
- Chỗ: `WorkView.tsx:42-55, 97, 191`.
- Tái hiện: (a) "Nói thêm" gửi thất bại (`ok:false`): ô đã xóa. (b) Đang "Đang bắt đầu", bấm Ctrl+Enter lần nữa: `start` chạy lại vì không kiểm `busy` (nút thì khóa). (c) Gõ mô tả việc dài rồi bấm X: mất (state cục bộ).
- Sửa: chỉ xóa khi `ok`; `if (busy) return`; cất nháp ngoài component.

### AS-19 Thẻ đề xuất trong khung chat không ngắt dòng chuỗi dài
- Chỗ: `MessageItem.tsx:64`; `styles/assistant.css` chỉ đặt `overflow-wrap:anywhere` cho `.act-text` trong `.aix-live-feed`.
- Tái hiện: đề xuất mở URL/đường dẫn dài không khoảng trắng: tràn ngang khung tin nhắn; dòng xem trước `.sub.wrap` thì bị cắt ("overflow:hidden" của `.sub`).
- Sửa: `.aix .action-card .act-text, .aix .action-card .sub.wrap { overflow-wrap:anywhere }`. Cần chụp xác nhận.

## P3

- AS-20 Bảng Markdown: `.aix .md { overflow-wrap:anywhere }` làm ô co tới từng ký tự thay vì cuộn ngang. Sửa: `.md-table td { overflow-wrap: break-word }`.
- AS-21 Nút "Chuyển" `autoFocus`: Enter giữ/bấm đúp khi gửi sẽ tự chấp nhận chuyển nhà cung cấp (AV:781). Sửa: bỏ autoFocus hoặc bỏ qua `repeat`.
- AS-22 Sau Dừng / nói chen, delta còn về trước `done` vẫn được đọc tiếp (AV:287-290). Sửa: đặt `speakRef=false`/`sp.id=null` khi dừng.
- AS-23 `micFailed` (mở phiên mic chung thất bại) luôn hiện "mic bị chặn" dù từng lượt vẫn nghe được (`LiveView.tsx:31`).
- AS-24 Khung phụ đề Live tự nhảy xuống đáy mỗi lô chữ, không cuộn lên đọc được (`LiveView.tsx:30`).
- AS-25 Orb bị gỡ giữa lúc kéo: `orbDragState.active` kẹt true, dò chuột của Orb đứng cho tới lần kéo sau (`orb/OrbHost.tsx:62-85`). Sửa: cleanup khi unmount.
- AS-26 Chuyển tab lúc trợ lý đang trả lời (không Live/đọc) gỡ cây; quay lại chỉ thấy phần đuôi của câu cho tới khi xong (`Expanded.tsx:69`, `chat-state.ts` `load`). Sửa: giữ cây cả khi hold `reply`, hoặc main trả phần đã nhận.
- AS-27 Phím nói (autoListen) bấm lúc đang trả lời bị bỏ, rồi có thể bật mic bất ngờ khi `voice.ready` đổi (AV:536-540).

## Chưa xác minh (cần đo/chạy)

- Kẹt "bận" nếu lượt kết thúc đúng giữa `chat:status` và `chat:get` lúc dựng lại (AV, effect tải ban đầu): cửa sổ rất hẹp.
- Cửa sổ island bị ẩn (toàn màn hình) không trong Live: rAF dừng nên lô stream dồn tới khi hiện lại.
