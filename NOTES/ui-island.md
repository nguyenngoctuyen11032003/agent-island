# ui-island — lõi CSS của island (M7, nhánh `feat/ui-island`)

Vùng: `src/renderer/island.css`, `Pill.tsx`, `Home.tsx`, `Wave.tsx`, `Expanded.tsx` (khung/dock/nút), `live-motion.ts`, `tests/island-css/**`.
Mục tiêu: island.css dùng token `--ai-*`, diện mạo giống bản cũ, chuyển động chỉ transform/opacity, nút đủ trạng thái và vùng bấm 44 px, hỗ trợ giảm chuyển động / forced-colors / chữ 200 %.

## 1. Số liệu (island.css, không tính chú thích)

| | Trước | Sau |
| --- | --- | --- |
| Màu viết cứng trong quy tắc (`#hex`, `rgb()`, `rgba()`) | 332 chỗ (204 hex + 128 rgb/rgba, 146 giá trị khác nhau) | **0** trong quy tắc; 114 giá trị lẻ gom về MỘT bảng `--is-*` ở đầu file (xem mục 6) |
| Dùng token `--ai-*` | 0 | 257 chỗ (`--ai-surface-*`, `--ai-line`, `--ai-accent`, `--ai-sp-*`, `--ai-r-*`, `--ai-dur-*`, `--ai-font*`, `--ai-focus*`, `--ai-press-scale`, `--ai-hit`, `--ai-lh-tight`…) |
| `font-size` px cứng | 107 | 0 (đi qua thang `--is-fs-*` = cỡ × `--ai-text-scale`) |
| Biến cũ `--fg --mut --line --run --wait --done --stale` | giá trị hex | trỏ vào token, mã cũ và CSS tính năng chạy y như trước |
| Khoảng cách / bo góc | px cứng | đúng lưới token (4/8/12/16/20/24/32/40; 6/10/14/20/28/pill) → `var(--ai-sp-*)`, `var(--ai-r-*)`; giá trị ngoài lưới giữ nguyên (xem 6) |

Bảng `--is-*` giữ NGUYÊN giá trị cũ (không đổi diện mạo); mỗi mục là đề xuất token mới cho `tokens.css` (mục 6). Lớp phủ trắng/đen đặt tên theo độ đục: `--is-w07` = trắng 7 %, `--is-k35` = đen 35 %.

## 2. Đã làm

1. **Token hóa** bằng script (không sửa tay từng dòng) rồi kiểm từng dòng: bung ngược mọi `var(--is-*)`/`var(--ai-*)` về giá trị gốc và so với file cũ → 0 dòng lệch ngoài 5 giá trị "gần bằng" (mục 3).
2. **Chuyển động**: mọi `transition`/`animation` đổi `width|height|box-shadow|top|left|margin|filter` đã chuyển sang `transform`/`opacity` trừ danh sách ở mục 4. Press co `scale(var(--ai-press-scale))` = 0.96 (1 khi giảm chuyển động).
3. **Nút của khung island** (dock, `.icon-btn`, `.send-btn`, `.orb`, `.live-btn`, `.ctl`, `.ai-ib/.ai-tool/.ai-send`, `.chip-btn`, `.seg button`, `.hist-toggle`, `.pm-btn`, `.fh-go`):
   - Vùng bấm ≥ 44 px bằng lớp giả `::after` (`width/height: max(100%, var(--ai-hit))`), nút nhìn vẫn giữ cỡ cũ, bố cục không đổi. Đo thật qua CDP: lớp giả dock = 44×44, click cách mép nút 2,5 px vẫn bấm trúng nút.
   - Nơi nút sát nhau (dock ≥ 10 nút; `.icon-btn` thường; `.chip-btn`, `.seg button`, `.hist-toggle`, `.pm-btn`) vùng bấm chỉ mở rộng theo chiều dọc/đủ khe hở, không đè nút bên cạnh. Nút trong viên thuốc (cao 36 px) giới hạn `--hit-h: 36px`.
   - Trạng thái: rê, nhấn co 0,96, vô hiệu (`:disabled`, `aria-disabled`: mờ 45 %, con trỏ cấm), focus-visible một kiểu duy nhất `outline: 2px solid var(--ai-focus)` (trước đây lẫn `#6aa7ff`, `#7c8cff`, `var(--accent)`).
   - Nút chỉ icon: đều đã có `aria-label` + `title` (dock, quay lại, nút tới cửa sổ, nút nhạc trên viên thuốc). Thêm `title` cho nút "Quay lại"; viên thuốc có `aria-label` = "Agent Island: <hoạt động chính>" (trước chỉ "Agent Island" nên trình đọc màn hình không đọc được trạng thái).
   - **Dock = thanh công cụ (WAI-ARIA toolbar)**: `role="toolbar"`, roving tabindex (một điểm dừng Tab, ←/→/Home/End đổi nút, vòng tròn), `aria-pressed` cho nút tab và Ghim, `type="button"`. Đã thử bằng CDP: Tab dừng ở nút đang mở, ArrowRight/End/Home/ArrowLeft đúng. Nút hồ sơ (`ProfileBadge`, vùng ui-inbox) vẫn là một điểm dừng Tab riêng vì không phải `.dock-btn`.
   - **Chỉ hiện tab có nội dung/đã bật**: `Expanded.tsx` đã đúng sẵn, không đổi logic. Agent chỉ hiện khi có phiên không ẩn; Clipboard chỉ khi có mục; Kệ khi có tệp hoặc đang mở; các module khác theo `settings.modules`; tab của tính năng theo `x.show(snap)` (lỗi thì ẩn, không làm mất dock); thứ tự và tab ẩn theo Cài đặt › Tab. `dock-tabs.ts` chỉ liệt kê tab (không quyết định hiện/ẩn).
4. **forced-colors**: island có viền `CanvasText` (outline, không đổi kích thước), bỏ lớp kính/ánh sáng, mọi nút/thẻ/ô nhập có viền `ButtonText` (qua `:where()` để vòng focus `Highlight` luôn thắng), tab/nút đang chọn tô `Highlight`/`HighlightText`, thanh tiến độ tô `Highlight` trên nền `ButtonFace`, vòng SVG và chấm trạng thái dùng màu hệ thống, nút vô hiệu `GrayText`.
5. **Chữ 200 %**: mọi cỡ chữ nhân `--ai-text-scale`; viên thuốc đã có `ellipsis` (`.chip-text`, `max-width: 200px`); thêm `max-width/min-width/overflow` cho `.chip`, `.app-tag`, ellipsis cho `.vtitle`; huy hiệu số trên dock chỉ phóng tới 140 % để không che icon. `line-height` 1,15 → `var(--ai-lh-tight)` (1,2) ở vòng hạn mức/ô đo/giá trị tiến trình (dấu tiếng Việt chồng không bị cắt). Đã chụp ở 200 %: chữ to, dòng dài thành `…`, không tràn khung.
6. **Giảm chuyển động**: khối "Giảm chuyển động" cuối file, áp khi hệ điều hành bật `prefers-reduced-motion` (trừ khi `html[data-motion="full"]`), hoặc `html[data-motion="reduced"]`, hoặc `.stage.rm` (Cài đặt › Chuyển động = Giảm). Lò xo/trượt/phóng bỏ; transition chỉ còn `opacity/background-color/color/border-color` 120 ms (`--ai-dur-fast`) tuyến tính; hoạt ảnh lặp dừng ở khung cuối; nội dung tab mới hiện bằng fade 120 ms (`ai-fade-in`); `--ai-press-scale: 1`; hover phóng 1,04–1,06 bỏ. `live-motion.ts`: thêm `motionReduced()` (thuần, có test) và `useLiveMotion` nhận cả `html[data-motion]` + `.stage.rm`, theo dõi thay đổi `data-motion` bằng MutationObserver.
7. **Dedupe** `.btn`, `.chip`, `.icon-btn`: chỉ xóa các khai báo đã bị quy tắc CÙNG độ ưu tiên đứng sau ghi đè (không dời vị trí quy tắc nào nên thứ tự cascade không đổi). Gỡ ~12 dòng chết (`.btn` 5 chỗ, `.btn.primary/.allow/.deny` nền chết, `.icon-btn.round` 28 px bị 32 px đè, `.chip` nền chết, `transition` của `.btn` bị khối "cảm giác tốc độ" đè, `backdrop-filter` của `.dock` bị `backdrop-filter: none` đè). `tests/integrate/cross-check.test.ts` chạy lại: xanh.
8. **Sửa va chạm tên với design** (lỗi có sẵn từ #100): `.ai-state` của island (dòng trạng thái chữ thuần của Trợ lý/LiveView) trùng `.ai-state` của EmptyState (`components.css`: flex cột, padding 24/16) → thêm `.ai-state:not(:has(*))` trả về `display:block; padding:0`. Xóa `.ai-toggle` thừa của island (không TSX nào dùng; trùng `Toggle` của design).

## 3. Khác biệt có chủ ý so với bản cũ (còn lại: giống hệt)

| Chỗ | Trước | Sau | Lý do |
| --- | --- | --- | --- |
| `--mut` (chữ phụ, chế độ không kính) | `#9a9aa4` | `--ai-fg-muted` `#a6a6b0` | yêu cầu nối biến cũ vào token; tương phản cao hơn. Chế độ kính (`.stage.glass`, mặc định) ghi đè `--mut` bằng color-mix nên KHÔNG đổi. Cùng với `.eb small` |
| Đỏ cảnh báo `#ff6a6a` (5 chỗ + Pill/Home) | `#ff6a6a` | `--ai-danger` `#ff6961` | cùng ngữ nghĩa, lệch ≤ 9/255 |
| Chấm `idle` `#8a8a93` | | `--ai-fg-faint` `#8a8a94` | lệch 1/255 |
| Nhấn co | .88–.95 tuỳ nút | 0,96 (token) | Prompt 11.4 |
| Vòng focus | `#6aa7ff`/`#7c8cff`/`--accent` | `--ai-focus` 2 px | một kiểu duy nhất |
| `.btn.primary:hover` | `filter: brightness(1.05)` | gradient sáng tương đương `--m-gloss-hover` | không animate filter |
| `.private .sens` | blur chuyển 0,2 s | đổi blur tức thì | không animate filter |
| `cover-in` | có `blur(6px)` | chỉ opacity + scale | không animate filter |
| `.input:focus`, `.ai-compose` | vòng box-shadow mờ dần | `.input` hiện vòng ngay; `.ai-compose` vòng bằng lớp giả đổi opacity | không animate box-shadow |
| `.seek.scrub` hover | cao 6 → 8 px (đẩy bố cục 2 px) | `scaleY(1,3334)` (không đẩy bố cục) | chỉ transform |
| Vòng mức âm `.orb.listening`, `.ai-tool.on` | `box-shadow` spread theo `--lvl` | lớp giả `::before` phóng bằng `transform: scale` | chỉ transform; viền 1 px của `.orb` bị phủ 28 % màu nhấn (không thấy được) |
| `line-height` vòng hạn mức/ô đo | 1,15 | 1,2 | dấu tiếng Việt |
| `.ai-state` của Trợ lý | bị padding 24/16 của design | như trước M7 | sửa va chạm tên |
| `Expanded.tsx` dock | `<nav>` | `<div role="toolbar">` | roving tabindex |

## 4. Chuyển động CHƯA đổi được (kèm lý do)

| Chỗ | Đang animate | Vì sao chưa đổi | Cách gỡ |
| --- | --- | --- | --- |
| `.island` (App.tsx: `motion.div animate={{ width, height, borderRadius }}`) | width/height/border-radius bằng lò xo | nằm trong `App.tsx` (người tích hợp); island.css chỉ có `will-change: width, height` | FLIP/`scale` có bù trừ (mục 7.3). Hiện đổi cỡ cửa sổ thật mỗi khung hình |
| `.m-bar i` (SystemTab), `.p-bar i` (SystemTab), `.seek i` (MediaTab) | `width` (đặt nội tuyến trong TSX) | TSX thuộc vùng ui-media | đặt `style={{ transform: \`scaleX(${pct})\`, transformOrigin: "left" }}` và đổi `transition` sang `transform`; test CSS đang cho phép đúng 3 selector này, gỡ khỏi `ALLOWED` khi xong |
| `.ring-fg` (Home timer, UsageRings), `.g-val` (SystemTab, gauge) | `stroke-dashoffset` | tiến độ cung tròn bằng thuộc tính SVG; chuyển sang transform cần đổi cấu trúc SVG (mặt nạ conic) | để nguyên (không phải width/height/box-shadow…) |
| `@keyframes glow-flow` (`.glow-field`) | `background-position` | dải gradient chạy trên một lớp giả duy nhất; chỉ chạy khi gõ/bận | thay bằng 2 lớp xoay/translate nếu đo thấy tốn |
| `@keyframes scroll-fade` | `--fade-top/--fade-bot` (mặt nạ) | scroll-driven animation, không tốn khung khi đứng yên | giữ |
| `.toast`, `.stage.glass` | `backdrop-filter` tĩnh | không animate; bỏ sẽ đổi diện mạo (nền mờ thẻ nổi) | giữ |
| `.glow-field::before` | `filter: blur(12px)` tĩnh | không animate (chỉ opacity) | giữ |
| `.ai-orb span` `transition: transform` ✓ | — | đã đúng | — |

## 5. Kiểm chứng

- ✅ `npx vitest run tests/island-css tests/power/live-motion.test.ts tests/integrate tests/rails tests/perf`: 137 test xanh (gồm `cross-check`, `calm-animations`, 13 test mới của `tests/island-css`: không màu cứng, mọi biến có định nghĩa, không `transition`/`@keyframes` ngoài `transform/opacity` trừ danh sách, press-scale, focus, vùng bấm 44, forced-colors, giảm chuyển động, `motionReduced`).
- ✅ `npm run typecheck` sạch.
- ✅ Token hóa không đổi diện mạo: bung ngược từng dòng = bản cũ (0 dòng lệch ngoài 5 giá trị gần bằng ở mục 3).
- ✅ Chạy thật trên Electron cô lập (`AGENT_ISLAND_HOME` + `--user-data-dir` tạm, cổng riêng, CDP, thoát bằng `Browser.close`), phiên giả bằng `agent-island simulate`; so trước/sau ở 11 trạng thái (pill rỗng, đang chạy, chờ quyền, xong, trang chủ, 6 tab):
  - So style tính toán toàn cây DOM: chỉ khác ở đúng các mục bảng 3 (transition bớt `box-shadow`, `position: relative` cho nút có vùng bấm, `overflow/text-overflow` của chip, `line-height`), không khác màu/cỡ/khoảng cách.
  - So điểm ảnh: tab Tập trung/Ghi chú nhanh lệch ≤ 17/255 ở ~400 điểm (tiêu đề + icon dock, khử răng cưa); các tab động (Hệ thống, Hộp thư, Agent) lệch bằng mức nhiễu của hai lần chụp CÙNG bản cũ.
  - Ảnh: `scratchpad/before`, `before-b` (lần chụp lại bản cũ để đo nhiễu), `after3`; 200 %: `before-scale2` / `after-scale2`; tương phản cao (giả lập CDP `forced-colors: active`): `before-forced` / `after-forced`; giảm chuyển động: `after-reduced` (thư mục `C:\Users\TUYEN\AppData\Local\Temp\claude\s\268297219117\scratchpad\`).
- ✅ Dock bằng bàn phím + chuột thật (CDP `Input.dispatchKeyEvent/MouseEvent`): roving tabindex, ←/→/Home/End, vùng bấm 44×44.
- ⚠️ Chưa thử trên Windows thật ở chế độ tương phản cao (chỉ giả lập `forced-colors` của Chromium: màu `Highlight` trong giả lập là xanh lơ, trên máy thật theo giao diện người dùng chọn) và chưa thử Narrator.
- ⚠️ Trạng thái rê/nhấn/vô hiệu của từng nút không chụp được hàng loạt (không có chuột thật); đã kiểm bằng đọc CSS + test tĩnh. Hover của `.btn.primary` dùng gradient tương đương `brightness(1.05)`, chưa so điểm ảnh.
- ⚠️ `.vtitle` có `overflow: hidden` (để rút gọn) nên khử răng cưa tiêu đề lệch ≤ 17/255.

## 6. Đề xuất token mới cho `tokens.css` (không sửa tokens.css; island giữ giá trị cũ trong bảng `--is-*`)

| Nhóm | Hiện ở island | Đề xuất |
| --- | --- | --- |
| Lớp phủ kính | `--is-w04…--is-w92`, `--is-white` | `--ai-glass-1…8` (trắng 4–16 %), `--ai-glass-hi` (92 %) |
| Bóng/đen mờ | `--is-k10…--is-k55` | `--ai-shade-1…6` |
| Chữ trên nền nhấn/sáng | `--is-on-accent #04111f`, `--is-on-light #0b0b10`, `--is-on-light-2 #0b0b0e` | `--ai-fg-on-accent-dark`, `--ai-fg-on-light` |
| Đỏ phụ | `--is-c-ff5d5d` (huy hiệu số, bước lỗi, ô đo nóng), `ff8a8a`, `ff9a9a`, `ff5a5a`, `ff5d6c`, `ff7a7a` | `--ai-danger-strong`, `--ai-danger-fg` (hợp nhất ff8a8a/ff9a9a) |
| Nền thẻ island | `--card #131318`, `--is-c-0e0e12` (ô nhập), `111115` (khối lệnh/diff), `1b1b20` | `--ai-surface-0` (island) |
| Nhấn phụ | `--accent2 #7b8cff`, `--is-c-7b5bf0`, `c084fc` (dải gradient) | `--ai-accent-2`, `--ai-accent-3` |
| Gloss nút | `--m-gloss`, `--m-gloss-hover` (gradient trắng) | `--ai-gloss`, `--ai-gloss-hover` |
| Cỡ chữ | 10, 10,5, 11,5, 12, 12,5, 13,5, 14, 14,5, 15,5, 16, 17 (+ 26/28/34/40/44 hiển thị) | thêm `--ai-fs-2xs 10.5`, `--ai-fs-sm 12`, `--ai-fs-lead 16`; còn lại gộp về 11/13/15/18/24 khi chốt thiết kế |
| Bo góc ngoài thang | 8, 12, 16, 18, 22, 24, 26 (≈ 60 chỗ) | `--ai-r-2xs 8`, `--ai-r-sm2 12`, `--ai-r-card 22`, `--ai-r-dock 26` |
| Easing | `--ease-out cubic-bezier(.2,.8,.2,1)` (island) khác `--ai-ease-out (.22,1,.36,1)` | thống nhất một đường cong |
| Thời lượng | `.15s .18s .14s .16s .2s .4s` rải rác | `--ai-dur-fast/base` (120/220): gộp dần |
| Màu lẻ khác | `--is-c-*` (≈ 60 giá trị: xanh/đỏ nút Cho phép/Từ chối `34c77b 1f8a52 e2585a a5303a`, nút Live `d3e8fb bfdcf8 1b2733`, diff `9be8b6 ffa3a3`…) | quyết khi ui-design chốt bảng màu ngữ nghĩa |

## 7. YÊU CẦU CHO NGƯỜI TÍCH HỢP

### 7.1 `App.tsx`: đưa cài đặt vào token (island.css/tokens.css đã sẵn sàng đọc)

```tsx
// Cỡ chữ (Cài đặt › Giao diện, 100–200 %) và chuyển động theo html[data-motion]; token và island.css đều đọc hai thứ này.
useEffect(() => {
  const r = document.documentElement;
  r.dataset.motion = snap?.settings.motion ?? "system";                         // "system" | "reduced" | "full"
  const ui = snap?.settings.features.ui as { textScale?: number } | undefined;   // fragment `ui` (m7-types UiSettings)
  r.style.setProperty("--ai-text-scale", String(Math.min(200, Math.max(100, ui?.textScale ?? 100)) / 100));
}, [snap?.settings.motion, snap?.settings.features]);
```

Cho phép đặt `--ai-text-scale` ở `:root` hoặc `.stage` (thang `--is-fs-*` khai báo ở cả hai). Lớp `.stage.rm` vẫn giữ như cũ (đã được island.css dùng).

### 7.2 `App.tsx`: giảm chuyển động = fade 120 ms (Prompt 11.2)

Hiện `reduce ? { duration: 0 }` cho cả lò xo lẫn fade nên nội dung đổi tức thì. Đề xuất:

```tsx
const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 560, damping: 40, mass: 0.9 };   // đổi cỡ: tức thì
const fade = reduce ? { duration: 0.12, ease: "linear" as const } : { duration: 0.14, ease: [0.2, 0.8, 0.2, 1] as [number, number, number, number] };
```

### 7.3 `App.tsx`: bỏ animate `width`/`height`/`borderRadius` của `.island` (Prompt 11.2)

Hiện `animate={{ width: size.w, height: size.h, borderRadius: br }}` buộc trình duyệt dàn trang + vẽ lại mỗi khung hình (island vẽ bằng phần mềm). Hướng làm, không đổi hành vi: đặt kích thước cuối ngay (`style={{ width: size.w, height: size.h }}`), rồi FLIP:
1. Trước khi đổi, giữ `prev = boxRef.current.getBoundingClientRect()`; sau khi đổi (useLayoutEffect) tính `sx = prev.width / size.w`, `sy = prev.height / size.h`.
2. `animate(el, { scaleX: [sx, 1], scaleY: [sy, 1] }, spring)` với `transform-origin: top center`.
3. Bù cho nội dung: `.content` giữ bề rộng cố định (đã có `contentBox`), phóng ngược `scale(1/sx, 1/sy)` cho `.content` cùng lò xo; bo góc dùng 4 lớp giả hoặc `clip-path: inset(... round r)` cập nhật một lần (không mỗi khung).
4. Cửa sổ Electron: giữ cách đổi cỡ cửa sổ thật một lần (đã làm ở `island:expanded`).
Cần đo CPU bằng `npm run perf` trước/sau. Đây là việc lớn, tách PR riêng.

### 7.4 `.ai-*` va chạm tên giữa island và design
`components.css` (design) và `island.css` cùng dùng tiền tố `ai-`: `.ai-toggle` (đã gỡ phía island), `.ai-state` (đã vá bằng `:not(:has(*))`). Khi ui-assistant/ui-design chốt, nên đổi tên phía island (`ai-state` → `aix-state`…); `tests/integrate/cross-check.test.ts` chỉ chặn va chạm với `styles/*.css`, không bắt được va chạm `design` ↔ `island.css`.

### 7.5 Thanh tiến độ (vùng ui-media)
`MediaTab.tsx` (`.seek i`) và `SystemTab.tsx` (`.m-bar i`, `.p-bar i`): đổi `style={{ width: pct }}` thành `transform: scaleX(pct)` + `transform-origin: left`, đổi `transition` trong CSS tính năng sang `transform`; rồi xóa 3 selector khỏi `ALLOWED` trong `tests/island-css/island-css.test.ts`.

### 7.6 Dock: nút hồ sơ và `Dock` literal
- `ProfileBadge` (vùng ui-inbox/profiles) trong dock nên có lớp `dock-btn` (hoặc nhận `data-dock-id`) để vào roving tabindex và vùng bấm 44 px; hiện nó là điểm dừng Tab riêng.
- `aria-label="Dock"` của thanh công cụ còn viết cứng: cần khóa i18n (vd `dock`) trong `i18n.ts`.

### 7.7 Chips (vùng khác)
`.chip` là `inline-flex` nên `text-overflow: ellipsis` không áp lên chữ con ẩn danh; chip dài hiện bị cắt (không tràn). Muốn có `…` cần bọc chữ trong `<span className="chip-text">` (lớp này đã có ellipsis).

## 8. Cách chạy lại phần chụp ảnh
Script chụp (`shoot.mjs`: spawn Electron + CDP, `agent-island simulate`, `Page.captureScreenshot`, dump style tính toán, so điểm ảnh) nằm ở thư mục tạm của phiên, không đưa vào repo (`scripts/visual/**` thuộc ui-gates). Tham số: `--scale 2` (chữ 200 %), `--forced` (forced-colors), `--reduced` (prefers-reduced-motion).
