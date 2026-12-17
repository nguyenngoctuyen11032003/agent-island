# Phát hiện kiểm kê (gộp dần từ các agent chỉ-đọc)

## A4 Media / giải trí / điều khiển
Đã kiểm, không lỗi: `core/art-contrast` đã nối renderer; `lyricsOffsets` đã áp ở main; ControlsTab, MirrorTab, MediaEmpty đủ trạng thái.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A4-01 | P1 | media-extras/LyricsPanel.tsx:36 | Chỉnh offset ±0,5 s không dịch lời cho tới khi đổi bài | tăng nonce / áp offset ở renderer |
| A4-02 | P1 | MediaTab.tsx:168-174 | Thiếu nút Xáo trộn/Lặp (cần kênh IPC); "Thích" không có trong SMTC | thêm nút theo caps, ẩn Thích |
| A4-03 | P2 | MediaTab.tsx:171 | aria-label Phát/Tạm dừng không đổi theo trạng thái | đổi theo `playing` |
| A4-04 | P2 | ToolsTab.tsx:221 | `notes:save` không try/catch, timer không dọn | bọc lỗi, cleanup |
| A4-05 | P2 | SystemTab.tsx:233; main/modules/system.ts:129 | so sánh chuỗi tiếng Việt từ main | main trả mã, renderer dịch |
| A4-06 | P3 | MirrorTab.tsx:138 | camera đã rút → Thử lại lặp mãi | rơi về camera mặc định |
| A4-07 | P3 | ShelfTab.tsx:117,126 | aria-hidden + aria-label; QR thiếu nhãn | sửa ARIA |
| A4-08 | P3 | SystemTab.tsx:205,241,248 | meter thiếu valuetext, class lặp, snooze không phản hồi | sửa |
| A4-09 | P3 | ToolsTab.tsx:277,206 | locale cứng vi-VN/en-US; deps effect thiếu | dùng locale chung |
| A4-10 | P3 | Chips.tsx:304-316 | countdown thiếu role/fallback tone | thêm |
| A4-11 | P3 | PeekView.tsx:275 | ARIA đọc lặp | bỏ trùng |
| A4-12 | P3 | MediaTab.tsx:55 | khóa i18n ép `as never` | khai báo vào kiểu Key |
