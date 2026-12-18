# perf-render2: icon chạy, đồng hồ giây, trò chuyện dài

Đo bằng `node scripts/perf-render.mjs --secs 8` trên bản build (Electron cô lập, vẽ phần mềm). Máy bận nên số dao động ±20%.
Trước = `feat/integ-final` (62a339f); Sau = nhánh `feat/perf-render2`. Script đo mới có thêm pha: cuộc trò chuyện dài (160 tin Markdown mồi sẵn qua `launchApp({ seed })`), cuộn chat, stream thử (`AGENT_ISLAND_MOCK_CHAT=1`), cuộn dock bằng bánh xe.

## Đã làm

1. Icon `.ic-run` (trạng thái "đang chạy"): 3 thanh SVG `<path>` thành 3 `<i>` HTML trong `<span class="ic-run">` (icons.tsx `RunBars`), animate `transform: scaleY` + `will-change: transform` nên lên lớp compositor, không bắt tính lại kiểu mỗi khung hình. Hình giữ nguyên (cùng toạ độ viewBox 16, đầu bo tròn). Vẫn dùng lưới calm 10 khung/giây, tạm dừng khi `.pill.still`, tắt khi giảm chuyển động (`.stage.rm`, `prefers-reduced-motion`).
2. `now` mỗi giây: `App` không còn đưa `now` vào `Expanded`; `useNow` ở App chỉ chạy khi `mode === "notice"` hoặc viên thuốc có đếm ngược. Đồng hồ chung `useClock(step)` trong `useSnapshot.ts` (một `setVisibleInterval` 1 s cho mọi người nghe, tắt khi hết người nghe/trang ẩn) + `<Tick step>` (Tick.tsx) bọc riêng từng tab có dùng giờ: Trang chủ, Tác tử, Hồ sơ (popover) chạy 1 s chỉ khi có số đếm giây thật (phiên đang chạy/chờ, Pomodoro, cuộc gọi, nhạc đang phát), ngược lại 1 phút; Công cụ chỉ 1 s khi Pomodoro chạy; tab mở rộng (ext) 15 s. Trợ lý, Kệ, Hệ thống, dock, tiêu đề không nhận `now` nên không render lại.
3. Trò chuyện dài: `AssistantView` chỉ dựng 60 tin cuối (`RENDER_WINDOW`), nút "Hiện N tin cũ hơn" mở dần và giữ nguyên vị trí đang đọc. (`MessageItem` và `Markdown` vốn đã `memo`, nên không cần đổi thêm.)

## Số đo (trước -> sau)

| Pha | Trước | Sau |
|---|---|---|
| Mở tab Trợ lý, cuộc 160 tin: node DOM | 8129 | 3130 |
| Mở tab Trợ lý: tác vụ dài nhất | 734 ms (khung dài nhất 812 ms) | 363 ms (403 ms) |
| Mở cuộc dài (pha): commit/s, script ms/s | 5.9, 31 | 1.3, 20 |
| Nghỉ ở Trợ lý với cuộc dài: commit/s | 2.2 | 0 |
| Cuộn chat dài: commit/s | 5.4 | 0.95 |
| Stream thử: commit/s | 1.2 | 0.2 |
| Nghỉ tab Công cụ (timer/notes) khi có phiên chạy: commit/s | 0.99 | 0 |
| Nghỉ tab Tác tử (có phiên chạy): commit/s | 0.99 | 0.66 |
| Nghỉ trang chủ island bung: commit/s | 1.0 | 0.6-0.75 |
| Đổi tab (tổng, kể cả mở cuộc dài): style ms/s, layout ms/s | 163, 148 | 110, 121 |
| Heap sau đổi tab | 16 MB | 8 MB |

Còn lại ~0.6 commit/s ở Trang chủ/Tác tử là đồng hồ "đang chạy 12s" của phiên đang chạy (cần thiết). Vẽ icon chạy ở island thu viên thuốc vốn bị `.pill.still` tạm dừng nên số ở pha nghỉ-viên-thuốc không đổi (0 hoạt ảnh, 0 style).

## GPU (chỉ báo cáo, không đổi)

`src/main/index.ts` gọi `app.disableHardwareAcceleration()` (kèm `renderer-process-limit=1`, `process-per-site`) có chủ đích: giảm RAM khi rảnh (bỏ tiến trình GPU riêng) và tránh GPU lỗi kéo sập tiến trình Browser (xem NOTES/audit-perf.md, ghi chú `in-process-gpu`). Hệ quả đã biết: cửa sổ trong suốt vẽ bằng phần mềm, nên hoạt ảnh lặp bị giới hạn bằng lưới calm và tạm dừng khi nhàn rỗi. KHÔNG bật lại: một số máy (trình điều khiển cũ, cửa sổ trong suốt + `WS_EX_LAYERED`) sẽ làm island đen hoặc nhấp nháy, và cần thử trên nhiều máy. Nếu muốn, hướng an toàn là cờ cấu hình thử nghiệm (mặc định tắt) cho máy có GPU rời.

## Chưa làm / ghi chú

- Markdown stream: mỗi token vẫn phân tích lại cả tin đang stream và dựng lại các khối của riêng tin đó (khối chưa memo vì `parseMarkdown` trả đối tượng mới); đo thấy rẻ (0.2 commit/s, ~8 ms script/s) nên để nguyên.
- `content-visibility: auto` cho hàng tin nhắn đã cân nhắc nhưng bỏ: containment paint cắt viền focus của nút sao chép ở mép hàng; cửa sổ dựng 60 tin đã đủ.
- CSS island (329 KB) vẫn nạp một lần; tách theo tab cần kiểm thứ tự nạp riêng.
