# ui-assistant: tab Trợ lý và Launcher chuyển sang hệ thống thiết kế (M7)

Nhánh `feat/ui-assistant`. Không đổi hành vi; diện mạo gần như giữ nguyên (cỡ chữ/khoảng cách làm tròn về token, sai lệch tối đa 1-2 px).

## Số đo trước / sau
| Tệp | Màu #hex | rgba() | Biến chủ đề cũ (--fg/--mut/--card/--wait/--done/--accent) |
| --- | --- | --- | --- |
| styles/assistant.css | 36 → 10 (chỉ khối `--aix-syn-*` / `--aix-brand-*`) | 51 → 0 | 99 → 0 (`--accent` còn đúng 1 chỗ, định nghĩa `--aix-accent`) |
| styles/assistant-privacy.css | 3 → 0 | 7 → 0 | 28 → 0 |
| launcher.css | 14 → 0 | 11 → 0 | 1 → 0 |

- Nút chỉ icon thiếu `aria-label`: 0 → 0 (quét tĩnh mới `tests/assistant-ui/a11y-static.test.ts` giữ ở 0 cho `assistant/*.tsx`, Launcher, Markdown).
- Vùng bấm: mọi nút nhỏ có `::after` mở rộng tới >= 44 px, không đổi bố cục (hàng tùy chọn, ô nhập, hàng "Sẽ gửi" có ô tích dùng chiều cao thật 44 px).
- Cuộn trong cuộn: bỏ trần chiều cao + cuộn của `.aix-think-body`, `.aix-err-raw`, `.asp-sample`.

## Đã làm
1. CSS: toàn bộ màu/khoảng cách/bo góc/cỡ chữ/thời lượng qua `var(--ai-*)`; cỡ chữ nhân `--ai-text-scale`; nút dùng `min-height` (phóng chữ 200%). `--aix-accent = var(--accent, var(--ai-accent))` giữ màu nhấn theo 6 chủ đề island. Nền popover/ngăn kéo/nút "Xuống cuối" là bề mặt đặc (`--ai-surface-2/3`). Chỉ transition transform/opacity (bỏ transition background/color/width/margin); orb đổi cỡ bằng keyframe `aix-settle-a/b` (opacity+transform) thay cho transition width/height/margin.
2. Giảm chuyển động: `prefers-reduced-motion`, `html[data-motion="reduced"]` và `.stage.rm` (island cũ). Forced-colors: viền, outline cho trạng thái chọn, `Highlight/HighlightText`.
3. Không chỉ dựa vào màu: chấm nhà cung cấp đổi hình (tròn đặc / vòng rỗng / vuông), hội thoại đang mở đậm + nền, nút xóa "bấm lần nữa" có viền, thẻ lỗi/hành động có icon + chữ.
4. Ba trạng thái: ngăn kéo hội thoại (Skeleton / Trống + "Cuộc trò chuyện mới" / Lỗi + Thử lại, qua `io.listChecked`), danh sách model (Skeleton / Lỗi + cách sửa + Kiểm tra lại), Launcher (trống kèm ví dụ bấm được / Skeleton sau 180 ms / không có kết quả / Lỗi + Thử lại). Thẻ lỗi CLI đã có sẵn tiêu đề + các bước + lệnh sao chép (ví dụ "claude auth login").
5. Trò chuyện: khung `role="log" aria-live="off" tabIndex=0`; vùng `aria-live="polite"` riêng chỉ nhận từng CÂU hoàn chỉnh (`assistant/announce.ts`, dùng `SentenceChunker`), vùng `role="alert"` (assertive) cho lỗi bằng câu dịch (tiêu đề + gợi ý). Tin cũ khi mở lại hội thoại không bị đọc lại.
6. Launcher: `launcher-ui.ts` (thuần, có test): phím điều khiển hoàn toàn bằng bàn phím, bỏ qua mọi phím khi IME đang ghép chữ (trước đây Enter khi gõ Telex có thể mở kết quả), chuỗi vi/en ở `i18n/launcher.ts`, `lang` của html, số kết quả cho trình đọc màn hình. Áp `data-scheme` / `--ai-text-scale` / `data-motion` từ `state:get` CHỈ khi cài đặt có giá trị (`settings.ui.scheme|textScale`, `settings.motion`).
7. Chuỗi viết cứng: `ago()` của ngăn kéo (vừa xong/phút/giờ) chuyển sang i18n; thêm khóa `assistant.*` (noChatsHint, loadingChats, chatsErr*, ago*), `models.unavailableTitle/unavailableFix`.
8. Đổi tên lớp `ai-state` (nhãn orb ở LiveView) thành `aix-live-state`: lớp cũ trùng `.ai-state` của design/components.css (flex cột, padding 24 px) và island.css.

## Đã cân nhắc và giữ
- Hook thiết kế báo "viền dày một bên": chỉ còn `blockquote` của markdown (`border-left: 3px` xám trung tính, có sẵn trong island.css) và vạch trích dẫn 2 px của khối suy nghĩ. Đây là quy ước hiển thị trích dẫn, không phải thẻ có viền nhấn màu; giữ để không đổi diện mạo.
- Chiều cao cố định của khung chào (270 px) và nói trực tiếp (303 px): hằng số bố cục của dock island (để island không nhảy chiều cao), thuộc vùng island; ở 200% chữ vùng cuộn bên trong vẫn dùng được.

## Đề xuất token (tokens.css, vùng ui-design)
`--ai-syn-kw/str/num/com/fn/var/key/lit` (màu cú pháp code), `--ai-brand-claude/codex`, `--ai-dur-loop` (nhịp mờ 1,2 s), `--ai-fs-mono`. Hiện gom ở `--aix-syn-*`, `--aix-brand-*`, `--aix-loop` (đầu assistant.css).

## ⚠️ Chưa chạy / giới hạn
- Chưa chạy app thật và chưa chụp màn hình sáng/tối, forced-colors, chữ 200% (chỉ kiểm bằng test tĩnh + typecheck).
- `.ai-ib/.ai-tool/.ai-send/.ai-compose/.ai-chips/.ai-orb/.ai-muted` (island.css) còn màu viết cứng; tab chỉ bổ sung vùng bấm, vòng focus, trạng thái nhấn dưới `.aix`.
- `settings-tabs/assistant.tsx` (khối `aix-set-*`) không thuộc vùng; CSS của nó đã chuyển token.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. `i18n.ts`: tùy chọn đăng ký `import launcher from "./i18n/launcher"` vào NAMESPACES (Launcher tự tra qua `launcher-ui.ts`, không bắt buộc).
2. Đặt `html[data-scheme]`, `--ai-text-scale`, `html[data-motion]` cho mọi cửa sổ ở một chỗ chung; Launcher chỉ tự đặt nếu cài đặt có `ui.scheme/textScale/motion`, không ghi đè nếu thiếu.
3. Mount `<LiveRegion>` (design/live.tsx) ở gốc island nếu muốn dùng chung; tab Trợ lý đã có vùng live riêng nên không phụ thuộc.
4. ui-island: chuyển `.ai-ib/.ai-tool/.ai-send/.ai-compose/.ai-chips/.ai-muted` sang token; trùng tên `.ai-toggle` giữa island.css và design/components.css cần xử lý ở đó.
5. ui-a11y: test tĩnh quét aria-label có thể dùng mẫu của `tests/assistant-ui/a11y-static.test.ts`.
