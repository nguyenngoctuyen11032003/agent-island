# Kiểm kê vùng Trợ lý / Orb / Live / Điều khiển máy

Phạm vi: rà tĩnh (đọc mã), chưa chạy app/test. Sinh từ handler/IPC trong mã. Cột "Kết quả": mã lỗi trong `findings-assistant.md`, "đọc: ổn" = đọc mã không thấy lỗi, "chưa thử" = cần chạy thật.

## Khung chat (`src/renderer/assistant/AssistantView.tsx`)

| Phần tử | Trạng thái cần thử | Kết quả |
|---|---|---|
| Nút Lịch sử / Mở rộng / Cuộc mới / Chế độ làm việc | idle, đang trả lời, Live | AS-03, AS-11 |
| Khung tin nhắn (cuộn, bám đáy, "Xuống cuối", "Hiện tin cũ hơn") | stream, touchpad, quay lại từ Làm việc | AS-04, AS-07 |
| Màn chào + 4 gợi ý | offline, bấm đúp | đọc: ổn |
| Hộp "Chuyển nhà cung cấp?" | gõ tiếp, thu island, Enter giữ | AS-01, AS-21 |
| Ghi chú "Đang sửa tin" / Hủy | có nháp sẵn, thu rồi mở lại | AS-10 |
| Hàng "Tự động → model" | đang gõ | đọc: ổn |
| Hàng "Sẽ gửi" (nguồn, hộp thư) | gõ, xóa chữ, gửi | đọc: ổn; lựa chọn hộp thư vẫn còn khi hàng bị ẩn (chưa thử) |
| Banner offline / thiếu CLI / thiếu khóa | mất mạng | AS-02 |
| Phím Ctrl+/ , Ctrl+Shift+M, Esc | đang ở tab khác khi Live | AS-09 |
| Vùng đọc cho trình đọc màn hình | stream, lỗi | đọc: ổn |

## Ô nhập (`Composer.tsx`, `compose-keys.ts`)

| Phần tử | Trạng thái | Kết quả |
|---|---|---|
| textarea (Enter, Shift+Enter, IME) | Telex của Windows | đọc: ổn (chặn isComposing/229) |
| Dán chữ dài | > 8000 ký tự | AS-08 |
| Gửi / Dừng | bấm dồn, đang đọc to | AS-12 |
| Đọc chính tả | whisper, Windows, bấm Live giữa chừng | AS-13, AS-14 |
| Nút Live | đang đọc chính tả | AS-14 |

## Tin nhắn (`MessageItem.tsx`, `Markdown.tsx`)

| Phần tử | Trạng thái | Kết quả |
|---|---|---|
| Chép / Sửa / Tạo lại | offline, nháp sẵn | AS-10 |
| Khối suy nghĩ | stream | đọc: ổn |
| Khối code (Chép, cuộn ngang), bảng | dòng dài, nhiều cột | AS-20 |
| Thẻ đề xuất (Xác nhận/Bỏ qua/Thử lại) | chữ dài không khoảng trắng, bấm đúp | AS-19; bấm đúp: main chặn, ổn |
| Thẻ lỗi (Thử lại/Kiểm tra/Cài đặt/Chuyển) | theo mã lỗi | đọc: ổn |

## Ngăn kéo (`Drawer.tsx`) và bộ chọn model (`ModelPicker.tsx`)

| Phần tử | Trạng thái | Kết quả |
|---|---|---|
| Tìm, mở, đổi tên (Enter/Esc/blur), xóa 2 lần, xóa hết | đang trả lời | AS-03, AS-06 |
| Bẫy focus, Esc | focus trong ngăn | đọc: ổn |
| Model: tìm, mũi tên, Enter, ghim, effort, thêm model, Kiểm tra lại | IME, bấm ngoài | đọc: ổn; model theo hội thoại: AS-06 |

## Live / giọng nói (`LiveView.tsx`, `voiceClient.ts`, `speaker.ts`, `useBargeIn.ts`, `useWinDictation.ts`)

| Phần tử | Trạng thái | Kết quả |
|---|---|---|
| Quả cầu (nghe/nghĩ/nói/chờ) | chạm ở mỗi pha | đọc: ổn |
| Nút Kết thúc, Esc | đang chép lời, đang tổng hợp giọng | AS-15, AS-16 |
| Nói chen | stream còn chạy | AS-22 (nhỏ) |
| Mic mở/đóng | hủy lúc đang mở mic, rời tab | AS-13 |
| Đọc to | việc giao xong, lỗi tức thì | AS-05 |
| Trạng thái chữ khi phiên mic lỗi | mở phiên thất bại | AS-23 |
| Khung phụ đề, thẻ quyền trong Live | câu dài, cuộn lên | AS-24 |
| Cài nhận dạng (tiến độ, Thử lại) | chưa sẵn sàng | đọc: ổn |

## Chế độ làm việc (`WorkView.tsx`)

| Phần tử | Trạng thái | Kết quả |
|---|---|---|
| Ô việc (Ctrl+Enter), chọn thư mục, mức quyền, CU, API | bấm dồn | AS-18 |
| Nói thêm, Dừng, Chép nhật ký, Việc mới | gửi thất bại, rời khung | AS-18 |
| Thẻ quyền (đếm ngược) | hết hạn | đọc: ổn |

## Orb và bong bóng (`orb/`)

| Phần tử | Trạng thái | Kết quả |
|---|---|---|
| Orb: bấm, Enter, rê dừng, kéo, menu phải | tắt orb giữa lúc kéo | AS-25 |
| Bong bóng: phụ đề, quyền, đề xuất, ô nhập, gửi | offline, đang bận | AS-02 |
| Bóng trò chuyện (phím tắt mở/đóng) | có nháp trong khung chat | AS-11 |
| Vòng lặp Orb / quả cầu (rAF, worker, timer) | ẩn, giảm chuyển động | đọc: ổn; đo CPU/RAM chưa thử |

## Lớp phủ Điều khiển máy (`cu/`, `main/cu/overlay.ts`)

| Phần tử | Trạng thái | Kết quả |
|---|---|---|
| Viên trạng thái + Dừng, thẻ hỏi/tạm dừng/đề xuất, trễ 700 ms | 100/150/200% chữ, DPR 1.25 | đọc: ổn; hình ảnh chưa thử |

## IPC main đã đọc

`main/chat.ts`, `main/chat-controller.ts`, `main/app/ipc-assistant.ts`, `main/audio/win-stt.ts`, `main/providers/claude-live.ts` (run/kill/warm), `main/modules/assistant.ts` (converse/warmLive). Chưa đọc sâu: `main/modules/voice.ts`, `main/audio/helper.ts`, `main/placement/orb.ts`, `main/cu/service.ts`.
