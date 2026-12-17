# Báo cáo M5 — Giải trí, xem phim, nghe nhạc, chơi game

Gói 5 (Prompt mục 9). Mọi tính năng mặc định TẮT hoặc ở mức nhẹ nhất (chỉ module `game` bật, và chỉ đọc tên cửa sổ đang chạy đã có từ M4).

## Đã làm
- **Nhạc nhiều phiên**: danh sách phiên SMTC, tự chọn phiên đang phát hoặc ghim phiên; tô màu thẻ theo ảnh bìa (giữ độ tương phản AA); lệch lời theo từng bài (±10 giây, lưu trong `ent.media.lyricsOffsets`).
- **Bộ trộn âm thanh**: âm lượng chính, từng ứng dụng, tắt tiếng, thiết bị phát; helper Core Audio nạp lười; đo mức âm chỉ khi island đang bung; đổi thiết bị mặc định chỉ khi người dùng bật cờ.
- **Game**: nhận diện từ hồ sơ M4, HUD (CPU/RAM/GPU/nhiệt/VRAM, không có FPS), nhắc uống nước/nghỉ mắt/nghỉ ngơi, tổng kết phiên chơi, lịch sử có thể tắt/xóa, điều hướng bằng tay cầm và chế độ cầm tay.
- **Xem phim**: thẻ tóm tắt khi tạm dừng, cạnh gợi ý khi ở chế độ edge-reveal.
- **Chip tiến độ**: tải xuống (`.crdownload/.part/.tmp`), hạn nộp trong 24 giờ.
- **Học tập**: môn học, hạn nộp, thẻ ghi nhớ (lặp lại ngắt quãng), thời gian Tập trung (Pomodoro) ghi theo môn.
- **Nối**: fragment `ent` (kiểm chặt), bốn module `audio/game/chips/study`, kênh IPC `audio:/game:/chips:/study:` + `media:sessions|select|lyricsOffset|lyricsSources`, Cài đặt › Giải trí, tab Học tập.

## Số đo
| | Trước | Sau |
|---|---|---|
| Vitest | 192 file / 2952 | 214 file / 3375 pass (10 skip cần phần cứng) |
| typecheck / build | sạch | sạch |
| Âm thanh nhàn rỗi | — | 0% CPU, ~74 MB (helper nạp lười); meter 100 ms ≈ 0,61% CPU |

## Kiểm chứng
| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| Logic media/audio/game/study/chips | ✅ | test đơn vị + tích hợp |
| E2E app cô lập: IPC đúng/sai tham số | ✅ | `media:*`, `audio:*`, `game:*`, `chips:*`, `study:*` |
| Bộ trộn âm thanh trên Home (thiết bị thật) | ✅ | 2 thiết bị phát, âm lượng chính đọc đúng |
| HUD game đọc số thật | ✅ | cpu/ram/gpu/nhiệt/VRAM từ OS và nvidia-smi |
| Chip tải xuống | ✅ | tệp `.crdownload` giả → đang tải → xong |
| Học tập + Pomodoro theo môn | ✅ | thẻ, hạn nộp, `todayFocusMsBySubject` tăng |
| Tab Học tập, Cài đặt Giải trí | ✅ | ảnh chụp |
| Nhạc từ Spotify/Chrome/Edge/VLC thật | ⚠️ | máy thử không có trình phát; chỉ thử bằng phiên giả |
| Pin Bluetooth, mức đỉnh khác 0, đổi thiết bị mặc định | ⚠️ | chưa có phần cứng/âm thanh đang phát |
| Tay cầm | ⚠️ | chưa có phần cứng |
| Exclusive fullscreen, anti-cheat, 4K60, HDR | ⚠️ | cần game và màn hình thật |
| FPS (ETW) | ❌ | cần công cụ kiểu PresentMon; không làm |
| Discord Rich Presence | ❌ | cần ứng dụng Discord do người dùng đăng ký |
| Chip sao chép tệp | ❌ | Explorer không cho xem tiến độ |

## Giới hạn nền tảng
- Đổi thiết bị mặc định dùng `IPolicyConfig` (API không chính thức của Windows) nên chỉ bật khi người dùng cho phép.
- `typeperf` có thể không chạy trên Windows tiếng Việt; nhiệt CPU lấy từ vùng nhiệt ACPI; VRAM chỉ có với NVIDIA.
- Trình duyệt gộp các tab thành một phiên SMTC.
- Tải xuống không có phần trăm khi chưa biết dung lượng tổng.

## Rủi ro / chưa nối
- Helper âm thanh ~74 MB khi chạy; probe PowerShell vẫn chậm hơn bản native.
- Thẻ nhạc vẫn dùng bản dự phòng `ent/contrast.ts` thay vì `core/art-contrast.ts` (cần điểm ảnh canvas).
- `LyricsPanel` chưa áp `lyricsOffsets` phía renderer (main đã áp sẵn vào `lines`).
- Chưa có nút Xáo trộn/Lặp/Thích vì `media:cmd` chỉ có phát-dừng/tiếp/trước.

## Việc cần bạn làm
1. Sửa thanh toán GitHub để CI chạy lại.
2. Thử thật: Spotify/Chrome/Edge/VLC, tay cầm, tai nghe Bluetooth, một game toàn màn hình, màn hình HDR/tần số quét cao.
3. Nếu muốn Discord Rich Presence: tự đăng ký ứng dụng Discord và đưa Client ID.
4. Bật thử trong Cài đặt › Giải trí và báo mục nào chưa vừa ý.

## Gói tiếp theo
M6 — nâng cấp theo dõi AI agent (Prompt mục 10).
