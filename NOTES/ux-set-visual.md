# ux-set-visual — giao diện SÁNG của Cài đặt + khung tìm kiếm

Nhánh `feat/ux-set-visual`. Vùng: khối scheme sáng của `src/renderer/design/tokens.css`, `src/renderer/settings.css`, `tests/a11y/light-scheme.test.ts` (mới). KHÔNG đụng `Settings.tsx`, `settings-ui.tsx` (không cần), scheme tối (token `:root` giữ nguyên).

## Nguyên nhân "màu hơi lạ"
1. Cài đặt mặc định bật Liquid Glass (`glass: true`) ⇒ cửa sổ dùng nền acrylic của Windows và `body.glass` chỉ phủ 62 % `--ai-bg`: ở scheme sáng acrylic ám xám lên cả trang, thanh bên, thẻ.
2. Bảng sáng cũ ngả xanh/tím (`#f5f5f7`, `#16161a`, `#4a4a55`…) và bề mặt chồng nhiều lớp (`--fill` gradient + `--rim` 10 % chữ) nên viền/chữ không sắc.
3. Thanh tìm kiếm nằm trong `.pane-top` có nền 94 % + (khi kính) 70 % CỘNG DỒN với nền body ⇒ một dải riêng khác màu; ô tìm kiếm là viên thuốc trắng (`r-pill`, viền `field-line`, nền `st-inset`) khác hẳn thẻ Group.

## Đã làm
**tokens.css (chỉ khối `[data-scheme="light"]`)**: nền `#ffffff`; thẻ `#ffffff`; thanh bên/khối phụ `surface-2 #f7f7f7`; hàng rê/chọn `surface-3 #ececec`, `surface-hover #e3e3e3`; viền `line #e5e5e5`, `line-strong #cbcbcb`, viền ô nhập `field-line #858585`; chữ `fg #0d0d0d`, `fg-muted #565656`, `fg-faint #636363`, `fg-soft #2f2f2f` (tất cả xám trung tính, chênh kênh ≤ 2); bóng rất nhẹ (0.06/0.08/0.12); accent và màu ngữ nghĩa giữ nguyên (chỉ giảm độ đậm nền `*-soft` 12 % → 10 %).

**settings.css**
- Khối "Giao diện SÁNG (kiểu ChatGPT)" (trước phần giảm chuyển động), mọi giá trị qua token, không hex mới (test kiểm):
  - `body.glass` ở scheme sáng thành nền ĐẶC (hết lớp acrylic ám xám); thanh bên `surface-2`, thẻ trắng viền mảnh, đầu trang nền đặc.
  - Hàng chọn thanh bên `surface-3`, rê = 5 % chữ trên `surface-2`; hàng rê 3 %.
  - Nút: nền trắng viền `line-strong`; nút chính đặc (`--ai-fg` nền, chữ `--ai-bg`, không dải gradient); chip bật = đen.
  - Ô nhập/select/ô phím tắt: nền trắng, viền `field-line` (≥ 3:1), focus = viền accent + quầng.
  - Công tắc: tắt = rãnh `surface-3` + viền `field-line` + núm `fg-muted`; bật = rãnh `success` + núm trắng. Cùng ngôn ngữ cho `.ai-toggle`, `.ai-seg`, `.ai-slider`, `.ai-chip` của hệ thiết kế (các trang tính năng dùng chúng).
  - Seg: rãnh `surface-3`, mục chọn trắng nổi; thanh trượt: phần chưa đầy đậm hơn nền, núm có viền; thanh cuộn nhìn thấy được trên nền trắng.
- Scheme tối: đầu trang dùng kính (`body.glass .pane-top`) từ 70 % → 6 % phủ + `backdrop-filter: blur` (hết dải đen riêng; màu trang không đổi).
- **Khung tìm kiếm (đạt bằng CSS, không cần đổi markup)**: `.sx-box` dùng đúng khuôn `.card-box` (cùng `border-radius`/`border`/`background`/bóng — test kiểm bằng so chuỗi), `width:100%`, đệm ngang `--ai-sp-4` bằng đệm hàng ⇒ icon thẳng cột với chữ của hàng, ô xóa thẳng cột với điều khiển bên phải; icon theo `--ai-text-scale`. Không còn dải nền riêng ở scheme sáng. Đầu trang dính có đệm (16 trên / 12 dưới) và **đường kẻ mảnh chỉ hiện khi đã cuộn** (`.pane-top::after`, opacity gắn `animation-timeline: scroll()`; trình duyệt chưa hỗ trợ thì đường kẻ luôn hiện).

## Đã chạy thật
- ✅ Chụp harness cô lập `scripts/visual/run.mjs --scenes settings --schemes dark,light` (vi dpr1: 23 trang × 2 scheme; en dpr1: 23 trang sáng; en dpr2: trang 01 và 04 sáng+tối), XEM bằng mắt từng nhóm trang (01, 02, 03, 04, 06, 09, 10, 12, 14, 17, 21 sáng; 01 tối). Ảnh trước/sau: `NOTES/img/ux-set-visual/`.
- ✅ Đo hình học qua CDP: `.sx-box` và `.card-box` cùng `left/right/width` (256 → 850,4 px = 594,4) ở 100 % và ở cỡ chữ 200 % (390,64 → 866,4 = 475,76); icon tìm kiếm trái = 272,8 = trái chữ của hàng trong thẻ.
- ✅ Cuộn: `::after` của đầu trang opacity 0 ở scrollTop 0, 1 ở scrollTop 260 (sáng và tối), ảnh chụp thấy đường kẻ.
- ✅ `npx vitest run tests/a11y tests/design-gates tests/design tests/settings-ui tests/island-css tests/permq tests/pair-ui tests/rails/ownership.test.ts tests/agents tests/integrate`: 46 file, 697 test đạt (trước khi thêm file mới); `tests/a11y` sau đó 6 file/67 test đạt (gồm `light-scheme.test.ts` 13 test mới). `npm run typecheck` sạch.
- Baseline màu cứng (`baseline-colors.json`) không đổi (không thêm màu cứng; `settings.css` vẫn 13).

## Giới hạn / lưu ý
- ⚠️ Ảnh chuẩn `docs/visual-baseline` KHÔNG cập nhật (luật gói). Cài đặt TỐI đã lệch ảnh chuẩn sẵn ở 19/23 trang trước khi tôi sửa (≈18–26 nghìn điểm ảnh, do các nhánh khác); sau khi sửa lệch thêm ≈46 nghìn điểm/trang vì ô tìm kiếm đổi khuôn (bo góc/nền) và đầu trang hết dải đen. Người tích hợp chạy `npm run visual:update` (hoặc `--only settings`) sau khi gộp các nhánh. Ảnh sáng chưa có ảnh chuẩn (`--schemes light` mặc định không chụp).
- ⚠️ Harness không tái tạo acrylic thật của Windows (CDP chụp bề mặt trang; nền html bị ép `#3a3d46`). Việc "hết ám xám" được bảo đảm bằng nền đặc ở scheme sáng nên không phụ thuộc acrylic; chưa thử bằng mắt trên cửa sổ thật có acrylic.
- Ô tìm kiếm dùng viền thẻ Group (≈ 1,2:1) thay vì `field-line` để khớp thẻ như yêu cầu; nhận diện bằng icon + placeholder (WCAG 1.4.11 không bắt buộc viền khi điều khiển nhận biết được bằng cách khác). Focus có vòng accent ≥ 3:1.
- `design/components.css` (không thuộc vùng) vẫn dùng token chưa chỉnh: Launcher/Onboarding ở scheme sáng được hưởng bảng token mới nhưng KHÔNG có các sửa riêng cho `.ai-toggle/.ai-seg/.ai-slider/.ai-chip` (chúng nằm trong `settings.css`, chỉ nạp ở Cài đặt) — xem yêu cầu bên dưới. Chưa chụp Launcher/Onboarding sáng.
- Trang "Công cụ" (03), "Live Activity" (04), "Sức khỏe" (21) có bố cục tiêu đề/đoạn mô tả không bọc trong Group: thuộc `ux-layout-pages`, không sửa ở đây.
- Thanh bên có `nav` cuộn lệch khi harness bấm mục thứ i (mục đầu bị che trong vài ảnh cũ): không còn ở ảnh mới; không phải lỗi CSS của vùng này.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. Chạy lại ảnh chuẩn Cài đặt tối (`node scripts/visual/run.mjs --update --scenes settings`) sau khi gộp mọi nhánh UX-A; cân nhắc thêm `light` vào ảnh chuẩn (`--schemes dark,light`).
2. Nếu muốn Launcher/Onboarding sáng cùng ngôn ngữ: chuyển 8 dòng `[data-scheme="light"] .ai-*` (khối "thành phần dùng chung design/components.css" trong `settings.css`) sang `design/components.css` (hoặc đổi `--ai-knob` thành token theo trạng thái). Không bắt buộc cho Cài đặt.
3. Markup khung tìm kiếm KHÔNG cần đổi. (Nếu `ux-set-frame` đổi cấu trúc `.pane-top`/`.sx-box`, giữ: `.pane > .pane-top` là phần tử dính trực tiếp trong `.pane`; `.sx-box` ngay trong `.pane-top-in`; `.sx-ic` là icon đầu; các selector đó là chỗ CSS bám vào; test `tests/a11y/light-scheme.test.ts` chỉ kiểm phần CSS.)
4. Kiểm bằng mắt một lần trên máy thật bật Liquid Glass ở scheme sáng (Cài đặt › Giao diện › Windows sáng) để xác nhận hết ám xám.
