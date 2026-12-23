# Trợ lý: vừa làm vừa trò chuyện

- **Lời nói tới khi đang trả lời**: `ChatController.submit`. Chưa ra chữ → ngắt câu trả lời, lượt mới được báo là câu trước chưa làm. Đang ra chữ → chờ tối đa 1,5 s cho xong (khối hành động nằm cuối câu). Chỉ ngắt câu trả lời, không bao giờ dừng việc đang chạy.
- **Lệnh cho việc đang chạy**: câu ngắn và rõ (`parseTaskCommand`) làm ngay, không gọi mô hình; còn lại mô hình chọn `steer` / `stop_task`. Tình trạng việc đi trong tin của từng lượt (`turnPrefix`), không nằm trong lời nhắc hệ thống vì đổi lời nhắc là dựng lại tiến trình Live.
- **Dữ liệu không tin cậy**: `stop_task`, `web`, `play` chỉ tự chạy khi có gốc trong lời người dùng; `steer` có một từ hay con số không phải của người dùng thì chuyển nguyên văn câu người dùng. Không đủ gốc → thẻ chờ bấm.
- **`work`/`computer` chỉ tự chạy khi người dùng nhờ** (`core/job-wish.ts`): câu là lệnh (không hỏi, không cấm, không kể) hoặc việc mô hình viết ra nhắc lại ít nhất nửa câu họ nói. Mô hình diễn thêm chữ lạ thì giao NGUYÊN VĂN câu người dùng, mỗi lượt một lần. Gật với câu trợ lý vừa đề nghị ("… nhé?" → "ừ") cũng là nhờ. Hỏi tin mới hay hỏi về máy ("giá vàng hôm nay", "Desktop có file gì") chỉ mở đường cho `work`. Còn lại là thẻ chờ, giữ chữ mô hình để đọc.
- **YouTube**: đọc trang kết quả một lần (không cookie), chấm điểm tên/kênh/độ dài; không chắc → mở trang kết quả và nói rõ.

## Đo thật 2026-12-23 (một máy, ít mẫu)

`LiveSession` với đúng lời nhắc của app, ba lượt mỗi model, ms tới chữ đầu / xong câu:

| model | lượt 1 | lượt 2 | lượt 3 |
|---|---|---|---|
| sonnet | 1186 / 2459 | 1356 / 2656 | 993 / 2418 |
| opus | 1423 / 3381 | 1843 / 3913 | 1810 / 3536 |
| fable | 1396 / 3384 | 1837 / 3880 | 1321 / 3220 |

Lời nhắc ngắn (đo riêng): haiku 2038, 1183, 1103; sonnet 1537–2145 rồi 881; sonnet effort low 1947, 1171, 872. Haiku không cho chữ đầu sớm hơn rõ rệt nên không còn được tự chọn.

`scripts/eval/run-talk.mjs` (16 ca tiếng Việt): sonnet 16/16, opus 16/16.
