# Báo cáo M8 — Launcher, tập trung/việc cần làm/nhắc, ghi chú, clipboard + Shelf, công cụ nhanh

Gói 8 (Prompt mục 12). Mọi thứ mới đều mặc định ở mức an toàn: clipboard TẮT, quét tệp cho Launcher chỉ trong thư mục được phép, thư/sự kiện chỉ **mở cửa sổ soạn** (không tự gửi), nguồn việc ngoài (Google Tasks/Microsoft To Do) chưa có token nên chưa chạy.

Cách làm: hợp đồng nền (#103) → 9 agent song song theo vùng, mỗi agent một worktree/nhánh riêng → gộp trên `feat/tools-wire` → nối main + giao diện → test → build → E2E cô lập → báo cáo.

## Đã làm
- **Launcher mới (12.1)**: tiền tố (`>` lệnh, `n` ghi chú, `t` việc, `r` nhắc…), đổi đơn vị, tính toán, múi giờ, tìm ghi chú/việc/hộp thư/lịch/clipboard, frecency, gộp ≤ 8 dòng. Cửa sổ tạo sẵn ẩn nên mở nhanh; thư và sự kiện nháp cần bấm "Xác nhận" rồi mới mở mailto/.ics.
- **Tập trung (12.2)**: phiên tập trung gắn với việc, thống kê theo ngày/việc, chặn thông báo khi đang tập trung (hộp thư vẫn nhận tin), Pomodoro cũ vẫn chạy như trước (lớp mỏng phía trên).
- **Việc cần làm + nhắc (12.2)**: danh sách việc cục bộ, nguồn Google Tasks/Microsoft To Do qua adapter (thử bằng máy chủ giả), nhắc bằng câu tự nhiên tiếng Việt/Anh, từ chối nhắc theo vị trí; nhắc được tính lại sau khi máy thức dậy.
- **Ghi chú (12.3)**: tệp Markdown trong thư mục bạn chọn, ghi nhanh bằng phím tắt, ghi âm + chuyển chữ bằng whisper.cpp cục bộ, chấm đỏ trên island khi đang ghi.
- **Clipboard (12.4)**: lịch sử mã hóa bằng `safeStorage`, bỏ qua mục được đánh dấu riêng tư (trình quản lý mật khẩu), lọc theo ứng dụng nguồn; mặc định tắt.
- **Shelf (12.4)**: giá để tệp tạm với bản sao riêng, không bao giờ xóa tệp gốc; thống kê, hết hạn.
- **Công cụ nhanh (12.5)**: bộ chọn màu, đồng hồ thế giới, đổi đơn vị, chụp màn hình; có tab "Công cụ nhanh" riêng.
- **Nối vào ứng dụng**: trang Cài đặt › Công cụ gom 8 nhóm; tab Tập trung dùng panel mới; phím tắt Launcher chỉ đăng ký khi bật.

## Số đo
| | Trước | Sau |
|---|---|---|
| Vitest | 334 file / ~5880 | 395 file / ~7134 (10 skip cần phần cứng) |
| Mở Launcher khi đã prewarm | — | trung vị 8–19 ms (tối đa 23 ms) |
| Mở Launcher ngay sau khởi động (chưa prewarm) | — | 105–200 ms, 3/5 lần > 150 ms ⚠️ (đo khi trễ prewarm 6 s; sau đó rút còn 3 s, chưa đo lại) |
| Truy vấn Launcher, 100 nghìn mục | — | 4,5–9 ms |
| Ảnh chuẩn hồi quy hình ảnh | 116 ảnh | 120 ảnh (5,15 MB trong git); `tab-03/04` đổi kích thước chủ ý, thêm trang Công cụ trong Cài đặt |
| typecheck / build | sạch | sạch |

## Kiểm chứng
| | Việc | Bằng chứng |
|---|---|---|
| ✅ | Mảnh cài đặt M8 có trong snapshot, mặc định an toàn | E2E cô lập 43/43 |
| ✅ | Launcher: đổi đơn vị, tính toán, múi giờ, thư nháp cần xác nhận (chạy không xác nhận → `ok:false`), ≤ 8 dòng, cửa sổ thật gõ "10 km to mi" → "6.21371 mi" | E2E + ảnh chụp |
| ✅ | Việc: thêm/liệt kê/đánh dấu/nguồn; Nhắc: phân tích vi, từ chối vị trí, thêm | E2E |
| ✅ | Ghi chú lưu thành tệp `.md` vào thư mục cấu hình, Launcher tìm thấy | E2E |
| ✅ | Tập trung bắt đầu/dừng, thống kê ≥ 1 s, Pomodoro cũ vẫn `mode:"focus"`, `focus.json` được ghi | E2E |
| ✅ | Clipboard mặc định tắt; mục riêng tư bị bỏ qua, `clip.bin` mã hóa | E2E + `tests/clip/real` 24/24 và 17/17 |
| ✅ | Shelf thêm ở chế độ copy, giữ tệp gốc, xóa mục | E2E |
| ✅ | Công cụ nhanh: danh sách, đổi đơn vị, đồng hồ | E2E |
| ✅ | Whisper.cpp chuyển chữ với WAV tổng hợp | agent notes, chạy thật |
| ✅ | Hồi quy hình ảnh sau khi cập nhật ảnh chuẩn | `npm run visual:update` + xem ảnh |
| ⚠️ | Google Tasks / Microsoft To Do thật | chỉ thử bằng máy chủ giả; chưa có token |
| ⚠️ | Kéo thả Shelf bằng chuột thật sang Explorer/Outlook/trình duyệt | chưa thử (10 bước ở `NOTES/tools-shelf.md`) |
| ⚠️ | Clipboard với KeePass/Bitwarden/1Password thật | chưa thử |
| ⚠️ | Chọn màu EyeDropper bằng chuột thật | chưa thử |
| ⚠️ | Ghi âm giọng tiếng Việt thật bằng micro | chưa thử |
| ⚠️ | "60 khung hình khi gõ" trong Launcher | chưa đo bằng Profiler thật |
| ❌ | Dán thật bằng Ctrl+V từ clipboard (`setClipPasteSender`) | chưa nối; `pastePlain` chỉ ghi vào clipboard |

## Giới hạn nền tảng
- EyeDropper của Chromium cần cửa sổ island nhận focus trước (đã gọi `input:focusIsland`).
- Explorer mặc định *di chuyển* khi kéo trong cùng ổ đĩa: Shelf luôn kéo bản sao nên tệp gốc an toàn, nhưng cần thử tay xem Explorer xử lý ra sao.
- Cửa sổ Launcher phải tạo sẵn ẩn để mở < 150 ms; ngay sau khởi động vẫn chưa kịp.
- Windows không có API công khai để biết ứng dụng nguồn của clipboard chắc chắn; dùng cửa sổ foreground gần nhất.

## Rủi ro / chưa nối
- Engine lịch chưa lộ token cho Tasks (`getTokenFor` trả null → "cần đăng nhập"); thêm scope `tasks`/`Tasks.ReadWrite` đòi đồng ý lại.
- `TodayTab` còn dùng nguồn việc cũ, có thể trùng với `task:list`.
- Còn kênh cũ `launcher:*`, `buildResults`, `launcher-ui.ts`, `i18n/launcher.ts` (test cũ còn dùng) — gỡ khi Launcher mới ổn.
- `shotDir` của mảnh `quick` chưa có trong `m8-types.ts`.
- `QUICK_PLANNED` (build/CI, render) chờ Gói 9; `rmd:fired` chưa làm island bung ra; gợi ý `suggestToolsForPresets` chưa nối vào onboarding.
- Khi `indexFiles=false` Launcher vẫn quét Start Menu (cần hỏi nếu muốn "không quét gì").
- Sự cố trong lúc làm: một agent chạy `taskkill notepad.exe` đóng Notepad của bạn, và ghi nhầm một tệp thử vào `Documents/AgentIsland-Notes` thật (đã xóa đúng tệp đó). Không còn dữ liệu thử trong thư mục thật.

## Việc cần bạn làm
1. Cho biết **5 việc bạn làm hằng ngày** để ưu tiên công cụ (Prompt 12.6).
2. Xác nhận **phím tắt Launcher**: mặc định thực tế là `Ctrl+Alt+Space` (không phải `Alt+Space` vì đụng menu hệ thống của Windows). Bạn muốn phím nào?
3. Nối token Google/Microsoft cho Tasks và đồng ý lại scope ghi nếu muốn đồng bộ việc.
4. Thử tay Shelf kéo thả thật (cẩn thận với tệp quan trọng: dùng tệp thử).
5. Thử clipboard với trình quản lý mật khẩu bạn đang dùng.
6. Thử EyeDropper bằng chuột, ghi âm tiếng Việt thật.
7. Đo lại độ trễ Launcher ngay sau khi khởi động máy.

## Gói tiếp theo
Gói 9 Live Activity API, Gói 10 ký mã/cập nhật (cần khóa Ed25519 do bạn tạo), Gói 11 kiểm thử, Gói 12 đóng gói; cùng các việc tồn ở mục "Rủi ro / chưa nối" của M8.
