# ui-media — di chuyển màn hình nhạc/điều khiển/kệ/hệ thống sang hệ thống thiết kế (M7)

Nhánh `feat/ui-media`. Vùng: MediaTab, `media-extras/**`, ControlsTab, `controls/**`, MirrorTab, SystemTab, ShelfTab, ToolsTab, PeekView, `ent/**`, Chips, UpdateNotice, `shelf.css`, CSS `ent/controls/peeks/media-extras/updates`. Không đổi hành vi; diện mạo giữ gần như cũ (xem "Thay đổi nhìn thấy được").

## Số đo trước / sau (6 file CSS của vùng, bỏ chú thích; đo bằng script, nhánh gốc `d48125b` so với nhánh này)
| Chỉ số | Trước | Sau |
| --- | --- | --- |
| `#hex` viết cứng | 138 | 0 |
| `rgb()/rgba()/hsl()` viết cứng | 55 | 0 |
| px viết cứng ở `gap/padding/margin/border-radius/font-size` | 329 | 0 |
| thời lượng `transition/animation` viết cứng (không tính vòng lặp calm 1,2 s và nhịp đồng hồ 1 s) | 22 | 0 |
| tham chiếu `var(--ai-*)` | 0 | 853 |

Test tĩnh `tests/ent-ui/ui-media.test.ts` giữ các số 0 này (mỗi file CSS một ca), kèm: không chuyển `width/height/left/top/margin/padding/all`, có nhánh giảm chuyển động, có `forced-colors`, vòng focus theo token.

## Đã làm (✅ = đã chạy thật; ⚠️ = chưa/không kiểm được)
1. ✅ **Token**: mọi màu/khoảng cách/bo góc/cỡ chữ/thời lượng/easing trong CSS vùng chuyển sang `var(--ai-*)` (cỡ chữ luôn nhân `--ai-text-scale`). Màu chủ đề của island (`--accent`, `--card`, `--bg` do `themes.ts` đặt) VẪN được tôn trọng: viết `var(--accent, var(--ai-accent))` thay vì hex dự phòng. Ánh xạ làm tròn: spacing 6→8, 10→12, 14→16; bo góc 12→14; chữ 12/12,5/13→13, 14→15; 1 px → 0, 2 px → `calc(var(--ai-sp-1) / 2)`. Màu cảnh báo/lỗi/thành công → `--ai-warning/danger/success`.
2. ✅ **Màu theo bìa + AA (việc dang dở của M5)**: `renderer/ent/contrast.ts` giờ gọi `core/art-contrast` (`contrastRatio`, `ensureContrast`, `relativeLuminance`) thay cho bản sao toán riêng; thẻ nhạc (`MediaCard`) và khung lời (`LyricsPanel`) lấy chữ/thanh/chip từ `artTheme()` (cache `useMemo`). Test: quét 72 sắc độ × 4 độ bão hòa, kiểm chéo bằng hàm của lõi: chữ ≥ 4,5, thanh ≥ 3, chữ trên thanh ≥ 4,5. Các dòng lời (đã hát/chưa hát/đang hát) đổi sang `--ai-fg-faint/--ai-fg-muted/--ai-fg` nên đều đạt AA (trước: trắng 26 % và 36 % ≈ 2:1).
3. ✅ **Thành phần design/**: `Button`, `IconButton`, `EmptyState`, `Skeleton`, `ErrorState` thay cho nút/khối viết tay ở LyricsPanel, ControlsTab (tải/lỗi/mô-đun tắt), MirrorTab, ShelfTab, ToolsTab, UpdateNotice, AudioMixer, StudyView, SystemTab (chờ số liệu). Nút giữ `.ctl` của thẻ nhạc (class do island.css/test dùng), nhưng có thêm `title` = `aria-label` (tooltip).
4. ✅ **Vùng bấm ≥ 44 px**: nút `ent-b*`, chip phiên/chủ đề, `summary`, `ctl-mute`, `ctl-go`, chip đầu ra, nút nhỏ Wi-Fi… giữ kích thước nhìn thấy 28 px, kéo vùng bấm bằng `::after`; thanh trượt âm lượng Điều khiển cao 44 px; `ctl-tile-more` rộng 44 px; nút thẻ nhạc `.ctl.sm` nâng 40 → 44 px; thanh trượt bộ trộn 44 px khi con trỏ "coarse" (chuột giữ 24 px để bộ trộn không phình thêm ~70 px).
5. ✅ **Phím**: thanh tua có mũi tên ±5 s, PageUp/Down ±30 s, Home/End, `aria-valuetext` "m:ss / m:ss"; Space phát/tạm dừng ở mọi chỗ trong thẻ nhạc trừ nút/ô nhập/`summary` (nút tự xử lý Space). Logic thuần `seekKeyStep()` (có test).
6. ✅ **Thanh tiến độ/âm lượng không đổi width**: thanh tua thẻ nhạc, chip tiến độ, HUD game, thanh CPU từng tiến trình (SystemTab) tô bằng `transform: scaleX` (CSS đè `width .5s/1s` của island.css bằng bộ chọn mạnh hơn). Nút kéo của thanh tua vẫn đặt bằng `left:%` (không có transition). `peek-bar` đã dùng scaleX từ trước.
7. ✅ **Ba trạng thái**: LyricsPanel (trống/tải/lỗi + cách sửa + Thử lại; nội dung "không có lời" là trạng thái trống), ControlsTab (khung xương, lỗi + cách sửa + Thử lại, mô-đun tắt là EmptyState, lỗi lệnh gần nhất hiện thành dòng cố định `role=alert` ngoài toast), SystemTab (khung xương thay "…"), ToolsTab (clipboard trống), AudioMixer/StudyView (khung xương + ErrorState), `MediaEmpty` (mới, xuất từ MediaTab) cho "Không có gì đang phát". Ô Wi-Fi/Bluetooth đang xử lý có dấu "…" + con trỏ chờ, không chỉ làm mờ.
8. ✅ **Giảm chuyển động / forced-colors / chữ 200 %**: mọi file CSS có nhánh `prefers-reduced-motion` và `html[data-motion="reduced"]`; khối `@media (forced-colors: active)` ở ent/controls/media-extras/peeks/updates/shelf (riêng dòng lời đang hát dùng `background-clip:text` nên ép về `Highlight`, không để chữ trong suốt). Chữ phóng to: tên/mô tả hàng danh sách tối đa 2 dòng (line-clamp), cột số của hàng âm lượng co theo nội dung, hàng nút kệ cho xuống dòng, tiêu đề peek tối đa 2 dòng.
9. ✅ **i18n vi + en** (namespace sẵn có): `controls` (`readFailedFix`, `moduleOffHint`, `usageHigh`), `ent` (`loadErrorFix`, `toolsClipEmpty`, `toolsClipEmptyHint`, `toolsSaveKey`), `media` (`errorFix`, `busyFix`). `ToolsTab` đã đưa phím tắt "Ctrl ↵" ra i18n; test chữ cứng `tests/ent-ui/i18n.test.ts` quét thêm `ToolsTab.tsx`.
10. ✅ `Chips.tsx` (`TONE`) và `SystemTab` (`TONE_C`) bỏ hex viết cứng trong TS. Ô đo CPU/RAM/Ổ đĩa ≥ 70 % có thêm biểu tượng cảnh báo + chữ cho trình đọc màn hình (trước chỉ đổi màu).

### Thay đổi nhìn thấy được (có chủ ý)
- Chữ trên nền nhấn: `.ctl-tile.on .ctl-tile-ic` và chip âm thanh đang chọn đổi từ trắng sang `--ai-fg-on-accent` (đen). Trắng trên mọi accent của `themes.ts` chỉ đạt 1,2–2,6:1; đen đạt 8–17:1.
- Spacing/bo góc làm tròn theo token (sai lệch ≤ 2 px). Cỡ chữ 12/12,5 px nay là 13 px, 11,5 px là 11 px.
- Tên/mô tả hàng danh sách Điều khiển cho tối đa 2 dòng thay vì cắt một dòng.
- Thanh trượt Điều khiển cao 44 px (rãnh vẫn 6 px): khối âm thanh cao hơn ~10 px.

## API mới
- `MediaCard` nhận thêm prop `onWheel?: WheelEventHandler<HTMLElement>`: chỉ chuyển tiếp vào `<section>`, KHÔNG tự xử lý cử chỉ (ui-input cài logic đổi âm lượng).
- `MediaEmpty` (MediaTab.tsx): trạng thái trống của khối nhạc.
- `seekKeyStep(key)` (ent/media-model.ts), `artTheme/ensureContrast/contrastRatio` (ent/contrast.ts, nay dựa trên lõi).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. `Home.tsx:110` (`{media && <MediaCard m={media} now={now} />}`): khi ui-input có handler cuộn chuột, truyền `onWheel={handler}`; khi không có `media` có thể dựng `<MediaEmpty />` (import từ `./MediaTab`) nếu muốn hiện "Không có gì đang phát" thay vì ẩn thẻ.
2. `themes.ts` (`themeVars`): đặt thêm `--ai-accent` (và `--ai-accent-hover`) cùng giá trị `--accent` khi áp chủ đề. CSS vùng này viết `var(--accent, var(--ai-accent))` để giữ chủ đề hiện tại; khi `--ai-accent` đã đi theo chủ đề thì có thể bỏ lớp dự phòng `--accent` ở mọi file.
3. `island.css` (ui-island) còn giữ phần liên quan thẻ của vùng này: `.seek-row .seek i { transition: width 1s linear }` (đã bị `styles/ent.css` đè bằng `transform`, nên xóa được), `.p-bar i { transition: width .5s }` (SystemTab đã đổi sang scaleX nên bỏ được), `.gtile .g-val` chuyển `stroke-dashoffset` (không phải transform/opacity: cần cách vẽ vòng khác), `.gtile.warm/.hot .gt-num` màu hex, `.media-card .ctl`/`.btn`/`.link`/`.icon-btn`/`.chip-btn`/`.card-head` (thẻ Công cụ, Hệ thống vẫn dùng lớp cũ chỗ ngoài các nút đã đổi sang `Button`).
4. `Settings.tsx` (ui-settings): `UpdateNotice` không còn bọc `.sc` quanh nút (nút giờ là `Button` của design); nếu `settings.css` có quy tắc `.sc button.pri` cho thẻ này thì bỏ. `settings-tabs/updates.tsx` còn dùng `.upd-skeleton` + chữ `platform.loading`: nên đổi sang `Skeleton`.
5. Chưa có thành phần menu "…" trong `design/`: mục "hành động phụ vào menu …" mới áp dụng ở thẻ nhạc (khối `<details>` "Lời bài hát/lệch lời/nguồn"). Nếu ui-design thêm `Menu`, dùng cho "Hiện trong thư mục", "Chia sẻ…", "Xóa kệ" ở ShelfTab và "Mở thư mục" ở ghi chú.
6. Đề xuất token (ui-design, không tự sửa tokens.css): `--ai-fs-label` (12 px, đang bị làm tròn lên 13 hoặc xuống 11), `--ai-sp-half` (2 px) và `--ai-sp-1_5` (6 px), `--ai-dur-loop` (1,2 s cho vòng lặp calm) và `--ai-dur-tick` (1 s nhịp đồng hồ), `--ai-ctl-visual` (28/32 px kích thước nhìn thấy của nút nhỏ), bộ độ phủ `--ai-tint-4/6/10` (nay viết `color-mix(in srgb, var(--ai-fg) N%, transparent)` rất nhiều lần), `--ai-warning-fg` cho chữ cảnh báo trên nền sáng.

## Giới hạn / chưa làm (⚠️)
- ⚠️ Chưa chạy app Electron thật và chưa chụp ảnh trước/sau: chỉ kiểm bằng test, `tsc` và `vite build` (đã build qua). Việc phóng chữ 200 %, forced-colors, vùng bấm `::after` chồng nhau giữa các hàng sát nhau (6–8 px) mới được suy luận từ CSS, chưa đo.
- ⚠️ Kích thước nút/ô vẫn là px (28/34/56/132…): chỉ màu, khoảng cách, bo góc, cỡ chữ, thời lượng được token hóa. `.ent-b` giữ `min-height: 28px` và `.ent-b-sq` `28px` vì `tests/ent-ui/css.test.ts` đòi.
- ⚠️ Mọi `outline` giờ dùng `--ai-focus` (không theo accent chủ đề) nên vòng focus có thể khác màu accent của chủ đề; đây là chủ ý (accent chủ đề không đảm bảo tương phản).
- ⚠️ `peeks.css` còn chứa kiểu của NotificationsTab (thuộc ui-inbox): mình chỉ chuyển token, không đổi markup của tab đó.
- ⚠️ `renderer/art.ts` (ngoài vùng) vẫn tự tính `accent/deep` bằng HSL; toán tương phản đã đi qua lõi nhưng `dominantColor`/`artTheme(pixels)` của lõi chưa được dùng để chọn màu chủ đạo. Nếu muốn thay hẳn, ui-island/ui-views sửa `art.ts` gọi `dominantColor()` của lõi (đổi hơi thuật toán chọn màu).
- ⚠️ Lời bài hát: `LyricsPanel` dùng `window.island.invoke("app:settings", "#peeks")` như cũ; đường dẫn trang Cài đặt không đổi.

## Đã chạy
- ✅ `npm run typecheck`
- ✅ `npx vitest run tests/ent-ui tests/media-pro tests/controls tests/peeks-media tests/ent tests/audio tests/game tests/release/update-notice.test.ts tests/shelf.test.ts tests/integrate tests/perf`
- ✅ `npx vite build` (ra thư mục tạm, không đụng `dist/`)
