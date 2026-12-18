# Báo cáo Gói I: phát âm, nghe tiếng Anh, Live gọn, hover, cài lần đầu, hạn mức, điều khiển máy

Ngày: 2026-12-19. Nhánh `feat/i-integ` (gộp `i-tts`, `i-stt`, `i-live`, `i-hover`, `i-first`, `i-quota`, `i-yt`, `i-cu`, `i-hotkey` + một sửa lỗi của `feat/i-orbkey`). Chi tiết ở `NOTES/i-*.md`.

## Đã làm
- **Phát âm tiếng Việt**: bộ chuẩn hóa văn bản đọc (`tts-normalize-vi`, từ điển 311+ từ mượn): số/ngày/tiền/%/đơn vị/phiên bản/URL đọc thành chữ đúng; espeak đọc sai 34/37 số thử. 278 test, 0,42 ms/câu. Công tắc khẩn `AGENT_ISLAND_TTS_RAW=1`.
- **Nghe tiếng Anh + tên app**: WER tiếng Anh 62,2→48,4 %, lệnh tiếng Anh 34,5→16,1 %; khớp mờ tên app (note pad/nốt pát → Notepad), mở app bằng giọng có hỏi lại xác nhận, chỉ app trong danh sách; tiếng Việt không đổi (17,1→17,2 %).
- **Live**: bỏ ghim ⇒ thu về Orb nhưng vẫn nói chuyện; nói "ok nghỉ ngơi đi/kết thúc đi/tạm biệt/stop listening" ⇒ AI chào rồi tự dừng; câu mơ hồ ⇒ hỏi lại; tránh nhận nhầm ("đừng kết thúc", "kết thúc file này"). 129 ca test.
- **Phím tắt Orb**: "Trò chuyện với AI (bóng)" (mặc định Ctrl+Alt+Shift+O, đổi được) ⇒ Orb + phiên mới + nghe ngay; bấm lại thu lại và lưu phiên; bong bóng phụ đề.
- **Rê/nhấp chuột**: gốc là sự kiện `mouseout` giả sau mỗi lần đổi chế độ bắt chuột làm island chớp bắt/xuyên; đo bằng con trỏ thật: trượt 3/12 → 0/12, số lần đổi 5–10 → 1.
- **Cài lần đầu**: dấu `first-run.json` theo hồ sơ nên luôn mở Hướng dẫn một lần dù `~/.agent-island` còn cờ cũ; Agent ẩn mặc định, bật khi chọn "lập trình" hoặc khi có phiên Claude/Codex thật.
- **Hạn mức**: khối "Hạn mức" cho Claude và Codex (5 giờ, tuần, token hôm nay), nối status line an toàn (giữ lệnh cũ, hoàn tác được), ước tính token cục bộ không mạng.
- **YouTube**: "ẩn khi ứng dụng khác toàn màn hình" mặc định TẮT; trình duyệt/trình phát video không bao giờ làm island ẩn; hồ sơ Xem phim không còn nhận trình duyệt.
- **Điều khiển máy**: `ui_elements` (UI Automation, không cần ảnh), `batch`, xác minh sau thao tác, chống lặp; ảnh −71 %, lời gọi −49 % (24/24 tác vụ giả lập); sửa lỗi Codex từ chối mọi công cụ MCP.

## Kiểm chứng (nhánh tích hợp)
| Kiểm tra | Kết quả |
|---|---|
| typecheck, build | ✅ |
| vitest toàn bộ | ✅ 12 027 đạt / 14 bỏ qua, 0 đỏ |
| E2E (s1–s7, s9-notif 31/31, s9-live-hold 42/42, s10-*, s11, s12-first-run 25, s12-quota 28, s12-orb-chat 35, s12-i-yt 12, s12-hover 22/22 với con trỏ thật) | ✅ |
| Ảnh chuẩn giao diện | ✅ 128 ảnh cập nhật (tab Agent có khối Hạn mức, trang Phím tắt có phím Orb) |

Lưu ý khi chạy e2e trên máy thật: con trỏ chuột đang nằm giữa màn hình sẽ làm island mở do hover (hành vi mới đúng); đặt con trỏ ở góc trước khi chạy. Khi gộp, tôi đưa kiểm tra ý kết thúc bằng lời lên trước đường khớp tên ứng dụng (nếu không "kết thúc đi" rơi vào đường mở app).

## Chưa đạt / chưa thử thật
- ⚠️ Giọng nói, nghe tiếng Anh và bộ gõ chỉ đo bằng giọng tổng hợp; cần người thật thử (danh sách câu ở `NOTES/i-stt.md`). Phát âm chưa nghe bằng tai (`scripts/tts-compare.mjs` sinh WAV để so).
- ⚠️ Hover p95 ~20 ms (mục tiêu 16 ms, máy đo bận); Orb và hai màn hình lệch DPI chưa đo.
- ⚠️ Chrome F11/YouTube toàn màn hình thật chưa thử (chỉ test thuần).
- ⚠️ Điều khiển máy: mới thử `claude` thật ~11 lần ngắn; Codex điều khiển máy mới thử bằng MCP giả; UI Automation không giúp với canvas/game.
- ⚠️ "Hôm nay" của Codex chỉ là số token (không có thanh %); token Claude là ước tính.
- Phím tắt Orb: ô nhập dự phòng (máy không có giọng) chỉ dùng bàn phím.
