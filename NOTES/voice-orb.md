# Quả cầu trò chuyện (VoiceSphere) và giọng nói trực tiếp

## Thiết kế
- `src/core/orb-model.ts` (thuần, có test): phổ FFT → mức + 3 băng (thấp 80–300 Hz / trung 0,3–2 kHz / cao 2–6 kHz) + 48 thanh phổ log; `Smoother` attack nhanh/release chậm theo hằng thời gian; `NoiseFloor` (cổng ồn nền thích nghi: quạt/hiss mic không làm cầu rung khi im); `OrbDynamics`: 5 trạng thái (nghỉ/nghe/nghĩ/nói/lỗi) là trọng số nội suy theo thời gian → chuyển trạng thái liền mạch; ngắt lời = chuyển nhanh + nháy sáng.
- `src/renderer/assistant/orb-draw.ts`: một canvas 2D, lớp: quầng sáng → vòng sóng lan → vòng phổ âm (đối xứng) → thân cầu thể tích (viền méo theo băng tần, xoáy cực quang, lõi, bóng rìa, điểm sáng) → cung vệ tinh khi nghĩ → hạt → nháy. Màu lấy từ token chủ đề (cyan → accent → violet → pink).
- `src/renderer/assistant/VoiceSphere.tsx`: MỘT vòng rAF, tự dừng khi ẩn (document.hidden, IntersectionObserver), nhịp khung đều (60; 30 khi nghỉ/nghĩ/lỗi/`.stage.eco`), dpr ≤ 2 và độ phân giải = kích thước hiển thị (ResizeObserver, không đọc bố cục mỗi khung), bộ điều tốc tự hạ 30 fps rồi 0,7× độ phân giải nếu khung thật sự trôi chậm. Giảm chuyển động (hệ thống / `html[data-motion=reduced]` / `.stage.rm`): không vòng lặp, chỉ vẽ tĩnh khi đổi trạng thái/mức.
- Nút "Trò chuyện trực tiếp" nhỏ: giữ 5 thanh CSS, nay tô gradient cực quang (cùng ngôn ngữ thiết kế).

## Nguồn âm thanh (renderer/orbAudio.ts)
- Nghe: `AnalyserNode` gắn vào CHÍNH luồng mic của `MicSession` (không mở mic thứ hai). Phổ THẬT.
- Nói bằng Piper (`<audio>`): `createMediaElementSource` → analyser → đầu ra. Phổ THẬT. Chỉ nối khi AudioContext đang "running" (nối vào context treo sẽ câm tiếng); không được thì phát thẳng như cũ và dùng đường bao giả lập.
- Nói bằng giọng hệ điều hành (speechSynthesis): KHÔNG tách được luồng âm → dùng đường bao GIẢ LẬP (`simulatedSpeech`, nhịp âm tiết ~4,4 Hz) bật theo `onstart`/`onend`, nảy theo `onboundary`. Đây là xấp xỉ, không phải âm thật.
- Hook thử: `window.__AGENT_ISLAND_MOCK_AUDIO__` (chỉ harness gán; renderer thật không đặt).

## Nhận giọng (đo trên TÍN HIỆU TỔNG HỢP, `tests/voice/vad-bench.test.ts`; chưa đo trên giọng người thật)
Chuỗi RMS khối 64 ms, nền log-chuẩn, lách cách, câu có từ/ngắt cụm; 400 lượt mỗi kịch bản, hạt giống cố định.
| Kịch bản | cố định 1,5 s | thích nghi (opt-in) |
|---|---|---|
| S1 ngắt cụm 350–700 ms | cắt nhầm 0%, trễ 1536 ms | 0%, 1408 ms |
| S2 ngập ngừng 0,9–1,3 s | 0% | **8,3%** cắt nhầm |
| S3 phòng ồn 0,02 + lách cách | 0%, 1571 ms | 0%, 1449 ms |
| S4 lệnh 1–2 từ | 0% | 0%, bỏ sót 0% |
| S5 nói nhỏ SNR≈9 dB | bỏ sót 0% | 0% |
Chỉ có ồn nền (8 s, 3 mức nền, 1 lách cách/50 khối — khắc nghiệt): báo nhầm "có tiếng nói" 1,0% (n=300).
Kết luận trung thực: dừng thích nghi chỉ tiết kiệm ≈ 130 ms (~8%) mà đổi lại cắt nhầm 8% khi ngập ngừng > 1,3 s → KHÔNG bật mặc định trong app (tùy chọn `adaptive` của `SpeechEndpointer`, đã có test). Giữ dừng cố định 1,5 s (không cắt giữa câu).
Nói chen khi loa đang đọc (loa đổi âm lượng +12 dB giữa câu, mic nghe loa trễ 50 ms): không tham chiếu → báo nhầm 92%, bắt đúng 7,7%; có tham chiếu mức loa đo ở đầu ra (`BargeDetector.push(rms, dt, ref)`, hệ số vọng học liên tục) → báo nhầm 0%, bắt đúng 100%, trễ ≈ 325 ms. Chỉ áp dụng cho giọng Piper (đo được đầu ra); giọng hệ điều hành dùng đường cũ.
Lọc ảo giác Whisper: thêm gộp từ lặp ≥ 4 lần liên tiếp. Tiền xử lý (cắt im lặng đầu/đuôi, chuẩn hóa biên độ) và VAD Silero đã có sẵn (`core/audio.ts`, `voice.ts`).
Chưa làm: dùng engine Windows cho trò chuyện trực tiếp (cần mic của cửa sổ + VAD, xem voice-better.md); chưa kiểm trên giọng thật/loa ngoài thật.

## Hiệu năng (harness cô lập, Edge headless, `node scripts/visual/orb-sheet.mjs --bench|--component`)
- Chi phí ghi lệnh vẽ (JS): ≈ 0,2–0,3 ms/khung (≈ 1–2% một nhân ở 60 fps), không phụ thuộc dpr.
- Raster phần mềm (headless, không GPU; bi quan, có đọc lại điểm ảnh): 3–4 ms/khung dpr1, 7 ms dpr2. Trên máy có GPU raster nằm ngoài luồng chính; máy không GPU đã có bộ điều tốc hạ 30 fps/độ phân giải.
- Thành phần thật (LiveView + CSS thật, âm giả): rAF 144 Hz của màn đo, 0 tác vụ dài (>50 ms) ở cả 4 trạng thái, luồng chính 4–8% (đã gồm vòng rAF 144 Hz của chính bộ đo và raster phần mềm), tức mục tiêu < 5% là CHƯA chứng minh được ở cấu hình bi quan này; chưa đo trong Electron thật có GPU.
## Ảnh (NOTES/img)
`orb-states-{dark,light}-dpr{1,2}.png` (5 trạng thái × 4 thời điểm), `orb-motion-speaking.png` (8 khung liên tiếp), `orb-live-*.png` (LiveView thật, vi/en, có/không lời thoại). Island luôn nền tối; bản sáng chỉ để kiểm palette.
