# i-live — Live: bỏ ghim thì thu về Orb, kết thúc bằng lời

Phản hồi gốc: "bỏ ghim AI ở chế độ trò chuyện vẫn đứng ở giao diện đang nghe". Gói H làm Live không bị thoát nhầm (hold) nên bỏ ghim island vẫn mở — sai ý.

## Hành vi mới

| Sự kiện khi đang Live | Trước (Gói H) | Nay |
|---|---|---|
| Bỏ ghim (nút Pin, ghim cứng) | island đứng mở nhờ hold | **thu về Orb ngay**, Live tiếp tục (không cắt câu AI đang nói); chạm Orb mở lại |
| Ghim mềm + chuột rời / bấm ngoài / mất focus / hover hết hẹn | đứng mở | **thu về Orb**, Live tiếp tục |
| Ghim cứng + chuột rời / mất focus / bấm ngoài | đứng mở | không đổi (đang ghim) |
| Thông báo / hook / đổi hồ sơ tới | bỏ qua | không đổi (bỏ qua) |
| Bản nháp đang gõ / kéo thả / hộp quyền chờ | đứng mở | không đổi (đứng mở) |
| Hộp quyền tới lúc Live đang thu ở Orb | (Orb) | **island mở lại ở màn Live** để duyệt (không tự duyệt); duyệt xong tự thu về Orb nếu vẫn Live |
| Bỏ ghim khi đang có hộp quyền chờ | — | ở lại để duyệt |
| Esc / nút Kết thúc / im lặng 5 phút (cảnh báo 45 s) | kết thúc | không đổi |
| **NÓI ý kết thúc** | không có | trợ lý chào ngắn rồi tự dừng sạch |

Cài đặt: `src/core/activity-holds.ts` — trigger mới `"unpin"` (UserTrigger), `LIVE_SOFT_TRIGGERS` (pointer-leave/out, outside-click, blur, hover-timeout); `decideCollapse`: Live + chỉ còn hold live/reply/speech + trigger mềm ⇒ `to-orb`, còn hold khác (draft/drag/permission/capture/pointer) ⇒ `ignore`.
`App.tsx` (gọn): `decisionHolds()` (thêm hold "permission" khi có quyền chờ, không đổi kho hold toàn cục), `softUnpin()` cho 3 đường ghim mềm, `togglePin()` cho nút Pin, nhánh hover-timeout, hiệu ứng "quyền tới lúc Orb", và sửa lỗi thật: hẹn giờ 800 ms "về trang chủ" đọc `keepRef` lúc nổ (trước đó thu về Orb xong cây trợ lý bị gỡ → Live chết).

## Kết thúc bằng lời

`src/core/voice-end-intent.ts` (thuần): `detectEndIntent(text) → end | ask | none`, `confirmEnd` (có/không sau câu hỏi lại), `endStep(text, awaiting)`, `endReplies(lang)`.
- Chỉ khớp khi **cả câu** là mệnh lệnh ngắn (≤ 12 từ); bóc từ đệm đầu/đuôi ("ok", "bạn", "giúp tôi", "please"...). Câu có đối tượng khác ("kết thúc file này giúp tôi", "dừng tiến trình npm", "dừng nhạc"), phủ định ("đừng kết thúc", "don't stop listening"), câu ghép có việc khác ("viết email rồi kết thúc đi") ⇒ `none` = hội thoại thường.
- Mơ hồ ("dừng", "stop", "đủ rồi", "chào nhé", "that's it") ⇒ `ask`: AI nói "Bạn muốn mình dừng trò chuyện chứ?", nghe có/không trong 20 s.
- Không dấu cũng nhận ("ket thuc di", "tam biet"); mẫu dễ trùng nghĩa khi bỏ dấu ("dung"=dừng/dùng/đúng, "nghi"=nghỉ/nghĩ) hạ xuống `ask`.
- Điểm gọi: `AssistantView.tsx`, trong xử lý transcript chế độ `live`, ngay trước `send(...)` (sau khối xác nhận/bỏ qua đề xuất — "thôi nhé" khi đang có đề xuất chờ vẫn là "bỏ qua"). **Không sửa `voice-intent.ts`.** Kết thúc: `setEnding` → nói "Ok, mình nghỉ nhé." → hết tiếng (hoặc 1,6 s nếu không có giọng; trần 15 s) → `setLive(false)` (đường dừng hiện có: live-end, tắt mic, thả hold/Orb). Mic không mở lại trong lúc chào.
- Prompt Live (`VOICE_STYLE` trong `src/main/modules/assistant.ts`): nói tự nhiên không cần kết thúc; biết lệnh nghỉ (chỉ chào một câu nếu lọt tới AI); mơ hồ thì hỏi đúng một câu; dừng việc khác ≠ kết thúc.
- Hook kiểm thử CDP `ai:live-transcript` (như `ai:smart-preview`): đưa câu "vừa nghe" vào đường xử lý Live, chỉ khi Live đang bật.

## Kiểm chứng

- `tests/voice-end-intent.test.ts`: bảng 129 câu (vi có/không dấu, en; nhận đúng + tránh nhận nhầm) + biên + hỏi lại/trả lời + prompt. `tests/core/activity-holds.test.ts` cập nhật (+ test thuộc tính).
- e2e `s9-live-hold.mjs` sửa kỳ vọng và thêm ca: xem kết quả cuối ở báo cáo.

## Nợ / ⚠️

- Nhận dạng giọng đôi khi "ảo giác" ra "bye"/"thank you" khi chỉ có tiếng ồn ⇒ có thể tự kết thúc nhầm; đã có VAD chặn trước, agent i-stt nên lọc ảo giác ở tầng nhận dạng.
- Mic/loa thật chưa thử (không bơm được qua CDP): nói "kết thúc đi" thật, bỏ ghim lúc AI đang nói (câu không bị cắt — dựa vào cây trợ lý giữ nguyên ở Orb).
- Chưa đo logic hit-test chuột trên Orb (agent i-hover).
