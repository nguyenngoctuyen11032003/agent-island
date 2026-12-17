# ui-agents — chuyển các màn hình Agent sang hệ thống thiết kế (M7)

Nhánh `feat/ui-agents`. Vùng: AgentsTab, Notice, Timeline, UsageRings, `permq/**`, `perm/**`, `adapters/**`, `remote/**`, `agents/**`, CSS `agentx/perm/permq/adapters/remote`.
Không đổi hành vi; diện mạo giữ tinh thần island đặc tối (mọi giá trị nay lấy từ `src/renderer/design/tokens.css`, nên trang Cài đặt sáng/tối theo `[data-scheme]` tự đúng).

## Đã làm
1. **CSS → token.** 5 tệp CSS viết lại: không còn `#hex`/`rgb()`/`rgba()`, không còn `font-size` bằng px (luôn `calc(var(--ai-fs-*) * var(--ai-text-scale))` nên phóng chữ 200% có tác dụng), khoảng cách/bo góc/thời lượng/easing/viền/focus đều `var(--ai-*)`. Màu nhấn người dùng chọn (`--accent`) trong island vẫn được tôn trọng: `--ax-acc: var(--accent, var(--ai-accent))`. Biến cục bộ `--pq-*` và `--adp-*` giữ lại nhưng chỉ là **bí danh** của token.
2. **Thành phần design/.** `Skeleton` (đang tải), `ErrorState` (lỗi: tiêu đề + cách sửa + Thử lại), `EmptyState` (trống: câu ngắn + gợi ý) cho: quy tắc, nhật ký quyết định, bộ điều hợp agent, môi trường từ xa, tab Agent khi chưa có phiên. `Toggle` thay công tắc tự vẽ `.adp-sw` (đã xóa). Icon thật (`Icon`) thay ký tự `⚠`, `‹ ›`, `×`, `↗`.
3. **Bàn phím / aria.** Mọi nút nhỏ có vùng bấm 44 px bằng `::after` (nút nhìn 32 px, token `--ai-sp-8`); vòng focus `--ai-focus-width/--ai-focus-offset` ở mọi điều khiển; hàng "Lịch sử" trong tab Agent nay có `tabIndex=0` + Enter/Space (trước đây chỉ chuột). Ô "câu trả lời khác" của AskUserQuestion có `aria-label`.
4. **Chuyển động.** Chỉ còn `transition` màu nền ngắn + `transform` (nhấn co `--ai-press-scale`); không `@keyframes`, không `infinite`. Nhánh `prefers-reduced-motion` VÀ `html[data-motion="reduced"]` ở cả 5 tệp.
5. **forced-colors.** Mọi khối trạng thái có viền `CanvasText`; trạng thái "đang bật/đang chờ xác nhận/đã thu hồi" có dấu hiệu ngoài màu (gạch chân/gạch ngang). Trạng thái luôn kèm chữ hoặc icon (`pq-danger` có icon cảnh báo + viền; `ax-sum-badge` có icon + chữ).
6. **i18n.** Thêm khóa vi+en: `agentx.agentPick`, `agentx.openLink` (trước viết cứng `"agent"`, `"open"`), `perm.loadErrorFix/loadingAria/rulesEmptyTitle/rulesEmptyHint/logEmptyTitle/logEmptyHint`, `adapters.loadErrorFix`, `remote.loadErrorFix/envsEmptyHint`. `line-height` luôn ≥ 1.2 (token `--ai-lh-tight/body`), không đặt chiều cao cố định cho khối chữ (test quét).
7. **Test.** Mới: `tests/agents/css-tokens.ts` (đọc `tokens.css`, giải `var(--x)`, trộn màu alpha lên nền, kiểm tương phản **cả scheme tối và sáng**) và `tests/agents/ui-agents-css.test.ts` (quét 5 CSS: không màu/cỡ chữ cứng, không transition cấm, có reduced-motion + forced-colors, line-height). Sửa test cũ chỉ ở chỗ đọc hex/`28px` cứng (nay đọc token) và chỗ chờ chữ "Đang tải" (nay là `aria-label` của Skeleton).

## Số đo trước → sau (5 tệp CSS của vùng)
| | trước | sau |
| --- | --- | --- |
| màu viết cứng (`#hex`/`rgb(a)`) — lần xuất hiện | 186 (agentx 61, perm 57, adapters 19, remote 33, permq 16) | **0** |
| dòng CSS có màu cứng | 125 | **0** |
| `font-size` bằng px | 75 | **0** |
| tất cả giá trị `px` | 392 | 53 (38 là viền `1px`; còn lại: rộng/cao tối đa như `150px`, `360px`, điểm ngắt `520/560px`) |
| nút chỉ-icon thiếu/hard-code aria-label | 3 (`aria-label="open"`, `aria-label="agent"`, ô trả lời khác không nhãn) | **0** (+ 5 ký tự đặc biệt thay bằng `Icon`) |
| hàng bấm được chỉ bằng chuột | 1 (lịch sử) | **0** |
| màn hình thiếu Skeleton/ErrorState/EmptyState | 5 (quy tắc, nhật ký, adapters, remote, tab Agent trống) | **0** |

## Đã chạy thật
- ✅ `npx vitest run tests/permq tests/perm-rules tests/agentx tests/adapters tests/remote tests/agents` — 42 tệp, 1157 test đạt (có `tests/agents/ui-agents-css.test.ts` mới, 24 test).
- ✅ `tests/integrate/cross-check.test.ts` (không trùng lớp CSS lõi) — đạt.
- ✅ `npm run typecheck` — đạt.
- ⚠️ Chưa chạy app thật / chụp ảnh so sánh nhìn bằng mắt (không có hạ tầng `scripts/visual` trong nhánh này). Cần người tích hợp chạy bộ ảnh nền của `ui-gates` cho tab Agent, thẻ quyền, Cài đặt › Agent.
- ⚠️ Phóng chữ 200% và forced-colors đã kiểm bằng quy tắc CSS/test tĩnh, chưa mở cửa sổ thật.

## Giới hạn, khác biệt nhỏ về diện mạo
- Chữ 12/12.5 px cũ nay là cỡ `--ai-fs-body` (13 px) vì không có token 12 px; chữ 10.5–11.5 px nay là `--ai-fs-caption` (11 px). Khoảng cách lẻ (6, 10, 14 px) làm tròn về lưới 4/8.
- Lớp lõi của `island.css`/`settings.css` (`.launch`, `.seg`, `.ring`, `.usage`, `.timeline`, `.steps`, `.btn allow/deny`, `.icon-btn`, `.row-acts`, `.qform`, `.diff`…) KHÔNG sửa (ngoài vùng): vẫn còn màu cứng ở đó. Vùng này chỉ bổ sung vùng bấm 44 px/vòng focus qua lớp `ax-*` trên cùng phần tử.
- `Tooltip` của design/ chưa dùng: nút chỉ-icon dùng `title` + `aria-label` (tooltip hệ thống). `IconButton` chưa thay được vì `ai-ibtn` rộng 44 px làm vỡ hàng dày của island (nút ghim/đổi tên/ẩn/focus dùng lớp lõi `icon-btn round` có sẵn aria-label + title).
- Trạng thái "đang tải" của tab Agent không tồn tại (dữ liệu đến cùng snapshot); các phần có tải thật (adapters, remote, quy tắc, nhật ký) đã có Skeleton.

## Đề xuất token mới (không sửa `tokens.css`)
- `--ai-fs-small: 12px` (nhiều chữ phụ 12–12.5 px); `--ai-sp-half: 2px`, `--ai-sp-1h: 6px`, `--ai-sp-2h: 10px` cho khoảng cách lẻ trong hàng dày; `--ai-control-h: 32px` (nay dùng `--ai-sp-8` để chỉ chiều cao điều khiển — nên đặt tên riêng); `--ai-hit-ext` = `calc((var(--ai-hit) - var(--ai-control-h)) / 2)` để khỏi lặp `calc((var(--ai-sp-8) - var(--ai-hit)) / 2)` ở mọi nút; `--ai-accent-fg-on-soft` hoặc kiểm lại cặp `--ai-accent` trên `--ai-accent-soft` ở scheme sáng (4,45:1, thiếu 0,05 so với AA; vùng này dùng `--ai-accent-hover` cho chữ "tự duyệt" để qua).
- Lớp tiện ích `.ai-hit` (pseudo-element 44 px) trong `components.css` để vùng khác khỏi tự viết.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. `src/renderer/styles/*.css` được nạp bằng `import.meta.glob` cho island + Cài đặt; `design/tokens.css` và `components.css` phải được import trước (đã có ở `main.tsx`, `settings-main.tsx`, `launcher-main.tsx`). Nếu có cửa sổ khác nạp `permq.css`/`agentx.css` mà không nạp token thì mọi `var(--ai-*)` sẽ rỗng: kiểm.
2. `:root { --ax-fs-s, --ax-fs-m, --ax-acc }` khai báo trong `agentx.css` (toàn cục, tiền tố `--ax-`); không trùng biến lõi.
3. `island.css` (ui-island): các lớp `.empty`, `.step-open`, `.icon-btn.round` còn màu cứng; nên chuyển sang token và có thể bỏ `.empty` nếu không nơi nào dùng (tab Agent nay dùng `EmptyState`). Lớp `.hold-fill/.btn.danger` của nút giữ-để-cho-phép cũng nên chuyển.
4. `ui-gates`: cập nhật ảnh nền cho tab Agent (trống / có phiên / có hàng đợi quyền / chi tiết phiên), Cài đặt › Agent (adapters, remote, quy tắc, nhật ký), cả theme tối và sáng.
5. `Settings.tsx` (ui-settings): `ConfirmButton`/`Group`/`Row`/`Toggle` của `settings-ui.tsx` vẫn do bên đó sở hữu; các phần của vùng này chỉ truyền `className="perm-btn …"`/`"rmt-b …"` cho `ConfirmButton`. Nếu `ConfirmButton` đổi API thì sửa hai chỗ: `perm/LogView.tsx`, `remote/RemoteSection.tsx`.
