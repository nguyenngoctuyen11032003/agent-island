# rs-stt: nghe đúng giọng nhỏ, không lẫn tiếng khác, có chữ nhanh hơn

## Nguyên nhân (đo trên ghi âm thật của máy phát triển, đọc tại chỗ, và trên bộ đo mới)
1. **Dò điểm dừng chỉ so mức âm.** `SpeechEndpointer` coi mọi thứ dưới RMS 0,01 là im lặng. Lời nói thật trên máy này có đoạn chỉ 0,008–0,03, nền 0,004–0,014. Phát lại 9 bản ghi cũ: phần lớn câu nói nhỏ bị coi là im lặng, một bản bị dừng giữa câu. Ở bộ đo mức "quiet": 11/128 lượt có lời nói bị bỏ hẳn (báo "không nghe thấy"), 2 lượt bị cắt.
2. **Luôn chờ 1,5 s** sau khi ngừng nói, dù chữ chạy trước đã về sau ≈ 1,2 s.
3. **Nói chen cần RMS ≥ 0,03** kể cả khi đã biết mức loa: cao hơn phần lớn lời nói thật ở trên.
4. Tham số giải mã, VAD của whisper, gợi ý và `prepareSpeech` KHÔNG phải nguyên nhân: đã thử lại (bảng dưới), không có gì tốt hơn rõ rệt.

Máy này chọn đúng: `large-v3-turbo-q5_0` trên GPU (voiceQuality auto + CUDA).

## Đã sửa
- `core/stt-vad.ts`: chạy Silero VAD v6 bằng TypeScript, đọc lại tệp ggml đã tải cho whisper (không thêm phụ thuộc, không tải gì mới). Các đoạn tiếng nói khớp `whisper-vad-speech-segments` trên ghi âm thật; ≈ 1,4 ms cho mỗi khung 32 ms.
- `core/stt-turn.ts` (`TurnTracker`): dừng theo Silero; tiếng nhỏ hơn hẳn giọng người dùng (tivi, vọng) không giữ/mở lượt; nói trực tiếp thì câu trọn ý dừng sau 1,1 s, câu còn dở ("… và", "nhắc tôi") chờ 2,3 s. Đọc chính tả và ghi chú giữ 1,5 s. Chưa có mô hình thì đo mức âm như cũ.
- `voice.warm()` gửi mô hình cho cửa sổ qua `voice:event` (`vad-model`); `voiceClient.record()` dùng `TurnTracker`.
- `core/stt-echo.ts` + `voice.noteSpoken(text)`: bỏ chữ trùng câu trợ lý vừa đọc. **Chỉ có tác dụng khi `tts:speak` gọi `voiceMod.noteSpoken(text)`** (chưa nối, ngoài vùng tệp của nhánh này).
- `core/barge.ts`: sàn 0,012 khi biết mức loa.

## Bộ đo: `scripts/stt-bench/live-eval.mjs`
Luồng mic giả 64 ms → điểm dừng + chạy trước → whisper thật. 20 câu lệnh (`corpus.cmd.json`) × 7 điều kiện + 18 bản ghi không có lời người dùng.

| điều kiện | WER trước | WER sau |
|---|---|---|
| clean | 19,2% | 19,2% |
| quiet (mức âm như ghi âm thật) | 76,7% | 27,5% |
| noise | 23,3% | 22,5% |
| silence (4 s im lặng trước) | 17,5% | 17,5% |
| pause (nghỉ ≈ 0,6–1,0 s giữa câu, n = 8) | 32,3% | 32,3% |
| echo (đuôi tiếng trợ lý chồng đầu câu) | 20,8% | 20,8% (25,8% khi chưa nối `noteSpoken`) |
| tv (người khác nói nhỏ phía sau) | 15,8% | 15,0% |
| **tất cả (n = 128)** | **29,2%** | **21,4%** |

Lượt bị bỏ hẳn 11 → 0; cắt giữa câu 2 → 0; ra chữ khi chỉ có ồn/vọng/tivi 0/18 → 0/18. Thời gian chờ sau khi nói xong (tính theo âm thanh, không phụ thuộc tải máy): p50 1494 → 1189 ms, câu rõ 1521 → 1080 ms. Nói xong → có chữ p50 1876 → 1187 ms, nhưng số này đo lúc máy đang bận việc khác (CPU có lúc 100%) nên chỉ để tham khảo.

**Giới hạn:** Piper một giọng, dễ hơn người thật; WER ≈ 19% ở câu rõ phần lớn do Piper đọc không chuẩn. Ngưỡng dừng và mức âm được chỉnh trên chính 20 câu này. Điều kiện vọng/tivi giả định đã biết mức giọng người dùng từ lượt trước; ở lượt đầu tiên, tivi to gần bằng người nói vẫn có thể bị nghe thành lời.

## Đã đo và không giữ
| thử | kết quả | quyết định |
|---|---|---|
| `audio_ctx` 1000 (mã hóa 20 s thay vì 30 s) | p50 689 → 456 ms; WER 17,2 → 17,4% nhưng đúng nguyên câu 39,5 → 35,8%, từ khoá 60,7 → 57,1% (190 bản ghi) | bỏ: chữ đúng quan trọng hơn, và phần nhanh thêm đã được chạy trước che |
| `audio_ctx` 768 / 512 | WER 23 / 33% so với 19% | bỏ |
| VAD của whisper 0,2 / 0,1 / tắt | bằng hoặc tệ hơn 0,35 | giữ |
| không gợi ý / đệm đầu cuối khác | lúc hơn lúc kém, trong nhiễu | giữ |
| dừng sau 0,9 s | cắt 2/8 câu có quãng nghĩ | dùng 1,1 s |
