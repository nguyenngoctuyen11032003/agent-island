# ui-inbox — Hộp thư, Lịch, Hôm nay, Thông báo, Hồ sơ sang hệ thống thiết kế (M7)

Nhánh `feat/ui-inbox`. Vùng: `InboxTab.tsx`, `inbox/**`, `CalendarTab.tsx`, `calendar/**`, `TodayTab.tsx` (+ `today/**`, thư mục đi kèm TodayTab/today.css), `NotificationsTab.tsx`, `profiles/**`, CSS `inbox/calendar/calendar-m3/today/profiles`. Không đổi hành vi; chỉ đổi lớp trình bày, thành phần dùng chung, trạng thái, truy cập.

## Đã làm
1. **Token**: toàn bộ CSS của 5 file chuyển sang `var(--ai-*)`. Màu ngữ nghĩa cố định: đỏ `--ai-danger` = rất khẩn/lỗi, cam `--ai-warning` = khẩn/cảnh báo/trùng giờ/offline, xanh dương `--ai-accent` = VIP/đang chọn/hành động chính, xanh lá `--ai-success` = đã xử lý/đang diễn ra. Mọi mức đều kèm chữ ("Khẩn", "Rất khẩn", "VIP", "Trùng giờ", "Đang diễn ra") hoặc icon. Màu từng lịch (`--cal-c`) là dữ liệu người dùng, chỉ trang trí kèm tên.
2. **Thành phần dùng chung** (`design/`): `Button`, `IconButton`, `Skeleton`, `EmptyState`, `ErrorState` thay cho `.btn`/`.icon-btn`/spinner `fx-spin` trong Hộp thư, Lịch, Hôm nay, Thông báo, popover Hồ sơ, `MissedCards`, `TzBanner`, `AfterMeetingHint`, `PrepareCardView`, `ReminderNotice`, `SnoozeMenu`, `EventRow`. Nút chỉ icon luôn có `aria-label` + tooltip (`IconButton`); vùng bấm ≥ 44 px (nút 28 px của hồ sơ/chip giữ hình dáng gọn nhưng thêm `::after` đủ 44 px).
3. **`MoreMenu`** mới tại `src/renderer/inbox/MoreMenu.tsx` (design/ chưa có): menu "…" cho hành động phụ, có ↑/↓/Home/End/Esc, tự lật lên khi tràn đáy, trả focus. Dùng ở: thanh hành động Hộp thư (Hoãn 1 giờ, Vì sao tôi thấy điều này), thẻ "Bạn đã bỏ lỡ" (Hoãn 1 giờ), `NowCard` (Bỏ qua, Tôi không họp), dòng Thông báo (Nhắc lại sau 15 phút, Mở khi đã có nút Chép mã).
4. **Mỗi màn hình một hành động chính**: Hộp thư = "Mở"/"Trả lời" (cạnh "Đã xử lý" phím E); Lịch/Hôm nay = "Tham gia"; Thông báo = "Chép mã" (hoặc "Mở"). Nút phụ là `secondary`, phần còn lại vào "…".
5. **Ba trạng thái** mọi màn hình: trống (Hộp thư: "Chưa có tin" + hành động "Bật đọc thông báo" mở Cài đặt `#notify`), đang tải (`Skeleton`), lỗi (`ErrorState`: nói rõ + cách sửa + Thử lại; nguồn hỏng vẫn qua dải Source Health có nút "Sửa ngay").
6. **Thẻ tối đa 2 dòng**: hàng Hộp thư 3 → 2 dòng (meta; tiêu đề · xem trước cùng dòng), `ROW_HEIGHT` 68 → 56; thẻ Thông báo: tiêu đề + nội dung 1 dòng. Không cuộn trong cuộn (danh sách ảo hóa là cuộn duy nhất của tab Hộp thư).
7. **Phóng chữ 200%**: mọi cỡ chữ `calc(var(--ai-fs-*) * var(--ai-text-scale))`; chữ dài `overflow-wrap: anywhere`; không chiều cao cố định cho khối có chữ. Riêng danh sách ảo hóa (cần chiều cao hàng cố định) `InboxTab` đọc `--ai-text-scale` đã tính và nhân `ROW_HEIGHT` (hàm `rowHeightFor`, kẹp 1–2).
8. **Chuyển động**: chỉ animate transform/opacity/màu bằng token thời lượng; nhánh `prefers-reduced-motion`, `html[data-motion="reduced"]`, lớp `.rm` cũ, và `forced-colors` (viền `CanvasText`, `Highlight` cho mục chọn, `forced-color-adjust` cho chấm/huy hiệu).
9. **Bàn phím**: Hộp thư giữ J/K/↑/↓/E/H/Enter (nay không bắt phím chữ khi focus ở trong menu/hộp thoại); Lịch và Thông báo thêm ↑/↓/Home/End giữa các dòng (`navigateFocus`), Esc đóng chi tiết sự kiện; `MoreMenu`/`SnoozeChoices` đủ phím mũi tên + Esc.
10. **IME**: ô tìm Hộp thư không lọc khi `isComposing` / giữa `compositionstart..end`, lọc khi `compositionend`; Esc/↓ của bộ gõ không bị nuốt.
11. **aria-live**: Hộp thư báo "N tin chưa đọc" (polite, đổi chữ mới đọc), Thông báo báo "N thông báo trong danh sách"; thẻ nổi bật của Lịch đã có sẵn `aria-live="polite"`.
12. **i18n** (vi+en, namespace sẵn có): inbox `errorFix`, `emptyAction`, `emptySearchHint`, `selectedActions` (+ đổi câu `empty`/`emptyHint` theo yêu cầu "Chưa có tin. Bật đọc thông báo Windows"); calendar `errorFix`, `moreActions`; notifications `loading`, `moreActions`, `countLive`.
13. **Test** (tests/inbox-ui, calendar-ui, profiles-ui): sửa kỳ vọng cho menu "…"; thêm `rowHeightFor`, `MoreMenu`, `listNavTarget`, và `tests/inbox-ui/css-tokens.test.ts` (5 file CSS: không #hex/rgb()/hsl(), không font-size px, không thời lượng cứng, không transition all/box-shadow/width…, không animation vô hạn, có reduced-motion + forced-colors); `profiles-ui/css.test.ts` nhận `var(--ai-focus-width)` và kiểm `::after` 44 px.

## Số đo trước/sau (5 file CSS, bỏ chú thích; trước = commit d48125b)
| Chỉ số | Trước | Sau |
| --- | --- | --- |
| màu `#hex` | 113 | 0 |
| `rgb()/rgba()` | 74 | 0 |
| `font-size` bằng px | 115 | 0 |
| thời lượng cứng (ms/s trong transition/animation) | 19 | 0 |
| tham chiếu biến cũ (`--fg/--mut/--accent/--card/--done/--line2…`) | 115 | 0 |
| tham chiếu `var(--ai-*)` | 0 | 1081 |
| dòng CSS | 609 | 667 (thêm khối Thông báo, MoreMenu, reduced-motion/forced-colors) |
| dòng 3 → 2 trong hàng Hộp thư / `ROW_HEIGHT` | 3 dòng / 68 px | 2 dòng / 56 px (×hệ số chữ) |
| vùng bấm nút lọc, ô tìm, "Đã xử lý", hoãn, join | 28–34 px | ≥ 44 px |

## Đã chạy thật
- ✅ `npx vitest run tests/inbox-ui tests/calendar-ui tests/profiles-ui`: 17 file, 271 test xanh.
- ✅ `npm run typecheck` sạch.
- ✅ `npx vitest run tests/integrate/cross-check.test.ts` xanh (không trùng lớp CSS lõi).
- ✅ `esbuild` phân tích cú pháp 5 file CSS không cảnh báo.
- ⚠️ Chưa chạy Electron thật / chưa chụp ảnh so sánh diện mạo (agent chạy song song, không dựng app). Các test render dùng `renderToStaticMarkup` nên không kiểm tương tác (mở menu, IME, focus).
- ⚠️ `NotificationsTab` chưa có test render (cần `snap` + IPC `notif`); đã qua typecheck.

## Giới hạn
- Phần Cài đặt (TSX trong `calendar/settings/**`, `profiles/settings/**`) chỉ đổi CSS sang token; markup còn dùng `settings-ui` (`Row`, `Toggle`, `ConfirmButton`) và lớp `.prf-b`, `.cal-s-*` vì thuộc khung Cài đặt của ui-settings.
- Khối `.ntf-*` nền (màu cứng) vẫn nằm trong `styles/peeks.css` (vùng ui-media); em chỉ ghi đè phần bố cục mới ở cuối `styles/inbox.css` ("Tab Thông báo"). Khi ui-media token hóa peeks.css nên xóa phần trùng.
- `.inb-scroll` giữ `height: clamp(180px, calc(var(--tall-h,468px) - 250px), 460px)` vì danh sách ảo hóa cần khung cuộn có chiều cao; ở chữ 200% phần đầu tab (tìm, lọc, Source Health) chiếm nhiều chỗ hơn nên vùng danh sách hẹp lại.
- Màu nhấn theo giao diện người dùng chọn (`themes.ts` → `--accent`) KHÔNG còn ảnh hưởng 5 màn hình này cho tới khi người tích hợp nối (xem yêu cầu 1).

## Đề xuất token (không sửa tokens.css)
- `--ai-fs-small: 12px` (giữa caption 11 và body 13; hiện làm tròn 12 → 11 hoặc 13).
- `--ai-fill-1/2` kiểu "lớp phủ trắng mờ" cho nền thẻ trên island thay vì phải dùng `--ai-surface-1/2` đặc.
- `--ai-info-soft`, `--ai-hit-sm: 32px`, `--ai-ring-inset`.
- Mức khẩn: token riêng `--ai-priority-critical/urgent/vip/done` (hiện ánh xạ vào danger/warning/accent/success).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Cầu nối giao diện (quan trọng)**: `themes.ts › themeVars()` chỉ đặt `--accent/--accent2/--bg/--card`. Thêm vào cùng object để màu nhấn theo giao diện lại có hiệu lực ở mọi màn hình đã chuyển token:
   ```ts
   ["--ai-accent" as string]: t.accent, ["--ai-accent-hover" as string]: t.accent,
   ["--ai-accent-soft" as string]: `color-mix(in srgb, ${t.accent} 16%, transparent)`,
   ["--ai-bg" as string]: t.bg, ["--ai-surface-1" as string]: t.card,
   ```
2. **Hệ số chữ**: đặt `--ai-text-scale` (số, 1–2) trên phần tử gốc chứa tab (`.stage`/`:root`) khi người dùng đổi cỡ chữ; `InboxTab` đọc computed value để nhân chiều cao hàng.
3. **Icon "more"** (ba chấm) chưa có trong `icons.tsx › PATHS`; `MoreMenu` đang tự vẽ SVG. Nếu ui-design thêm `MoreMenu` vào `design/`, thay `import { MoreMenu } from "./inbox/MoreMenu"` ở `InboxTab.tsx`, `inbox/MissedCard.tsx`, `calendar/NowCard.tsx`, `NotificationsTab.tsx` (cùng props `label/items/placement/align`; `MoreMenuItem` = `{ id, label, icon?, shortcut?, tone?, disabled?, onSelect }`) rồi xóa file và khối `.inb-mm-*` trong `inbox.css`.
4. `NotificationsTab`: chuỗi mới `notifications.loading/moreActions/countLive` đã thêm vào `i18n/notifications.ts`; không cần đăng ký namespace mới.
5. `InboxTab` mở `app:settings` với `#notify` từ nút "Bật đọc thông báo" ở trạng thái trống (cùng kênh `NotificationsTab` đã dùng). Nếu mục Cài đặt đổi neo, sửa `openNotifySettings` trong `InboxTab.tsx`.
6. Nếu ui-gates có ảnh chụp cơ sở của Hộp thư/Lịch/Hôm nay/Thông báo, cần chụp lại: hàng Hộp thư nay 2 dòng, nút nay cao 44 px, thanh hành động có menu "…".
7. Cross-check chưa phát hiện trùng lớp; lớp mới dùng tiền tố `inb-mm-*` (menu), `cal-ic`, `inb-ic` — không trùng CSS lõi.
