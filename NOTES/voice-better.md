# Giọng nói tốt hơn: đọc chính tả, trò chuyện trực tiếp, chọn engine

## 1. Hiện trạng trước khi sửa
- Nhận dạng: chỉ có whisper.cpp chạy trên máy (`src/main/modules/voice.ts`): whisper-server giữ nóng, Silero VAD, lọc "ảo giác" (`cleanTranscript`), gợi ý từ vựng. Rất ổn nhưng phải tải ≈ 200 MB (Nhanh) hoặc ≈ 574 MB (+ ≈ 700 MB CUDA) một lần.
- Lỗi nhầm lẫn: nút mic gọi `toggleDictate`; khi whisper CHƯA tải thì nó `setLive(true)`, tức mở luôn màn trò chuyện. Hai chức năng dính nhau. Nút trò chuyện dùng biểu tượng tĩnh. Tải nền chỉ chạy khi mở màn trò chuyện.
- Giọng đọc: Windows (speechSynthesis, SAPI/OneCore) cho tiếng Anh; tiếng Việt cần Piper vì máy này (và đa số máy) không có giọng vi-VN sẵn (đã kiểm: chỉ David/Zira en-US).

## 2. Điều tra: "đã nối Claude/Codex rồi sao còn phải tải?"
- Claude API/CLI: Messages API nhận văn bản, ảnh, PDF; KHÔNG nhận âm thanh và không có endpoint STT (nguồn bên thứ ba, chưa đối chiếu tài liệu chính thức Anthropic; "voice" trong Claude Code là tính năng riêng của app, không phải API cho bên thứ ba).
- Codex/ChatGPT thuê bao: CHƯA kiểm chứng được endpoint STT dùng cho bên thứ ba (tìm web không ra kết quả cho Codex). STT chính thức của OpenAI là API riêng tính phí theo khóa API, không đi kèm thuê bao. App cũng không được phép dùng token đăng nhập CLI của người dùng cho việc khác.
- Web Speech API của Chromium/Electron: gửi âm thanh tới dịch vụ Google và cần khóa; Electron không kèm khóa. Không dùng.
- Kết luận: kết nối Claude/Codex chỉ cho văn bản. Muốn nghe giọng phải có engine nhận dạng riêng: hoặc trên máy (phải tải mô hình) hoặc đám mây (gửi âm thanh đi).

## 3. Windows có sẵn (WinRT SpeechRecognizer): đã thử THẬT trên Windows 11 máy này
- Không PowerShell: `Register-ObjectEvent` báo "cannot subscribe to Windows RT events". Giải pháp: helper `.exe` nhỏ biên dịch từ mã C# nhúng (`WINSTT_SOURCE`) bằng `csc.exe` CÓ SẴN của .NET Framework (≈ 0,3 s, lưu cache, không thêm phụ thuộc). Mở helper tới "ready": ≈ 0,6 s.
- Kết quả đo/kiểm:
  - `vi-VN`: KHÔNG tạo được recognizer (Windows đặt tiếng Anh, thiếu gói giọng nói). Tiếng Việt chỉ dùng được nếu người dùng cài gói ngôn ngữ Việt có giọng nói.
  - `en-US`: tạo và compile ràng buộc dictation thành công.
  - `StartAsync` thất bại: "The speech privacy policy was not accepted". Phải bật tay "Nhận dạng giọng nói trực tuyến" (Cài đặt Windows › Quyền riêng tư › Giọng nói). Khi bật, âm thanh đi qua dịch vụ Microsoft. App KHÔNG tự bật (cài đặt quyền riêng tư của người dùng, và không ghi registry).
- CHƯA đo được độ chính xác/độ trễ/chữ tạm của engine Windows với giọng thật, vì chưa bật chính sách trên máy này. Luồng partial/final đã viết và có test phần logic, nhưng đường chạy end-to-end với giọng nói thật chưa được thử. Cần một người đã bật cài đặt đó thử "Thử mic" (Cài đặt › Giọng nói) để xác nhận.

## 4. Kiến trúc đã chọn
- `src/core/voice-engine.ts` (thuần, có test): `pickEngine` (Tự động / Windows / Whisper), `TranscriptAcc` (ghép partial/final), `formatDictation`/`appendDictation` (viết hoa đầu câu, bỏ khoảng trắng trước dấu, nối vào ô nhập), `classifyVoiceError`, `LevelGate`.
- Tự động: whisper đã tải → whisper (riêng tư, chính xác). Chưa tải mà Windows dùng được → Windows TẠM (giao diện báo rõ "âm thanh gửi tới Microsoft"). Không có gì → tự tải nền và báo tiến độ (KHÔNG mở màn trò chuyện nữa). Chọn "Whisper" thì không bao giờ dùng đám mây.
- Tự tải nền: 30 s sau khi app chạy lần đầu, tải whisper.cpp + mô hình Nhanh (≈ 200 MB), tiến độ ở Cài đặt › Giọng nói; dấu hoàn tất nằm ngoài thư mục voice nên gỡ thủ công không bị tải lại; lỗi mạng thì lần mở sau thử lại. Phần nặng (Chính xác/CUDA) và Piper chỉ tải khi mở trò chuyện như cũ.
- Hai chế độ tách bạch (`core/voice-modes.ts`): mic = đọc chính tả (không tự gửi, không đọc to, không mở màn trò chuyện); sóng âm = trò chuyện trực tiếp (whisper + VAD + nói chen + TTS). Nút có tooltip/aria riêng (vi/en).
- Biểu tượng mới `VoiceOrb` (5 thanh, CSS thuần, chỉ transform/opacity): nghỉ tĩnh, nghe theo mức mic thật, nghĩ nhịp thở lan, nói sóng lệch pha; giảm chuyển động theo hệ thống/`data-motion`/`.stage.rm`. Ảnh 4 trạng thái: `NOTES/img/voice-orb-states.png`. Cổng CSS: `tests/voice/voice-orb-css.test.ts`.
- Cài đặt › Giọng nói: hàng "Engine nhận dạng" + "Đang dùng" (nút Mở cài đặt Windows, Kiểm tra lại); "Thử mic" dùng đúng engine hiện hành.
- Lỗi: phân loại thiếu mic / bị chặn quyền / offline / thiếu gói ngôn ngữ / chưa bật nhận dạng trực tuyến / tải hỏng, mỗi loại một hướng dẫn.
- Giảm render: mức mic làm tròn và giãn nhịp (`LevelGate`).

## 5. Chưa làm / giới hạn
- Chữ hiện dần (streaming) chỉ có với engine Windows; whisper vẫn nhận theo câu (độ trễ sau khi dừng nói ≈ 0,5–0,7 s với server nóng + GPU theo ghi chú cũ).
- Trò chuyện trực tiếp vẫn dùng whisper (cần VAD/nói chen từ mic của cửa sổ), chưa dùng engine Windows.
- Gợi ý từ vựng động (tên dự án/agent của người dùng) chưa làm; vẫn dùng danh sách cố định.
- TTS: mặc định giọng Windows (en); tiếng Việt vẫn cần Piper vì Windows thường không có giọng vi-VN.
- Chưa chụp giao diện trong app thật; hình trên là bản dựng CSS riêng (Edge headless).
