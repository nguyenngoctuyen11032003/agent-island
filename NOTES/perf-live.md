# Trò chuyện trực tiếp: độ mượt, và dung lượng sau cài (2026-12-23)

Đo bằng `scripts/perf-live.mjs` (app cô lập, mic giả đọc WAV tiếng Việt, whisper và Piper thật, Claude CLI giả). "Máy yếu" là giả lập:
giới hạn 4 luồng logic (`--affinity F`) và làm chậm luồng giao diện 3 lần (`--throttle 3`). CHƯA đo trên máy yếu thật.

## Nguyên nhân giật

1. Mạng dò tiếng nói (Silero, TypeScript) chạy trên luồng giao diện, hơn nửa thời gian script; đầu mỗi lượt nói phải tính lại đoạn âm thanh
   lấy lại nên đứng hình ~150 ms. Sửa: chạy trong Web Worker (`vad-worker.ts`, `vad-client.ts`), lùi về tính tại chỗ nếu worker không dùng được.
2. Mức mic (~12 lần/giây) làm render lại cả LiveView và App. Sửa: chỉ nút quả cầu nghe mức mic.
3. `resolvePalette` ghi/đọc kiểu xen kẽ 5 lần mỗi khi đổi trạng thái. Sửa: ghi hết rồi đọc.

## Trước / sau

Bốn lượt mỗi ô, xen kẽ bản cũ (main 0310a76) và bản mới; hai lượt sau đã gồm bố cục mới của khung trả lời. Thời gian khung hình tính bằng ms.

| Máy giả lập | Pha | Bản | p95 | lâu nhất | khung > 100 ms | script (ms/giây) |
|---|---|---|---|---|---|---|
| Yếu | màn Live đang mở | cũ | 7,1 / 34,8 / 7 / 7,1 | 56 / 125 / 49 / 63 | 0 / 5 / 0 / 0 | 153 / 126 / 170 / 89 |
| Yếu | màn Live đang mở | mới | 7 / 7 / 7 / 7 | 7 / 7 / 42 / 35 | 0 | 73 / 57 / 49 / 48 |
| Yếu | bóng đang nói chuyện | cũ | 20,9 / 20,8 / 7 / 7 | 77 / 63 / 63 / 49 | 0 | 199 / 227 / 126 / 137 |
| Yếu | bóng đang nói chuyện | mới | 7 / 7 / 7 / 7 | 28 / 21 / 35 / 28 | 0 | 107 / 75 / 43 / 44 |
| Yếu | thu lại / mở ra liên tục | cũ | 41,6 / 62,6 / 41,6 / 27,8 | 181 / 146 / 2500 / 125 | 4 / 6 / 2 / 1 | 183 / 163 / 216 / 229 |
| Yếu | thu lại / mở ra liên tục | mới | 20,9 / 13,9 / 13,9 / 14 | 56 / 28 / 28 / 35 | 0 | 116 / 142 / 101 / 98 |
| Thường | cả ba pha | cũ | 7 đến 20,8 | 7 đến 42 | 0 | 52 đến 79 |
| Thường | cả ba pha | mới | 7 đến 20,7 | 7 đến 35 | 0 | 26 đến 55 |

Máy thường vốn đã mượt nên chỉ giảm việc của luồng giao diện, khung hình gần như không đổi. CPU của tiến trình giao diện khi giới hạn 4 luồng mà không
làm chậm: 24 và 23 % (cũ), 31 và 19 % (mới), tức không khác rõ. Con số CPU cao hơn khi bật `--throttle` là do chính bộ làm chậm của CDP.
Các lượt đo sớm hơn trong ngày, lúc máy còn tải việc khác, từng cho p95 thu/mở của bản mới 41,6 đến 83 ms.

## Bộ nhớ khi nói chuyện liên tục

Hai bản chạy cạnh nhau 12,4 phút, 43 lượt hỏi đáp có đọc to. Bộ nhớ riêng của tiến trình giao diện tăng trong khoảng 8 phút đầu rồi dao động quanh một mức,
ở cả hai bản; heap JS đứng ở 8,6 đến 8,9 MB nên không phải rò rỉ vô hạn. Bốn mẫu cuối trung bình 233 MB (cũ) và 203 MB (mới). Số listener cuối: 1098 (cũ), 587 (mới)
nhờ nhả thẻ âm thanh ngay khi đọc xong mỗi câu (`speaker.ts`). Thu/mở khoảng 100 lần không nói: bộ nhớ không tăng.

## Đã thử nhưng loại bỏ

| Ý tưởng | Kết quả | Vì sao bỏ |
|---|---|---|
| Viết lại vòng nhân ma trận của VAD | 1,28 → 1,35 ms/khung | Không nhanh hơn |
| Hạ ưu tiên tiến trình whisper (BELOW_NORMAL) | thu/mở p95 41,6/41,6 → 41,7/41,7 ms (4 luồng); 34,8/34,7 → 34,7/27,9 ms (8 luồng) | Trong mức nhiễu |
| Bật tăng tốc GPU | 8 luồng: thu/mở p95 34,7 → 20,8 ms, nhưng CPU tiến trình GPU 50% → 88–129% | Mượt hơn nhưng chưa đo RAM và máy không GPU/RDP; `perf-render2.md` đã ghi nguy cơ island đen/nhấp nháy. Không đưa vào bản phát cho công ty |
| Nén LZX thay XPRESS8K | 133,5 MB so với 171,8 MB, nén lâu hơn (11,6 s) | Giải nén tốn CPU hơn khi đọc; XPRESS8K đã đạt mục tiêu dưới 200 MB |

## Dung lượng

Tổng kích thước tệp không đổi (~300,5 MB); chiếm trên đĩa 300,5 → 171,8 MB nhờ `compact /EXE:XPRESS8K` chạy cuối lúc cài (thêm ~3 s, một lần đo 27,5 s
khi đường dẫn có dấu và tệp vừa chép). Mã băm exe và asar không đổi. "Ứng dụng đã cài" của Windows vẫn hiện tổng kích thước tệp.
