# Agent F — Peeks, thông báo, tránh toàn màn hình, lời bài hát

Nhánh `feat/peeks-media`. Spec: `NOTES/peeks-media-spec.md`.

Phiên đầu viết phần main và logic thuần (đến 15:04 ngày 16/12/2026). Phiên sau tiếp quản, làm toàn bộ phần renderer và kiểm tra trên app thật.

## Đã làm

1. **Peeks**
   - Island tự hiện ngắn rồi tự thu khi:
     - cắm hoặc rút sạc (kèm % pin);
     - Windows đổi thiết bị âm thanh mặc định;
     - bật/tắt Caps Lock hoặc Num Lock;
     - đổi âm lượng hoặc tắt tiếng.
   - Trạng thái đọc bằng một tiến trình PowerShell thường trú.
   - Logic thuần ở `src/core/peek-rules.ts`:
     - chờ ổn định, để không hiện khi cắm sạc chập chờn hoặc khi Windows liệt kê thiết bị nhiều nhịp;
     - xếp ưu tiên (sạc > thiết bị âm thanh > phím khóa và âm lượng);
     - chỉ một peek tại một thời điểm, peek chờ quá 5 s thì bỏ;
     - tôn trọng Không làm phiền và đang họp.
   - Peek là hoạt động mức ưu tiên 2 với key `peek`, tự hết hạn.
   - Mỗi loại peek có công tắc riêng, có nút "Thử" và chỉnh được thời gian hiện.
   - `PeekView.tsx` là thân peek có thanh mức cho âm lượng và pin. Người tích hợp cắm vào (xem dưới).
2. **Thông báo**
   - Kết quả nghiên cứu: trên bản NSIS (không có package identity), `UserNotificationListener` vẫn chạy được. Đã kiểm trên máy:
     - `GetAccessStatus()` trả `Allowed`;
     - đọc và xoá được toast;
     - không có sự kiện `NotificationChanged`, nên phải đọc lại mỗi 1,5 s.
   - Phương án đã làm:
     - "Chép thông báo Windows" mặc định tắt. Phải đồng ý một màn hình giải thích riêng tư mới bật được; nếu chưa đồng ý, `validate` luôn ép `mirrorWindows` về false.
     - Thông báo chỉ giữ trong bộ nhớ (tối đa 50); không ghi đĩa, không ghi log.
     - Bấm thông báo chỉ mở app gửi nó qua `explorer.exe shell:AppsFolder\<AUMID>`. Lệnh chạy bằng mảng tham số, AUMID được kiểm dạng.
     - Đóng thông báo trên island cũng xoá nó khỏi trung tâm thông báo của Windows.
     - Có danh sách app không chép, và tuỳ chọn ẩn nội dung (nội dung cũng bị ẩn ở chế độ riêng tư).
   - Trung tâm thông báo nội bộ: `pushNotification()` trong `src/main/modules/notifications.ts` là API cho module khác đẩy thông báo lên island.
   - Tab "Thông báo" trên island:
     - danh sách, nút đóng từng cái và "Xoá tất cả";
     - trạng thái rỗng;
     - dòng trạng thái quyền: chưa bật chép, bị Windows chặn (kèm nút mở cài đặt Windows), đang kết nối, lỗi.
3. **Tránh toàn màn hình** (`src/main/modules/fullscreen-watch.ts`)
   - Hàm thuần `decideFullscreen(facts, cfg, islandRect)` cùng watcher có adapter (mặc định đọc cửa sổ trước bằng PowerShell/Win32).
   - Có danh sách ngoại lệ theo tên tiến trình.
   - API `createFullscreenWatch()` có sẵn cho `window.ts` dùng. Chưa nối (xem dưới). Trang Cài đặt nói rõ việc nối đang chờ.
4. **Lời bài hát đồng bộ**
   - Nguồn LRCLIB (`/api/get`, dự phòng `/api/search`), giống Quiera. Kết quả chọn theo tên, nghệ sĩ và thời lượng.
   - Mặc định tắt. Cần cả module `lyrics` bật và `features.media.lyricsConsent`.
   - Chỉ gửi tên bài, nghệ sĩ và thời lượng đã chuẩn hoá.
   - Giới hạn và bộ nhớ đệm:
     - timeout 6 s, tôn trọng `Retry-After`;
     - cache lời trên đĩa `~/.agent-island/lyrics/`, giữ 1–365 ngày, mặc định 30;
     - cache kết quả "không tìm thấy" trong 1 ngày.
   - Parser LRC (`src/core/lyrics-lrc.ts`): nhiều timestamp trên một dòng, `[offset:]`, thẻ meta, `mm:ss`, `mm:ss.xx(x)`.
   - Tab "Lời bài hát" trên island:
     - dòng đang hát được tô dần theo tiến độ, dòng kế mờ hơn;
     - danh sách cuộn mượt bằng `transform`;
     - vị trí nội suy từ `pos` và `at` của SMTC, nên đúng khi tua hoặc tạm dừng;
     - màu nhấn lấy từ ảnh bìa (`art.ts` có sẵn).
   - Các trạng thái của tab:
     - chưa phát gì, đang tìm, cần đồng ý (đồng ý ngay tại chỗ);
     - không tìm thấy, nhạc không lời;
     - LRCLIB giới hạn lượt gọi hoặc lỗi, kèm nút "Thử lại";
     - chỉ có lời không đồng bộ.
5. **Ảnh bìa và màu nhấn**: đã có sẵn từ trước (`media.ts` đọc thumbnail SMTC, `art.ts` trích màu, `Cover` dùng chữ cái đầu khi không có ảnh). F dùng lại màu nhấn cho tab lời, không làm lại.
6. **Mạng**
   - Chỉ gọi LRCLIB, có công tắc và timeout, User-Agent chung không nhận dạng người dùng.
   - `dataNotice` có trong fragment `peeks`, `notifications` và `media`, để trang "Dữ liệu của bạn" tổng hợp.
7. **Trang Cài đặt**
   - "Peeks, toàn màn hình & lời bài hát": bật module Peeks; từng loại peek kèm nút Thử; thời gian hiện; tránh toàn màn hình và ngoại lệ; bật lời bài hát qua màn hình đồng ý; thu hồi đồng ý; số ngày giữ cache; dung lượng cache và nút xoá.
   - "Thông báo": bật module; gửi thử; chép thông báo Windows qua màn hình đồng ý; trạng thái quyền Windows; thu hồi đồng ý; hiện nội dung; app không chép; mẹo tắt biểu ngữ của Windows.
8. **Test** `tests/peeks-media/` có 6 file và 64 test. Chúng phủ:
   - parser LRC, chuẩn hoá tên bài và chọn bản khớp;
   - dịch vụ lời (cache, Retry-After, không đồng ý thì không gọi mạng);
   - quy tắc peek (debounce, ưu tiên, bỏ peek cũ);
   - phát hiện toàn màn hình (adapter giả);
   - chép thông báo (parser dòng, AUMID);
   - logic giao diện: dòng đang hát khi phát, tạm dừng và tua; ánh xạ trạng thái lời; thời gian tương đối; dòng trạng thái quyền; peek; danh sách ngoại lệ.

## File đã đổi

Tất cả đều thuộc danh sách sở hữu của Agent F.

- **Main**
  - `src/main/modules/{peeks,notifications,lyrics,fullscreen-watch}.ts`
  - `src/main/features/{peeks,notifications,media-extras}.ts`
  - `src/main/settings-fragments/{peeks,notifications,media}.ts`
- **Core**: `src/core/{lyrics-lrc,peek-rules}.ts`
- **Renderer**
  - `src/renderer/{PeekView,NotificationsTab}.tsx`
  - `src/renderer/media-extras/{LyricsPanel.tsx,lyrics-view.ts,notif-view.ts}`
  - `src/renderer/tabs/notifications.ts`
  - `src/renderer/settings-tabs/{peeks,notifications}.tsx`
  - `src/renderer/styles/{peeks,media-extras}.css`
  - `src/renderer/i18n/{peeks,notifications,media}.ts`
  - `src/renderer/types/{peeks,notifications,media}.d.ts`
- **Test và ghi chú**: `tests/peeks-media/**`, `NOTES/peeks-media{,-spec}.md`

## Kiểm tra tự động

`npm run typecheck`, `npm test` (80 file, 950 test, sau khi gộp main mới nhất) và `npm run build` đều đạt. `check-ownership F` cũng đạt.

## Đã chạy thật trên Windows 11

App chạy cô lập với HOME tạm. Các module notifications, peeks và lyrics được bật.

- **Peeks**: `peeks:status` đọc đúng trạng thái máy: đang cắm sạc, pin 47%, Num Lock bật, âm lượng 100%, thiết bị "Speakers (Realtek(R) Audio)". Bấm thử peek âm lượng thì island thu gọn hiện "Âm lượng 100%".
- **Thông báo**:
  - "Gửi thông báo thử" đưa thông báo lên island.
  - Tab Thông báo hiện danh sách, chấm số 2 trên dock, và dòng "Chỉ hiện thông báo của Agent Island…".
  - Bấm × thì thông báo được đóng.
- **Lời bài hát**:
  - Khi máy đang phát nhạc, nút Lời bài hát hiện trên dock.
  - Chưa đồng ý thì tab hiện màn hình xin đồng ý, và `media:lyrics` trả `consent`, không gọi mạng.
- **Cài đặt**:
  - Hai trang hiển thị đúng, các công tắc được lưu.
  - Bật "Chép thông báo Windows" thì hiện màn hình "Trước khi bật". Chưa bấm Đồng ý thì công tắc vẫn tắt.

## Chưa kiểm chứng

- **Lời bài hát với LRCLIB thật**, gồm hiển thị lời đồng bộ khi phát, tua và tạm dừng. Lần thử cố ý không bấm Đồng ý để không gửi tên bài đang phát thật của máy ra ngoài. Phần này đã có test với `fetch` giả và test cho logic dòng.
- **Chép thông báo Windows thật** trong lần chạy này. Lần thử không đọc thông báo thật của máy. Phiên trước đã kiểm `GetAccessStatus()` = Allowed và đọc/xoá được toast.
- **Peek sạc và thiết bị âm thanh bằng thao tác thật** (rút sạc, cắm tai nghe). Mới thử bằng nút Thử.
- **Tránh toàn màn hình trên app thật**: chưa được nối vào cửa sổ island.
- Các theme khác ngoài Classic và chế độ Liquid Glass.

## Nguồn tham khảo

Hành vi đối chiếu với quiera-island (`peeks.rs`, `notifications.rs`, `lyrics.rs`, `fullscreen.rs`, `platform/windows/*`; GPL-3.0, chỉ đọc). Không chép mã; script PowerShell và parser đều tự viết. Dùng LRCLIB vì Quiera cũng dùng; API công khai, không cần khoá.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Tránh toàn màn hình**: trong `src/main/window.ts` hoặc `index.ts`, tạo watcher như sau:

   ```ts
   createFullscreenWatch({
     config: () => {
       const p = fragmentOf(settings, peeks);
       return { enabled: p.avoidFullscreen, exceptions: p.fullscreenExceptions };
     },
     islandMonitor: () => screen.dipToScreenRect(null, screen.getDisplayMatching(island.getBounds()).bounds),
     onChange: (fs) => (fs ? island.hide() : island.showInactive()),
     log,
   });
   ```

   - Gọi `start()` khi app sẵn sàng.
   - Gọi `refresh()` trong các sự kiện `screen` `display-*` (bên cạnh `positionWindow` đã có).
   - Gọi `stop()` khi thoát.
   - Mặc định watcher dùng `powershellProbe()`.
2. **Thân peek**: trong `App.tsx` hoặc phần notice, khi hoạt động có `key === "peek"`, hiển thị `<PeekView data={activity.data} />` thay cho dòng summary, để có thanh mức âm lượng và pin. Summary hiện tại vẫn hiện đúng chữ.
3. **Bấm thông báo trên island thu gọn**: hoạt động `latest` của module notifications mang `data: { id, source }`. Nơi xử lý bấm nên mở tab `notifications`, hoặc gọi `notif:open` khi `source === "windows"`.
4. **Module khác muốn đẩy thông báo**: import `pushNotification` từ `src/main/modules/notifications.ts`. Hàm trả `false` khi module Thông báo tắt.
5. **Tên trang**: trang "Thông báo" của F nằm cạnh trang có sẵn "Thông báo & tập trung". Nếu thấy dễ nhầm, người tích hợp có thể đổi `id` trang F thành `notify`, để nội dung F được chèn vào cuối trang có sẵn.
