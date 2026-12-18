# h-vfast — trò chuyện giọng nói nhanh hơn (đường ống SAU khi có chữ)

Mục tiêu người dùng: "tôi nói xong đợi hơi chậm, phản hồi lại cũng hơi chậm". Phạm vi: từ lúc có chữ đến lúc nghe tiếng đầu tiên (TTFA). KHÔNG đụng STT/endpointing (của h-stt).

## Ràng buộc bổ sung của người dùng (đã tuân thủ)
- Tiến trình `claude` bền vững chỉ dùng CLI đã đăng nhập (gói đăng ký). Không có đường nào tự chuyển sang API trả tiền (`assistantProvider === "api"` giữ nguyên, không warm).
- Không gọi thừa: khởi động trước (`chat:live-warm`) CHỈ dựng tiến trình + gửi `control_request initialize` (không gọi model, test `warm chỉ dựng tiến trình… KHÔNG gửi lời nhắn nào` và e2e s10 kiểm). Không đoán trước, không thăm dò model.
- Thử lại: tối đa MỘT lần, và chỉ khi tiến trình chết trước khi có chữ nào; treo/hết giờ → báo lỗi, không thử lại.
- Tiến trình tự tắt khi hết Live (`chat:live-end`), khi thoát app (force), và khi rảnh quá 4 phút.
- Tự đo bằng model thật: **10 lượt tổng** (5 lượt thăm dò giao thức + 5 lượt của `voice-latency.mjs --real`), câu ngắn.
- Máy không có/chưa đăng nhập Claude → tự dùng Codex nếu sẵn sàng (và ngược lại), tin trả lời ghi `provider` thật đã dùng; cả hai thiếu → lỗi rõ kèm hướng dẫn.

## Đã làm
1. **Đo** — `scripts/voice-latency.mjs` (`--real` ≤10 lượt model thật + Piper thật nhiều mẫu; `--fake` mô phỏng; `--trace <tệp>` tóm tắt mốc ghi từ app) + mốc trong app chỉ khi `AGENT_ISLAND_VOICE_TRACE=1|<tệp.jsonl>` (`src/main/chat-trace.ts`, `src/renderer/assistant/voice-trace.ts`): `t0` chữ sẵn sàng → `sent` giao CLI → `firstDelta` token đầu → `streamOut`/`streamIn` → `chunk1` câu đầu đủ đọc → `wav` Piper trả WAV → `play` âm thanh bắt đầu (TTFA) → `mic` mở lượt kế. Dữ liệu cục bộ, chỉ tên mốc + thời điểm, không nội dung hội thoại (có test).
2. **Tiến trình Claude bền vững** (`providers/claude-live.ts`, nối ở `claude-cli.ts`): `claude -p --input-format stream-json --output-format stream-json` (cờ xác minh bằng `claude --help` 2.1.348 và thử thật trên máy). Một tiến trình cho cả phiên Live; lượt sau chỉ gửi câu mới (CLI giữ ngữ cảnh), lệch ngữ cảnh (tạo lại/hội thoại khác) → dựng lại + gửi cả lịch sử; đổi model tại chỗ bằng `set_model` (đã thử thật: đổi được, model lạ báo lỗi); **nói chen = `interrupt`** (thử thật: control_response ≈2 ms, `result` +≈5 ms; nhanh hơn kill + khởi động lại ≈0,4–1,3 s); chết giữa chừng → dựng lại + gửi lại một lần; treo (60 s không có dòng nào) → giết + báo timeout; ngắt không phản hồi sau 3,5 s → dựng lại. Cờ không hiểu (CLI cũ) → tự về cách cũ 10 phút (`AGENT_ISLAND_LIVE_PERSIST=0` tắt hẳn). **Rào an toàn y nguyên** (`claudeLiveArgs` = `claudeArgs` + `--input-format stream-json`: `--tools ""`, `--strict-mcp-config`, không `--mcp-config`, `--no-session-persistence`; test đối chiếu `unsafeReasons`; `tests/providers/safety.test.ts` không sửa).
3. **Codex**: `codex exec` không bền vững → giữ nguyên; thêm `warm()` (dò CLI/đăng nhập trước, không tốn token).
4. **TTS sớm**: `SentenceChunker` nhận `firstMin` (=8, `FIRST_CHUNK_MIN`): câu đầu đọc ngay ở dấu phẩy/ngắt nhịp đầu tiên (mặc định không đổi hành vi cũ); prompt Live bảo mở đầu bằng cụm ngắn tự nhiên; Piper khởi động trước lúc bắt đầu Live (nạp mô hình + suy luận thử một lần).
5. **Bỏ chờ thừa**: chữ ĐẦU TIÊN của câu trả lời đi ngay (không chờ nhịp gộp 40 ms), giọng nói gộp 16 ms thay 40 ms; `core/live-timing.ts`: chờ trước khi mở lượt nghe 250 ms cố định → 120 ms (vừa nghe loa xong, để tắt đuôi vọng) / 30 ms (còn lại). `getFast` giữ (cần để có đường dẫn CLI; sau `warm` đã có cache nên không tốn thêm lần chạy lệnh nào).
6. **Chất lượng trò chuyện**: lời nhắc Live viết lại (`VOICE_STYLE`): xưng "mình/bạn" nhất quán, câu mở đầu ngắn, độ dài theo ngữ cảnh (1–3 câu, việc phức tạp tối đa ~6 câu, ý chính trước, hỏi "nghe tiếp không"), không đọc danh sách dài, hỏi lại đúng MỘT câu khi mơ hồ, nhớ ngữ cảnh, xác nhận ngắn trước hành động, "không bịa / không suy nghĩ qua loa". API `max_tokens` Live 400 → 1024. Giờ hiện tại chuyển từ lời nhắc hệ thống sang đầu tin người dùng (`liveClock`) để lời nhắc tĩnh → tiến trình bền vững dùng lại được. Rào chống chèn lệnh (`<untrusted_data>`), "không công cụ", "KHÔNG TỰ THỰC HIỆN hành động", danh sách dự án: còn nguyên (test).
7. Giọng đọc tự nhiên: `core/speech.ts` (`plainForSpeech`) + `core/vi-speech.ts` (giờ/ngày/số/viết tắt/URL/emoji/đơn vị tiếng Việt) đã có và đủ test từ trước; không thấy lỗ hổng mới nên không đổi. Tốc độ/nhịp Piper (`length_scale`, `sentence_silence`) giữ — đổi theo cảm nhận cần nghe thật (⚠️).

## Số đo (THẬT trừ khi ghi MÔ PHỎNG)
Máy: laptop dev Windows 11, Claude CLI 2.1.348 đã đăng nhập, Piper vi_VN-vais1000-medium. **Mẫu model rất ít (n=2/nhóm, giới hạn ≤10 lượt)**: p50/p95 dưới đây của nửa model chỉ mang tính chỉ báo, phương sai lớn.

Nửa model (`voice-latency.mjs --real --cold 2 --turns 2`):

| | trước (mỗi lượt một `claude -p`) | sau (tiến trình bền vững, đã warm) |
|---|---|---|
| tới dòng đầu của CLI | 437 ms (426–449) | — |
| tới **token đầu** (t2) | p50 **3668** / p95 5276 ms (1882, 5455) | p50 **1468** / p95 1901 ms (986, 1949) |
| khởi động trước | — | 999 ms (làm lúc bắt đầu Live, không nằm trên đường nói) |
| thăm dò thủ công | 1 lượt đầu ≈1300 ms sau khi gửi, các lượt sau 780–900 ms | |

Nửa giọng đọc — Piper cục bộ, **n=10 mỗi dòng, số thật**:

| văn bản | p50 | p95 |
|---|---|---|
| tiến trình mới, nạp mô hình + câu đầu | 1136 ms (một lần; nay làm sẵn lúc bắt đầu Live) | |
| 9 ký tự (“Được rồi,”) | 79 ms | 156 ms |
| 48 ký tự | 459 ms | 621 ms |
| 115 ký tự | 1022 ms | 1323 ms |

TTFA ghép từ chính dòng token đã đo (chạy bộ tách câu CŨ 24/120 và MỚI 24/120+câu đầu≥8 trên cùng dòng thời gian; chưa gồm IPC/React/`<audio>`):

| | trước p50 / p95 | sau p50 / p95 |
|---|---|---|
| câu đầu để đọc (ký tự) | 73 / 96 | 13 / 16 |
| chờ đủ câu đầu (t3, từ lúc gửi) | 4003 / 5419 ms | 1566 / 1970 ms |
| Piper trả WAV câu đầu (t4−t3, nội suy) | 669 / 858 ms | 118 / 144 ms |
| **TTFA ghép** | **4672 / 5899 ms** | **1684 / 2061 ms** |

Trong app thật (e2e s11: renderer THẬT + Piper THẬT + `--mute-audio`, model là CLI GIẢ trễ 600 ms + 30 ms/từ = **MÔ PHỎNG**, n=3 lượt, đọc to bằng ô nhập): chữ→giao CLI 7 ms, IPC→renderer 5 ms, token→câu đầu 66 ms, Piper 137 ms (lượt đầu 2564 ms vì Piper chưa warm — đường Live nay warm sẵn), WAV→phát 7 ms (lần phát đầu của phiên 300 ms: tạo `AudioContext`); **TTFA p50 1010 ms** (trong đó ≈730 ms là trễ model mô phỏng ⇒ phần của app ≈ 290 ms). Mở mic lượt kế: không đo được (cần mic thật).

Chưa đo trong app: "trước" (A/B trên bản cũ) và `mic` (t6). Tổng hợp "trước" lấy từ ghép ở trên.

## Đã chạy thật
- `tests/providers` (101, gồm 16 của phiên bền vững), `tests/vfast` (19), `tests/chat-controller`, `assistant*`, `markdown-speech`, `vi-speech`, `barge`, `assistant-ui`, `hardening/preload-allowlist`; `tests/design-gates`, `a11y`, `integrate`, `rails`, `hardening`, `voice`: 54 tệp / 931 đạt, 3 bỏ qua; `npm run typecheck` sạch.
- E2E app cô lập (CLI giả stream-json): **s10-live-fast 22/22** (warm không gửi gì; 4 lượt + 1 lần dừng giữa chừng trong CÙNG MỘT pid; interrupt; live-end tắt tiến trình; mốc đo không chứa nội dung), **s11-voice-ttfa 6/6**.
- Bắt được 2 lỗi thật nhờ e2e (đã sửa + test khóa): `idleMs: undefined` ghi đè mặc định (setTimeout NaN → tắt tiến trình ngay), và ghi sổ ngữ cảnh bị bỏ qua khi bên nhận thoát vòng lặp sớm ở `done`.

## Giới hạn / chưa làm
- ⚠️ Mic + loa thật chưa thử: cách thử — bật Live, nói "Chào bạn, hôm nay bạn khỏe không?"; kỳ vọng câu đầu ngắn ("Chào bạn,") nghe gần như ngay khi có chữ; nói chen khi đang đọc phải dừng loa ngay và lượt sau vẫn nhớ ngữ cảnh; sau khi loa ngừng mic mở lại không tự nghe loa (nếu bị vọng: tăng `ECHO_TAIL_MS` ở `core/live-timing.ts`). Bật đo: đặt `AGENT_ISLAND_VOICE_TRACE=C:\đường\dẫn\vlat.jsonl` rồi `node scripts/voice-latency.mjs --trace <tệp>`.
- ⚠️ Số đo `interrupt` trong `voice-latency.mjs --real` lần chạy duy nhất KHÔNG ra kết quả (không nhận được dòng `result` trong 90 s; chưa rõ nguyên nhân, hết hạn mức lượt thật nên không chạy lại). Bằng chứng khác: 2 lần thăm dò thủ công trước đó interrupt hoạt động (≈2 ms phản hồi, `result` sau ≈5 ms) và e2e s10 với CLI giả. An toàn dự phòng: nếu CLI không báo kết thúc lượt bị ngắt sau 3,5 s thì dựng lại tiến trình (có test). Nên thử lại bằng tay một lần khi có hạn mức.
- (c) Piper phát dần: không làm. Piper CLI chỉ trả WAV theo câu; `wav→play` đã chỉ 5–7 ms nên bỏ Blob không đáng; lợi ích đo được đến từ câu đầu ngắn + warm. (f) nghe-trong-khi-nói: không làm (rủi ro tự nghe loa).
- Nền tảng khác Windows chưa thử (Piper chỉ Windows).
- Persistent chỉ cho Claude, chỉ khi `mode === "voice"`; chat văn bản vẫn một tiến trình mỗi lượt.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. Tệp ngoài vùng hẹp mình đã chạm, mỗi chỗ ít dòng/additive: `src/core/provider-types.ts` (thêm `RunRequest.live/trace`, `WarmRequest`, `ChatProvider.warm?/endLive?`), `src/main/app/ipc-assistant.ts` (nối `warmLive/endLive/traceFor` vào ChatController; kênh `chat:live-warm`, `chat:live-end`, `chat:trace-on`, `chat:trace-log`; `tts:speak` trả thêm `ms`; hàm dừng khi thoát gọi `endLive(true)`), `src/main/providers/runtime.ts` (ChatControl: 2 hàm tùy chọn). Không sửa preload (dùng namespace `chat`), không sửa `safety.ts`.
2. **orbAudio** (h-logic, không sửa ở đây): lần phát đầu của phiên có trễ ≤300 ms do `new AudioContext()` + `resume()` trong `tapAudio`. Đề xuất thêm `orbAudio.warm()` (tạo + resume ctx) và gọi khi bắt đầu Live (cùng chỗ mình gọi `chat:live-warm` trong `AssistantView.tsx`).
3. Dự phòng Claude↔Codex dùng chuỗi tiếng Việt cố định trong lỗi main (đồng dạng các lỗi provider hiện có); nếu muốn nhãn "đang dùng Codex" riêng trên UI Live thì thêm vào `LiveView` (h-logic) đọc `last.provider`.
4. e2e mới `s10-live-fast`, `s11-voice-ttfa` (s11 bỏ qua nếu máy chưa cài Piper; sao chép Piper chỉ-đọc từ `~/.agent-island/tts` vào thư mục tạm của app thử) — thêm vào danh sách chạy cuối nếu muốn.
5. Nếu h-stt đổi chữ ký `useVoice`/mốc `listen`, giữ lời gọi `traceBegin()` ở `doSend` và `traceMark("mic")` ở `listen("live")` (AssistantView).
