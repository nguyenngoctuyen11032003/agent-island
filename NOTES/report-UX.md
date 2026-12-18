# Báo cáo UX — Gói UX: chuẩn hóa Cài đặt, giao diện sáng, Điều khiển nhanh, Island thông minh + Orb, bố cục

Nhánh: `feat/ux-integration` (gộp 8 nhánh `feat/ux-*`). Kế hoạch: `NOTES/ux-plan.md`; rà soát cấu trúc: `NOTES/ux-a-audit.md`; ghi chú từng agent: `NOTES/ux-*.md`.

## 1. Đã làm gì
- **Cài đặt chuẩn hóa (UX-A):** nhóm "AI & Agent" gồm 2 trang. **Trợ lý AI** (Claude và Codex chung một hàng Nhà cung cấp, một hàng Model mặc định, Giọng nói là một Group, liên kết sang Phím tắt). **Agent** có 5 mốc (Chung · Claude Code · Codex · Agent khác · Từ xa & điện thoại): trang Codex riêng đã gộp vào đây (`#codex` và `#voice` vẫn mở đúng chỗ), mỗi agent chỉ có MỘT chỗ cài hook, "Allow/Deny trên island", âm báo và "coi là im lặng" chuyển về Agent › Chung (trang Thông báo chỉ còn liên kết). Tìm kiếm tới từng hàng; thanh nhảy theo mốc.
- **Giao diện sáng (UX-A):** nền trắng thuần, thanh bên xám nhạt, thẻ viền mảnh, kiểu ChatGPT; bỏ lớp kính ám xám ở scheme sáng; thanh tìm kiếm cùng khuôn với thẻ Group; scheme tối giữ nguyên.
- **Điều khiển nhanh (UX-B):** ba nhóm Kết nối (Wi-Fi, Bluetooth, **Hotspot**, **Máy bay**), **Chụp màn hình**, **Quay màn hình** (Snipping Tool), Màn hình & âm thanh (độ sáng, micro, âm lượng); ô không dùng được thì ẩn hoặc xám kèm lý do. Icon: Điều khiển nhanh = thanh trượt, Cài đặt = bánh răng; tiêu đề cửa sổ chỉ "Agent Island".
- **Island thông minh (UX-B):** tự ẩn khỏi ảnh chụp/quay (phím Print Screen, Win+Shift+S, Win+Alt+R, Snipping Tool, Game Bar, OBS…); chơi game hoặc trợ lý đang trao đổi mà bỏ ghim thì thu thành **Orb** (tròn, không chữ, màu hiện tại của island, chuyển động như vật sống theo thông báo/giọng nói); trợ lý vẫn nghe và nói khi ở dạng Orb. Trang Cài đặt "Island thông minh" (nhóm Giao diện) và mục trong trang Riêng tư.
- **Bố cục (UX-C):** pill là hàng flex có `gap`, hết khoảng trống lớn giữa hai mục; huy hiệu hộp thư và chấm ghi âm có ô riêng nên không còn đè nhau; chiều cao pill/thông báo/khung xin quyền co theo cỡ chữ; Công cụ, Live Activity, Sức khỏe, Riêng tư, Cập nhật cùng kiểu thẻ; xóa thẻ "Sắp có" giả ở Onboarding.
- **Sửa thêm khi tích hợp:** đồng hồ island có giây; avatar Hộp thư theo loại tin; Hộp thư tự đánh dấu đã đọc và nút "Đánh dấu tất cả đã đọc" (đã vào #119); Launcher hiểu "3 giờ chiều/8h tối/1 giờ trưa/11h đêm", hiển thị "Bắt đầu" dễ đọc; trang Điều khiển khóa công tắc khi module tắt; quy tắc ẩn khi toàn màn hình không còn ẩn mất Orb khi chơi game; bảo vệ chụp của ô Chụp/Quay và của Island thông minh gộp với nhau (không ghi đè).

## 2. Số đo trước/sau
| Phép đo | Trước | Sau |
| --- | --- | --- |
| Lỗi bố cục island (khoảng cách, đè, tràn, hàng không thẳng), 308 lượt đo vi/en × chữ 100/200% × DPR 1/2 | 264 lượt có lỗi | 0 |
| Khoảng cách giữa các mục của pill | 7–305 px | 8–12 px |
| Lỗi bố cục các trang ngoài island (456 trạng thái: 21 trang Cài đặt, Onboarding, Launcher; tối/sáng; chữ 100/150/200%) | ≥144 (cận dưới) | 0 (14 cảnh báo: chữ cắt "…" có chủ ý ở Launcher) |
| CPU Orb (1 lõi, 144 Hz) | 21–49% (CSS keyframes) | 3% nghỉ, 8–10% khi nghe/nói |
| Island vắng khỏi ảnh khi bấm phím chụp (đo F24) | — | trung vị 4,6 ms, bảo vệ trước khi phím tới ứng dụng 20/20 |
| Toàn bộ vitest | 9501 đạt | 9871 đạt / 14 bỏ qua / 2 chậm khi chạy song song (xem 3) |
| E2E cô lập `npm run e2e` | 401 kiểm tra | s1–s7 đạt (s7 trợ năng 200/200) |
| E2E Orb | — | 28/28 và 16/16 (trợ lý vẫn nghe/nói khi là Orb) |

## 3. Kiểm chứng (✅ đã chạy thật · ⚠️ chưa đủ · ❌ lỗi)
| Mục | Kết quả | Bằng chứng |
| --- | --- | --- |
| Typecheck, build | ✅ | `npm run typecheck`, `npm run build` sạch |
| Vitest toàn bộ | ✅ (kèm lưu ý) | 579 file đạt. `store-bench` (p95<50 ms) và `la-core/fuzz` (<6 s) chỉ vượt ngưỡng khi chạy song song với cả bộ trên máy dev; chạy riêng `--fileParallelism=false` đạt. CI dùng `test:win` |
| E2E cô lập s1–s7 | ✅ | s1 26, s2 23, s3 44, s4 47, s5 26, s6 35, s7 200/200 |
| Trợ năng | ✅ | đường cơ sở đổi khóa `div.iv-frame` → `div.iv-frame.sorb-dy` (cùng một nợ cũ); tương phản chữ phụ ở trang Hồ sơ sáng đã sửa (4,30 → ≥4,5) |
| Orb + Island thông minh nối trong app thật | ✅ | e2e-orb 28/28, e2e-orb-assistant 16/16 trên bản tích hợp |
| Ẩn island khỏi ảnh chụp bằng `setContentProtection` | ✅ | `GetWindowDisplayAffinity` 0x0 → 0x11 → 0x0 khi chụp |
| Ẩn khỏi ảnh khi phát hiện tiến trình quay, kiểm bằng ảnh chụp màn hình | ⚠️ | trạng thái `captureProtected:true` báo đúng sau 0,8–14 s, nhưng đối chứng ảnh không đo được ổn định vì máy có nhiều island của phiên khác trong vùng chụp |
| Hotspot bật/tắt thật | ⚠️ | máy chỉ có Wi-Fi nên không bật thử (tránh ngắt kết nối); mới kiểm đọc trạng thái, "tắt khi đang tắt", đường lỗi bằng giả lập |
| Máy bay / Bluetooth / micro / độ sáng | ✅ | bật/tắt thật rồi hoàn lại (máy bay chỉ qua Bluetooth) |
| Quay màn hình đến khi lưu tệp | ⚠️ | mới bắt đầu rồi Hủy |
| Trợ lý nghe/nói thật bằng mic/loa khi là Orb | ⚠️ | E2E dùng nút giả mang đúng lớp của LiveView; cây `AssistantView` là thật |
| Windows 10, nhiều màn hình, DPI 125/150% | ⚠️ | chưa thử; Orb nhiều màn hình mới có test thuần/mock |
| Giao diện sáng với Liquid Glass thật | ⚠️ | harness không tái tạo acrylic của Windows; cần xem bằng mắt |
| Tải mô hình giọng nói/Piper, lưu API key | ⚠️ | cần mô hình lớn/khóa; chỉ kiểm giao diện |

## 4. Giới hạn nền tảng
- `setContentProtection` loại cửa sổ khỏi ảnh chụp của hầu hết phần mềm nhưng không phải mọi trình quay; hiển thị phần cứng/DRM ngoài tầm kiểm soát.
- Helper nghe phím chụp tốn ~70 MB RAM; tắt được ở "Nhận biết phím chụp màn hình".
- Cửa sổ island `focusable:false` nên người dùng bàn phím không Tab tới Orb; đường bàn phím là phím tắt toàn cục.

## 5. Rủi ro / nợ
- RAM nhàn rỗi 177,8 MB > ngân sách 150 MB (đã có từ Gói 11; thêm helper phím ~70 MB nếu bật).
- Ảnh chuẩn `docs/visual-baseline` chụp lại toàn bộ (124 ảnh) — nên xem lại bằng mắt một lần.
- Các lỗi ngoài vùng ghi trong `NOTES/ux-*.md`: chuỗi tiếng Việt từ main trong khối quyền hạn CLI hiện cả ở giao diện tiếng Anh; chưa có phím mũi tên dời Orb; `ProfileBadge/MovieEdge/ProgressChips` chưa đo ở dạng thật.

## 6. Việc cần bạn làm
1. Xem bằng mắt giao diện sáng với Liquid Glass bật (Cài đặt › Giao diện), và Orb khi chơi game thật.
2. Thử Hotspot bật/tắt trên máy có thể mất Wi-Fi tạm thời; thử quay màn hình đến khi lưu tệp; thử trợ lý nói chuyện bằng mic thật khi bỏ ghim (Orb).
3. Các việc chỉ người dùng làm từ các gói trước (khóa Ed25519, SignPath, thử cài trên máy sạch, soak 72 giờ, bảo vệ nhánh `main`).

## 7. Gói tiếp theo
Gói 12: đóng gói/cài đặt, onboarding, i18n, README người dùng cuối; sau đó build file cài `npm run dist`.
