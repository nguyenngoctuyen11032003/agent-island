# Gói I — Phát âm tiếng Việt (nhánh `feat/i-tts`)

## Đã làm
1. **Đường đi văn bản → TTS** (đã lần ra): `SentenceChunker`/`plainForSpeech` (core/speech.ts, trong `AssistantView`) → `Speaker.say` (renderer/speaker.ts) → IPC `tts:speak` → `tts.speak` (main/modules/tts.ts) → Piper `vi_VN-vais1000-medium` (espeak-ng "vi"). Giọng hệ điều hành (speechSynthesis) chỉ dùng khi chưa cài Piper hoặc ngôn ngữ en.
2. **Module chuẩn hóa** `src/core/tts-normalize-vi.ts` (+ dữ liệu `tts-lexicon-vi.ts`), thuần, không phụ thuộc: số/ngày/giờ (kể cả AM/PM, khoảng giờ)/tiền (đ, VNĐ, k, tr, tỷ, $, €, £, USD)/phần trăm/đơn vị (km, GB, MB/s, ms, °C, m²…)/phân số/khoảng số/âm-dương/phiên bản/IP/cổng/số điện thoại/hotline/mã lỗi/thứ-tháng-quý/thứ tự → chữ tiếng Việt đúng ngữ pháp (mười lăm, hai mươi mốt, linh, nghìn/triệu/tỷ, thứ tư, tháng tư…); viết tắt chữ cái (CPU, GPU, API…) đọc theo tên chữ cái; từ mượn → phiên âm (từ điển **311 mục không phân biệt hoa/thường + 33 mục phân biệt + 20 viết tắt Việt + 50 đuôi tệp**, mở rộng bằng `extendTtsLexicon`); URL → "liên kết <tên miền chấm com>", email ("a còng"), đường dẫn/tên tệp ("tệp speech chấm ti ét"), markdown/emoji/mã bỏ; ngoặc → dấu phẩy, từ nối đầu câu có dấu phẩy, luôn kết bằng dấu câu. Chế độ `en` nhẹ (đơn vị, URL, ký hiệu, phiên bản) và chế độ `os` (giọng hệ điều hành: chỉ dọn ký hiệu).
3. **Nối vào một điểm**: `prepareForSpeech(text, lang, {raw, os})` là cổng duy nhất. Piper: `tts.speak` (main). Giọng hệ điều hành: `Speaker.say` (renderer). **Công tắc khẩn `AGENT_ISLAND_TTS_RAW=1`**: main đọc env; renderer nhận qua `snapshot.settings.ttsRaw`. `core/vi-speech.ts` cũ (và test) đã được thay thế và xóa; các ca của nó nằm trong bộ test mới.
4. **Công cụ nghe thử**: `node scripts/tts-compare.mjs [tệp.txt] [thư-mục-ra]` sinh WAV thật qua Piper cục bộ (chỉ đọc `~/.agent-island/tts`, ghi vào thư mục tạm): `raw/` (nguyên văn) và `norm/` (đã chuẩn hóa) + `report.md` kèm âm vị. Bản đã chạy: `C:\Users\TUYEN\AppData\Local\Temp\claude\s\268297219117\scratchpad\tts\compare-out`.

## Bằng chứng đo được
- espeak "vi" tự đọc số **sai ở 34/37 số thử** (so âm vị với cách đọc đúng): "15" → "mười năm" (phải "lăm"); số tròn đọc thừa "không trăm" ("1000" → "một ngàn không trăm", "1000000" → "một triệu không trăm không trăm"); "16/12" không có "tháng"; "50k", "$20", "%", đơn vị, URL, tên tệp bị đánh vần/đọc tên ký tự; tên Anh bị đọc theo luật tiếng Anh sơ sài ("Chrome" → `tʃzˈɔmɛ`, "GitHub" → `zt̪ hˈub`).
- Bộ 197 câu thử (số, ngày giờ, tiền, %, đơn vị, viết tắt, tên riêng, đường dẫn, URL, email, ký hiệu, ngoặc, markdown, emoji, SĐT, phiên bản…): 197/197 sinh WAV thật, thời lượng/từ hợp lý (0,12–0,7 s/từ), không cắt cụt: đầu câu ≤ 0,10 s lặng, đuôi ≥ 0,15 s lặng, mẫu cuối = 0.
- Tốc độ: **trung bình 0,42 ms/câu** (p95 0,9 ms) sau khởi động; lần gọi đầu ~65 ms (biên dịch regex một lần) — rơi vào `warm()` (đọc thử "Xin chào." trước lúc Live), nên không chạm tiếng đầu.
- Test: `tests/tts-normalize-vi.test.ts` **278 ca** (bảng số viết tay 46 ca, 197 ca đầu vào → đầu ra đã đối chiếu từng dòng, 10 ca tiếng Anh, bất biến: không còn chữ số/emoji/ký hiệu, luôn kết bằng dấu câu, câu Việt thường giữ nguyên từng chữ, kiểm âm tiết Việt hợp lệ cho cả từ điển, công tắc raw/os, tốc độ < 2 ms).
- Typecheck sạch; `tests/{rails,priv,design-gates,security,a11y,integrate,vfast}`, `markdown-speech`, `assistant-ui`, `orb`, `perf`, `core`, `hardening`, `voice`, `supply`, `release`: đạt; `node scripts/i18n-check.mjs`, `secret-scan`, cổng test lõi (183/194 có test, 10 chưa test đã có từ trước) đạt. `tests/qa/fuzz/*` đỏ giả khi chạy song song (đo thời gian); chạy riêng đạt.

## Thông số Piper (kiểm, không đổi)
`length_scale 1` (≈ 4,8 từ/giây kể cả ngắt hơi — đúng nhịp nói tự nhiên, đổi 0,9 chỉ nhanh ~2%), `noise_scale 0,667`, `noise_w 0,8` (mặc định của mô hình), `--sentence_silence 0.15` (khoảng lặng giữa các câu 0,15–0,31 s) — giữ nguyên vì không có số đo nào cho thấy tốt hơn; WAV chuẩn hóa đỉnh 32767 (Piper tự chuẩn hóa, không vỡ tiếng). **Model**: trong `~/.agent-island` chỉ có đúng một giọng Piper vi (`vi_VN-vais1000-medium`, ghim SHA-256); thư mục `voice` chỉ chứa mô hình Whisper (nhận dạng). Không có giọng tốt hơn sẵn có nên không đổi; không tải model mới.

## Còn nợ / ⚠️
- ⚠️ Tôi **không nghe được âm thanh**: chất lượng phát âm được xác minh bằng âm vị espeak, thời lượng, độ cắt đầu/đuôi và kiểm âm tiết hợp lệ — chưa có đánh giá bằng tai. Nên nghe `raw/` so `norm/` (script ở trên) và chỉnh bảng phiên âm (`LEXICON_VI`) theo tai; thêm từ bằng `extendTtsLexicon` hoặc sửa tệp từ điển.
- Phiên âm "gi" đứng riêng bị espeak bỏ nguyên âm → dùng "di" (đã có test chặn).
- Đường dẫn có dấu cách không dán dấu ngoặc ("~/Documents/báo cáo.md") bị đọc rời; tên tệp trong ngoặc kép thì đúng. "1,250"/"1.250" luôn hiểu là một nghìn hai trăm năm mươi (không hiểu là thập phân).
- Từ tiếng Anh nằm trong câu tiếng Anh nguyên văn giữa nội dung Việt vẫn bị áp từ điển (ví dụ "test" → "tét").
- Không sửa CHANGELOG (để bên tích hợp gộp).

## Tệp đã sửa/thêm
Thêm: `src/core/tts-normalize-vi.ts`, `src/core/tts-lexicon-vi.ts`, `tests/tts-normalize-vi.test.ts`, `scripts/tts-compare.mjs`, `NOTES/i-tts.md`.
Sửa: `src/main/modules/tts.ts`, `src/renderer/speaker.ts`, `src/main/app/snapshot.ts` (+`ttsRaw`), `src/core/types.ts` (+`ttsRaw?`), `src/renderer/assistant/AssistantView.tsx` (+1 dòng).
Xóa: `src/core/vi-speech.ts`, `tests/vi-speech.test.ts`.
