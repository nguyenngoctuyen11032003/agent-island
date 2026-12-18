# h-stt — nghe giọng nói chuẩn hơn (Gói H, đợt 2)

Máy đo: i5-11400H (6 nhân/12 luồng), RTX 3050 Laptop 4 GB, Windows 11; whisper.cpp + `large-v3-turbo-q5_0` (GPU) / `small-q5_1` (CPU) ĐÃ TẢI SẴN trong `~/.agent-island/voice` (chỉ đọc).

## ⚠️ Hạn chế quan trọng của mọi con số bên dưới
Âm thanh thử là **giọng tổng hợp** (Piper `vi_VN-vais1000`, MỘT giọng; đổi tốc độ 0,85–1,15 và cao độ 0,92–1,1; thêm nhiễu hồng 5/10 dB, vang phòng, nhỏ tiếng). Giọng tổng hợp phát âm từ mượn kiểu "pun rờ két" nên **khó hơn người nói thật ở phần thuật ngữ** và **dễ hơn ở độ biến thiên giọng/ngập ngừng**. Đây là cận dưới và **so sánh tương đối giữa cấu hình**, KHÔNG phải WER giọng người thật. Phần cần giọng thật: xem "Tự thử".
Kết quả lặp lại được (chạy 2 lần cho cùng số). Chênh < ~1 điểm WER trên 190 bản ghi là nhiễu.

## Bộ đo (`scripts/stt-bench.mjs`, `scripts/stt-bench/*`, test `tests/voice/stt-metrics.test.ts`)
- `gen`: 95 câu (`corpus.vi.json`: lệnh, số/ngày giờ, địa chỉ, tên riêng, thuật ngữ commit/branch/pull request/Claude/Codex…, câu dài, hỏi đáp, lịch sự) × 2 tập (clean; adverse xoay vòng quiet/noise10/reverb/noise5/quietnoise) + 23 bản ghi CHỈ ỒN/rì rầm/lách cách/ho/im lặng (đúng = chữ rỗng).
- `run`: chạy cấu hình qua `createVoice().transcribe()` THẬT của một bản dist (`dist=<đường dẫn>` để so bản cũ), hoặc `engine=explore` (whisper-server trực tiếp với beam/VAD/prompt/model tuỳ ý). Cô lập: thư mục giọng nói tạm chỉ chứa liên kết tới whisper/mô hình (bỏ `debug/` ghi âm thật), `AGENT_ISLAND_HOME` tạm. `report` chấm lại từ chữ đã lưu.
- Chuẩn hoá (`src/core/stt-metrics.ts`): chữ thường, bỏ dấu câu, số = chữ ("15"="mười lăm", "1.250.000", "9h30", "20/12", "45%", số điện thoại), dấu thanh cũ/mới là một (hoà/hòa), gộp biến thể lẻ/linh, ngàn/nghìn. WER **có dấu** và **không dấu**, CER, tỉ lệ giữ từ khoá, p50/p95, RTF.
- Chạy: `npm run build:main && node scripts/stt-bench.mjs gen --cache <dir> && node scripts/stt-bench.mjs run --cache <dir> --out r.json --cfg "a:dist=now,quality=accurate,gpu=1,lang=vi"`.

## Kết quả (GPU turbo, 190 bản ghi chữ + 23 ồn; trước = bản main trước đợt này)
| | WER có dấu | WER không dấu | CER | đúng nguyên câu | giữ từ khoá | p50 / p95 (ms) | RTF | ồn→chữ |
|---|---|---|---|---|---|---|---|---|
| trước, clean | 12,6% | 11,8% | 7,9% | 49,5% | 66,3% | 575 / 738 | 0,16 | 0/23 |
| **sau, clean** | **11,4%** | 10,6% | 7,1% | 52,6% | 68,7% | 567 / 731 | 0,16 | 0/23 |
| trước, adverse | 20,6% | 19,8% | 14,2% | 31,6% | 54,0% | 577 / 751 | 0,16 | |
| **sau, adverse** | **19,9%** | 19,1% | 13,6% | 33,7% | 54,6% | 571 / 737 | 0,16 | |
| trước, tất cả | 16,6% | 15,8% | 11,1% | 40,5% | 60,1% | 575 / 741 | | |
| **sau, tất cả** | **15,7%** | 14,9% | 10,4% | 43,2% | 61,7% | 568 / 733 | | |
Theo nhóm (trước → sau): thuật ngữ 50,7 → 49,3%; lịch sự ("Cảm ơn", "Hẹn gặp lại") **47,4 → 26,3%**; hỏi đáp 7,7 → 6,3%; câu dài 4,7 → 4,3%; lệnh/số/địa chỉ/tên không đổi. Theo điều kiện: noise5 19,3 → 18,2; quietnoise 21,7 → 19,3; quiet/noise10/reverb không đổi.
Độ trễ nhận dạng KHÔNG tăng (p50 575 → 568 ms): `-nlp` bắt buộc (xem dưới).

**Trung thực về nguồn cải thiện:** (1) lấy lại "Cảm ơn rất nhiều"/"Hẹn gặp lại" bị lọc nhầm là ảo giác — thật sự là lỗi sản phẩm (người dùng nói "cảm ơn" với trợ lý thì mất chữ, hiện báo "không nghe thấy"); (2) gợi ý từ vựng thêm `GitHub, commit, branch, pull request`: từ khoá trong gợi ý 0/12 → 3/12 (mẫu nhỏ, và các từ này có trong bộ thử nên **một phần là học đúng đề**: từ ngoài gợi ý 196 → 198/314, tức không lan sang từ khác); (3) hậu xử lý chuẩn "GitHub/Codex", dấu ngăn nghìn "1. 250. 000" → "1.250.000".

## Đã đo và KHÔNG giữ (lý do)
| thử | kết quả (dev 88 bản ghi, GPU turbo) | quyết định |
|---|---|---|
| beam 1 / 2 (cũ 5) | WER 18,4 / 19,4 vs 17,9%; nhanh hơn 70 / 45 ms | giữ beam 5 |
| `-l auto` | WER bằng nhau, **+340 ms** (dò ngôn ngữ) ; dò theo cả bản ghi nên không giúp câu trộn Anh–Việt | giữ cố định `voiceLang` |
| bỏ VAD / ngưỡng 0,25 | WER bằng nhau | giữ cấu hình cũ (VAD chặn bịa chữ) |
| không tiền xử lý (`pre=none`) | 19,8% — tệ hơn 1,9 điểm | giữ `prepareSpeech` |
| 3 gợi ý khác dài/ngắn hơn | 17,8–18,7% vs 17,9% | chỉ thêm 4 thuật ngữ vào gợi ý cũ |
| **khử ồn phổ (Wiener) có điều kiện SNR<18 dB / luôn bật** | 16,4% → 16,4% / 16,5%; noise5 18,2 → 19,8% (**tệ hơn**) | **BỎ** (đã xoá mã) |
| tăng độ lớn tối đa ×8 → ×30 | y hệt 16,4% (whisper tự chuẩn hoá log-mel) | giữ ×8 |
| `verbose_json` không kèm `-nlp` | **+500 ms/câu** (tính thêm xác suất ngôn ngữ) | luôn kèm `-nlp` (p50 602 vs json 580) |

## CPU-only (đo 24 bản ghi dev, i5-11400H)
`small-q5_1`: WER 36,6% (clean 22,5 / adverse 50,7), **p50 3,9 s, RTF 1,4** (6 luồng; 10 luồng 3,6 s). `large-v3-turbo-q5_0` CPU: WER 16,2% nhưng **p50 22,6 s, RTF 7,6**. GPU turbo: WER 16,2%, p50 425 ms. ⇒ máy KHÔNG có GPU NVIDIA vẫn chậm và kém chính xác; với mô hình có sẵn không có lựa chọn tốt hơn small (không tải `medium` vì luật dữ liệu). Hướng tiếp: `-ac` (audio context ngắn, cần cắt câu >14 s) hoặc tải medium/large-v3 q5 — chưa làm.

## Độ trễ nói xong → có chữ (`tests/voice/vad-bench.test.ts`, `speculation.test.ts`)
`adaptive` đã đo lại: tiết kiệm ≈ 130 ms nhưng cắt nhầm 8,3% khi ngập ngừng 0,9–1,3 s ⇒ **không bật** (không đạt "cắt nhầm không tăng").
Thay vào đó: **nhận dạng chạy trước** (`SpeculationPlanner` trong `core/endpoint.ts`, dùng ở `voiceClient.record/useVoice`): sau khi đã nghe thấy tiếng và im lặng ≥ 650 ms, gửi bản ghi hiện có đi nhận dạng ngay trong lúc còn chờ 1,5 s; nói tiếp → bỏ; dừng ghi → chữ đã có sẵn. **Điểm dừng ghi KHÔNG đổi** ⇒ số lần cắt nhầm đúng bằng bản cũ theo cấu trúc (test xác nhận). Mô hình tín hiệu tổng hợp (không phải người thật):
| kịch bản | nhận dạng 575 ms (GPU) | nhận dạng 2500 ms (CPU) | cắt nhầm | gửi/câu |
|---|---|---|---|---|
| nói tự nhiên (ngắt cụm 0,35–0,7 s) | 2111 → 1536 ms (**−575**) | 4036 → 3204 (−832) | 0% | 1,83 |
| ngập ngừng 0,9–1,3 s | −575 | −832 | 0% (= bản cố định) | 2,00 |
| lệnh ngắn | −575 | −832 | 0% | 1,00 |
| phòng ồn + lách cách | −573 | −827 | 0% | 1,60 |
Chi phí: ~1–2 lần gọi GPU/CPU thừa mỗi câu (cục bộ, không ra mạng); ngập ngừng kéo dài thì lần gọi đang chạy có thể làm lượt chính chờ thêm tối đa ≈ 1 lần nhận dạng. Tắt: `localStorage.setItem("ai.stt.spec","0")` ở renderer.

## Thay đổi mã (tệp chính)
- `src/main/modules/voice.ts`: `cleanTranscript(raw,{confident})` (giữ "cảm ơn"/"hẹn gặp lại" khi whisper tin chắc và đủ 0,5 s tiếng; vẫn bỏ "cảm ơn các bạn đã theo dõi", subscribe, Amara.org đã nối lại câu), `verbose_json`+`-nlp` (bỏ đoạn no_speech>0,6 & logprob<−1), `promptFor()` = gợi ý cố định + tên dự án của phiên agent gần đây (cache 20 s), `setVocabProvider()`, `polishTranscript`, cờ `retried`. Công tắc lùi: **`AGENT_ISLAND_STT_LEGACY=1`** (chạy y hệt bản cũ).
- `src/core/stt-post.ts` (thương hiệu/viết tắt, phiên âm hẹp "cờ lốt/cô đếch/gít hấp/com mít/pun rờ két", dấu ngăn nghìn, cụm lặp ≥3), `src/core/stt-vocab.ts` (lọc/xếp hạng/giới hạn tên động: loại khoá/mật khẩu/đường dẫn/email/URL, ≤140 ký tự, ≤330 ký tự prompt). Tên chỉ đi vào tham số của whisper-server 127.0.0.1, không ra mạng, không ghi đĩa.
- `src/core/endpoint.ts`, `src/renderer/voiceClient.ts`: chạy trước (trên). `scripts/e2e/scenarios/s10-stt.mjs`: kịch bản e2e thật.

## Kiểm chứng
- `tests/voice` + `voice.test.ts` + `endpoint.test.ts` + `audio.test.ts` + `barge.test.ts`: 164 đạt (3 bỏ qua có sẵn); `npm run typecheck` sạch; đã merge `origin/feat/h-integ` (gồm h-vfast).
- ✅ e2e thật `scripts/e2e/scenarios/s10-stt.mjs` (app Electron cô lập, `voice:transcribe` qua IPC với WAV Piper): **13/13 đạt** — server nóng, câu lệnh WER 14,3%, câu dài 9,1%, tên riêng (noise10) 0%, "Cảm ơn rất nhiều" giữ được, tiếng ồn thuần → rỗng; độ trễ p50 428 ms (câu đầu 1,5 s do nạp mô hình), thoát êm. Chưa chạy: toàn bộ `npm test` (theo luật chỉ chạy vùng voice).

## Không làm / ghi nhận
- (g) 48 kHz gốc + hạ mẫu: Chromium đã hạ mẫu bằng bộ lọc sinc khi `AudioContext({sampleRate:16000})`; không có mic thật để đo ⇒ không đổi. `noiseSuppression` trình duyệt giữ mặc định TẮT (không đo được Chromium NS; khử ồn của riêng mình đo không có lợi).
- (h) `win-stt` làm engine Live dự phòng: **không** — nó mở mic riêng (không dùng chung MicSession), gói tiếng Việt thường thiếu, âm thanh đi dịch vụ Microsoft; chỉ giữ vai trò tạm thời cho chính tả như `pickEngine` đã có.
- Danh sách ứng dụng Launcher KHÔNG đưa vào gợi ý (chưa có xếp hạng theo mức dùng ⇒ chỉ là nhiễu trong ~140 ký tự).
- `SERVER_IDLE_MS` 5 phút giữ nguyên (nạp lại ~2 s trong lúc nói; trả ~1 GB VRAM khi rảnh).

## ⚠️ Cần giọng người thật — tự thử
Đọc lần lượt 10 câu (mỗi câu một lượt Live, nói tự nhiên, ngồi cách mic ~50 cm), ghi chữ app nhận:
1. "Nhắc tôi họp lúc ba giờ chiều" 2. "Hãy commit code lên nhánh chính rồi tạo pull request" 3. "Nhờ Claude xem lại đoạn code này" 4. "Hỏi Codex xem tại sao test bị lỗi" 5. "Merge nhánh dev vào main rồi push lên GitHub" 6. "Hẹn nhau ngày hai mươi tháng mười hai nhé" 7. "Gọi cho chị Thuỷ Tiên giúp tôi" 8. "Cảm ơn" (nói riêng một câu) 9. một câu dài ≥ 15 từ tự nghĩ, có ngập ngừng giữa chừng 10. nói xong rồi im — đo bằng đồng hồ từ lúc ngưng nói đến lúc thấy chữ (kỳ vọng ≈ dừng ghi 1,5 s, chữ ra gần như cùng lúc).
So sánh với `set AGENT_ISLAND_STT_LEGACY=1` (khởi động app từ terminal) để thấy khác biệt thật. Tắt chạy trước: DevTools renderer → `localStorage.setItem("ai.stt.spec","0")`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
- (Tuỳ chọn) gắn nguồn tên có xếp hạng vào `mods.voiceMod.setVocabProvider(() => [...])` trong `src/main/app/modules.ts`/`ipc-assistant.ts`: ứng dụng hay mở (frecency Launcher), tên trong lịch/liên hệ; mặc định mới chỉ có tên dự án phiên agent.
- (Tuỳ chọn, h-vfast) prompt trợ lý Live nên nói rằng chữ đầu vào là giọng nói có thể sai thuật ngữ gần âm (ví dụ "make call" = commit): nguồn lỗi lớn nhất còn lại (nhóm thuật ngữ WER ≈ 49%).
