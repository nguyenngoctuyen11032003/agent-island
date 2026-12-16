# Spec ngắn — Agent F (peeks-media)

## Mục tiêu
1. **Peeks**: island tự hiện ~2,5 s rồi tự thu khi: cắm/rút sạc (kèm % pin), đổi thiết bị âm thanh mặc định, Caps/Num Lock, đổi âm lượng/tắt tiếng. Mỗi loại bật/tắt riêng; debounce; một peek một lúc; tôn trọng Không làm phiền / đang họp.
2. **Thông báo**: (a) nghiên cứu; (b) phương án chạy được bản NSIS = `UserNotificationListener` không cần package identity (đã kiểm trên máy: `GetAccessStatus()` = Allowed, đọc + xóa toast được, sự kiện `NotificationChanged` KHÔNG có → đọc lại mỗi 1,5 s). Mặc định TẮT, xin phép rõ ràng trong app; chỉ mở app khi bấm; không lưu đĩa, không ghi log. Kèm trung tâm thông báo nội bộ + API `pushNotification()` cho module khác.
3. **Tránh toàn màn hình**: quyết định thuần `isFullscreen(facts)` + watcher có adapter (mặc định PowerShell/C# Win32). Ngoại lệ theo tên exe. API `createFullscreenWatch()` cho người tích hợp nối vào window.ts. Đổi màn hình/DPI: index.ts đã gọi `positionWindow` khi `display-*` (đã có) → chỉ ghi yêu cầu tích hợp phần ẩn/hiện.
4. **Lời bài hát**: LRCLIB (`/api/get`, fallback `/api/search`), mặc định TẮT (module `lyrics` + đồng ý quyền riêng tư `features.media.lyricsConsent`). Chỉ gửi tên bài, nghệ sĩ, thời lượng (đã chuẩn hóa). Timeout 6 s, cache đĩa `~/.agent-island/lyrics/`, cache âm 1 ngày, tôn trọng `Retry-After`. Parser LRC: nhiều timestamp/dòng, `[offset:]`, thẻ meta, `mm:ss`, `mm:ss.xx(x)`. Panel lời: dòng hiện tại + dòng kế, cuộn mượt, theo vị trí phát (nội suy từ `pos`+`at`), xử lý tua/tạm dừng.
5. **Ảnh bìa**: đã có sẵn ở baseline (media.ts đọc Thumbnail SMTC → data URL; `art.ts` trích màu nhấn có cache; `Cover` fallback chữ cái đầu). F dùng lại màu nhấn cho panel lời, không làm lại.
6. Mạng: chỉ LRCLIB, có công tắc, timeout, UA chung không nhận dạng người dùng; `dataNotice` trong fragment `media` và `notifications`.

## Ranh giới
- Logic thuần: `src/core/lyrics-lrc.ts`, `src/core/peek-rules.ts`, quyết định toàn màn hình trong `fullscreen-watch.ts` (không import electron) → test ở `tests/peeks-media/`.
- Main: `modules/{peeks,notifications,lyrics,fullscreen-watch}.ts`, `features/{peeks,notifications,media-extras}.ts`.
- IPC mới: `peeks:status`, `peeks:test`; `notif:list|dismiss|clear|open|access|open-settings|test`; `media:lyrics`, `media:lyrics-clear`. Không dùng `media:cmd`/`media:seek`.
- Renderer: `PeekView.tsx` (thanh mức âm lượng/pin, cho người tích hợp cắm vào notice), `NotificationsTab.tsx` + `media-extras/LyricsPanel.tsx` (tab island qua `tabs/notifications.ts`), trang Cài đặt `settings-tabs/{peeks,notifications}.tsx`.

## Tiêu chí xong
typecheck/test/build xanh, check-ownership đạt, chạy thật Windows 11 với dữ liệu cô lập (cổng 47705).
