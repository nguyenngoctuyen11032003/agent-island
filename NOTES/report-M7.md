# Báo cáo M7 — Giao diện, chuyển động, ghép đôi điện thoại, onboarding, Cài đặt

Gói 7 (Prompt mục 11, 14.3, 16.2, 16.3) cộng thêm việc sửa đếm agent/subagent trên viên thuốc. Mọi thứ mới mặc định ở mức an toàn: ghép đôi điện thoại TẮT, lệnh nguy hiểm trên điện thoại TẮT, âm thanh/rung TẮT, bong bóng TẮT, phím tập trung trống, "đẩy cửa sổ xuống" không có.

## Đã làm
- **Đếm đúng agent và subagent (lỗi bạn báo)**: nguyên nhân gốc là `snapshot.ts` đếm *phiên* chứ không đếm *agent*; hook `Stop` bắn khi subagent nền còn chạy; vòng đời subagent lỏng. Nay viên thuốc đếm theo đơn vị (phiên chính + subagent). Thử cô lập: 1 phiên + 10 subagent → **11** (trước: 1); `Stop` khi còn 4 subagent → **5** (trước: 0).
- **Icon "cần bạn" riêng cho từng lý do**: khiên = xin quyền, dấu hỏi = câu hỏi, tài liệu = duyệt kế hoạch, bong bóng = cần bổ sung thông tin, cảnh báo = lỗi; mỗi chip có số + hình riêng (không chỉ màu), cạnh chip đang chạy/chuẩn bị/xong. Bảng roster trong tab Agent, tooltip khay đếm theo đơn vị, không phát tiếng "xong" khi subagent còn chạy (báo khi subagent cuối xong).
- **Hệ thiết kế**: token `--ai-*` (màu, chữ, khoảng cách, bo góc, bóng, thời lượng, easing), bộ thành phần dùng chung (Button, Toggle, Slider, Segmented, SearchField IME-safe, Sheet, Menu, Skeleton, ErrorState…), 5 trạng thái island, giảm chuyển động, forced-colors, chữ phóng tới 200%.
- **Truy cập (11.7)**: tương phản AA kiểm bằng test (sửa 3 token trượt), vòng focus 2 px, vùng bấm ≥ 44 px, vùng đọc `aria-live` cho Narrator, `a11y.css` luôn nạp cuối từng cửa sổ.
- **Nhập liệu (11.4)**: cử chỉ touchpad/cảm ứng chỉ khi con trỏ trên island (vuốt đổi tab, vuốt xuống mở, vuốt lên thu), chế độ tập trung bàn phím bằng phím tắt toàn cục (mặc định trống), gợi ý phím.
- **Vị trí island**: chọn màn hình, căn trái/giữa/phải, offset, né webcam, theo dõi đổi DPI/màn hình, xem trước trên sơ đồ màn hình.
- **Ghép đôi điện thoại (14.3)** thay liên kết HTTP cũ: HTTPS tự ký (X.509 dựng bằng `node:crypto`), chỉ nghe đúng một giao diện bạn chọn (từ chối `0.0.0.0`/`::`), mã 6 số dùng một lần hết hạn 2 phút, thiết bị lưu dạng băm, nonce một lần cho mỗi quyết định, khóa tạm sau 5 lần sai, thu hồi có hiệu lực ngay (đóng socket), nhật ký có thể xóa, tối đa 8 thiết bị.
- **Onboarding 5 bước** (chào, vai trò, kết nối, vị trí/độ nhạy, thử trực tiếp) và **Cài đặt 11 nhóm** (tìm không dấu, mô tả + mặc định, đặt lại theo trang/toàn bộ, xuất/nhập, chế độ Nâng cao, trang Giới thiệu, trang Giao diện mới).
- **Token hóa 18 vùng giao diện**: màu viết cứng toàn dự án 1354 → 179 chỗ; ký tự đặc biệt làm icon 47 → 28.

## Số đo
| | Trước | Sau |
|---|---|---|
| Vitest | 268 file / 4685 | 334 file / ~5880 (10 skip cần phần cứng) |
| Màu viết cứng (`#hex/rgb`) | 1354 chỗ / 42 file | 179 chỗ / 17 file (`island.css` 332 → 0) |
| Ký tự đặc biệt làm icon | 47 chỗ / 20 file | 28 chỗ / 12 file |
| Đếm agent: 1 phiên + 10 subagent | 1 | 11 |
| Ảnh chuẩn hồi quy hình ảnh | 100 ảnh | 116 ảnh (4,93 MB trong git) |
| typecheck / build | sạch | sạch |

## Kiểm chứng
| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| Logic thuần (tokens, thành phần, tương phản, cử chỉ, vị trí, ghép đôi, roster, cấu hình, onboarding) | ✅ | hàng nghìn test mới, gồm thuộc tính với PRNG hạt giống cố định |
| E2E app cô lập (dữ liệu tạm, cổng 47791, CDP): 36/36 bước | ✅ | roster 11/5 agent, huy hiệu trên viên thuốc, thông báo xin quyền, Cài đặt có nhóm + trang Giao diện, đổi scheme sáng và cỡ chữ 150% áp lên Cài đặt, island vẫn tối, không ngoại lệ JS |
| Onboarding trong Electron | ✅ | đi qua 5 bước bằng click thật, ảnh chụp, `onboarded=true` |
| Ghép đôi bằng HTTPS thật (Node `https` tới chính app) | ✅ | mã sai 403, ghép đúng, mã dùng lại bị từ chối, điện thoại thấy quyền đã che bí mật, từ chối qua nonce, phát lại nonce bị chặn, thu hồi đóng kết nối ngay, `paired-devices.json` không có secret, tắt tính năng thì đóng cổng |
| Hồi quy hình ảnh | ✅ | 116 ảnh chuẩn cập nhật có xem lại bằng mắt; thay đổi có chủ ý (nhóm thanh bên Cài đặt, chip trạng thái trên viên thuốc, token màu) |
| Tương phản AA | ✅ | `tests/a11y/contrast.test.ts` không còn cặp trượt |
| Cử chỉ touchpad thật, chế độ tập trung thật (với Notepad) | ⚠️ | chỉ có test lõi; chưa thử tay |
| Điện thoại thật (iOS/Android), Safari/Firefox | ⚠️ | mới thử bằng client HTTPS của Node; trình duyệt cảnh báo chứng chỉ tự ký là đúng thiết kế |
| Narrator, forced-colors, DPI 200%, nhiều màn hình, touchpad thật | ⚠️ | chưa thử trên máy thật |
| Onboarding với người dùng mới | ⚠️ | đường tối thiểu 6 thao tác, ước ~116 s, chưa đo người thật |
| Ghim chứng chỉ trong trình duyệt điện thoại | ❌ | trang web không đọc được chứng chỉ của chính nó; dấu vân tay hiện trên trang chỉ để tham khảo, phải so SHA-256 trong thông tin chứng chỉ của trình duyệt với dấu vân tay trên island |
| "Đẩy cửa sổ khác xuống" (AppBar) | ❌ | Electron 38 không có API; công tắc bị khóa "Chưa khả dụng" |

## Giới hạn nền tảng
- Cử chỉ chỉ đến khi cửa sổ island đang bắt chuột; ở viên thuốc xuyên chuột (`passThrough`) không có cử chỉ. Cử chỉ 3–4 ngón của Windows không tới ứng dụng.
- Windows Defender Firewall có thể hỏi lần đầu khi mở cổng; chọn mạng Riêng. Mạng "Công cộng" bị cảnh báo.
- Safari iOS có thể xóa `localStorage` sau ~7 ngày không dùng (khi đó ghép lại).
- `claude -p` không phát `Notification`/`AskUserQuestion`/`ExitPlanMode`/`StopFailure`, nên lý do "câu hỏi/kế hoạch/thông tin" suy ra từ mã (⚠️), "quyền" đã thử thật.

## Rủi ro / chưa nối
- **Hai bong bóng đã nối (PR sau M7)**: `chooseView` + `BubblePair` thay viên thuốc khi có đúng hai hoạt động khác module, đủ chỗ và bật "Hai bong bóng" (mặc định TẮT); thử thật: hẹn giờ + agent → hai bong bóng, bấm bong bóng phụ đổi chính/phụ, bấm bong bóng chính mở island. **Khung `IslandFrame` (FLIP) vẫn chưa nối**: đổi cỡ island vẫn dùng animate width/height của framer-motion.
- Cuộn chuột đổi âm lượng vẫn do `Pill.tsx` xử lý (vùng nhạc), chưa dùng vùng `data-gesture-zone="music"`.
- `hotzone` (vùng nóng mép trên) đã lưu cài đặt, chưa có phần đọc để mở island.
- Căn nội dung island trái/phải (`contentAlign`) chưa áp lên giao diện: tránh bật căn trái/phải cho tới khi nối.
- Cài đặt cũ `agents.phone.allowDanger` không còn tác dụng; điều khiển mới là `pairing.allowDanger` (mặc định TẮT, đã giữ nguyên TẮT).
- Clipboard có thể giữ lại mã ghép vài phút nếu bạn sao chép; mã chỉ sống 2 phút và dùng một lần.
- Còn 179 màu viết cứng và 28 ký tự đặc biệt (nằm trong đường cơ sở, chỉ được giảm).
- Một vài test hiệu năng (`store-bench`, ReDoS 1 MB, thuộc tính 2000 lệnh) dao động theo tải máy; không thuộc M7.

## Việc cần bạn làm
1. Sửa thanh toán GitHub để CI chạy lại (CI hiện không chạy được).
2. Chạy bản mới và xem island với nhiều subagent: 1 → 4 → 10 phải hiện 1 → 4 → 10 (số nằm cạnh icon).
3. Cho biết thích phong cách màu/bộ icon nào sau khi xem bản thử; xác nhận bộ icon tự vẽ "gần phong cách Lucide" không sao chép đường nét (ghi trong `THIRD_PARTY_NOTICES.md`).
4. Thử tay: Narrator, chế độ tập trung bàn phím với Notepad, màn hình 200%, nhiều màn hình, touchpad thật.
5. Ghép đôi bằng điện thoại thật; giữ `allowDanger` TẮT. Cho biết iOS hay Android.
6. Nhờ vài người dùng mới làm thử onboarding.

## Gói tiếp theo
Nối khung FLIP/bong bóng vào island (PR riêng), rồi Gói 8 công cụ/Launcher, Gói 9 Live Activity API, Gói 10 ký mã/cập nhật (cần khóa Ed25519 do bạn tạo), Gói 11 kiểm thử, Gói 12 đóng gói.
