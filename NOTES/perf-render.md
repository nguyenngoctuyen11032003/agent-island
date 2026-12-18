# Hiệu năng renderer (feat/perf-render)

Phạm vi: `src/renderer/**` (render React, CSS, hoạt ảnh), `tests/design-gates` (chỉ thêm), `scripts/perf-render.mjs` (công cụ đo mới).
Cách đo: app đã build chạy cô lập (môi trường tạm, không đụng dữ liệu thật) và lái bằng CDP; chi tiết `scripts/perf-render.mjs`
(số commit React/giây qua móc DevTools giả, MutationRecord/giây, số hoạt ảnh CSS đang chạy, node DOM, JS heap, longtask, khung hình, script/layout/style ms/giây)
và `Tracing` (devtools.timeline) cho RasterTask/Paint/UpdateLayoutTree. Máy đo: Windows 11, vẽ phần mềm (app tắt tăng tốc GPU), DPR 1,25, đang chạy song song nhiều tác tử khác
nên thời gian tường (khung hình, p95) nhiễu mạnh; số đáng tin là CPU của raster/style và các phép so A/B cùng phiên.

## Phát hiện (đo trước)

| # | Hiện tượng | Số đo trước | Nguyên nhân gốc |
|---|-----------|-------------|-----------------|
| 1 | Viên thuốc NHÀN RỖI nhưng có phiên chạy | ~590 lần tính lại kiểu/4 s (~150/s), style 26 ms/s, tác vụ luồng chính 114-122 ms/s | `ros-spin` (vòng xoay chip tác tử) chạy liên tục 60 khung/giây trên phần tử con của SVG (không lên lớp riêng, vẽ lại mỗi khung) và không bị tạm dừng bởi `.pill.still` như các hoạt ảnh khác |
| 2 | Mở/thu island, đổi tab (đổi cỡ FLIP) | RasterTask ~1100-1800 ms CPU/giây suốt lúc chạy (~500 tác vụ raster mỗi lần đổi tab) | Bo góc của `.iv-clip` đổi MỖI khung hình (bù tỉ lệ FLIP) nên lớp khung nền vẽ lại mỗi khung; lớp ánh sáng kính `::after` (gradient lớn, inset -12%) nằm chung lớp đó nên bị vẽ lại theo (~2,5 s/5 lần đổi tab); viền phản quang `::before` (mask-composite xor) vẽ lại mỗi khung (~1,6 s/5 lần) |
| 3 | Cửa sổ Cài đặt | hỏi `settings:get` mỗi 5 s kể cả khi cửa sổ ẩn/thu nhỏ, và MỖI lần `setD` bản mới (tham chiếu mới) render lại cả trang; hai tab thăm dò (Thông báo 2 s, Năng lượng 5 s) dùng `setInterval` trần | thiếu `setVisibleInterval` + chia sẻ cấu trúc |

Đo nghỉ khác (không cần sửa): nghỉ ở viên thuốc không phiên: 0 commit, 0 hoạt ảnh, 0 raster; nghỉ ở tab tĩnh: 1 commit/s (đồng hồ `now`), ~1-12 mutation/s; JS heap renderer ~6,5-7,5 MB; DOM 38-180 node.

## Đã sửa

1. `styles/roster.css`: `ros-spin` chạy theo nấc (`steps(16, end)`, như các hoạt ảnh "calm" của island.css) và `.pill.still .ros-ic-running, .pill.still .ros-k-needs { animation-play-state: paused }` — viên thuốc nhàn rỗi không còn tốn khung hình nào.
2. `island/IslandFrame.tsx` + `island.css`: cờ `data-flip` đặt/gỡ thẳng trên DOM (không state React) suốt lúc FLIP. Trong lúc đó: lớp ánh sáng `::after` lên lớp riêng (`will-change: transform`, giữ khi đã mở), viền phản quang `::before` mờ đi 60 ms rồi hiện lại 180 ms sau khi xong (không còn vẽ lại mask mỗi khung). Hình tĩnh không đổi.
3. `Settings.tsx`, `settings-tabs/notifications.tsx`, `settings-tabs/power.tsx`: thăm dò bằng `setVisibleInterval` (dừng hẳn khi cửa sổ ẩn); `settings:get` dùng `shareStructure` nên bản y hệt không render lại cả trang.
4. Cổng mới `tests/design-gates/perf-render.test.ts` (8 test tĩnh): mọi `@keyframes` trong MỌI css của renderer chỉ animate transform/opacity (ngoại lệ có lý do: scroll-fade, glow-flow, aix-blink), `will-change` không gợi ý thuộc tính bố cục, vòng xoay theo nấc + tạm dừng khi `.still`, cờ `data-flip` + quy tắc CSS, Cài đặt không `setInterval` trần.
5. Công cụ: `node scripts/perf-render.mjs [--secs 8] [--json out.json]` (cần `npm run build`).

## Đo sau (cùng máy, cùng phiên A/B)

| Chỉ số | Trước | Sau |
|--------|-------|-----|
| Viên thuốc nhàn rỗi, có phiên chạy: tính lại kiểu/giây | ~150 | 0 |
| Viên thuốc nhàn rỗi: tác vụ luồng chính ms/giây (perf-render) | 114-122 | ~60-70 (phần còn lại là bộ đếm giây của phiên) |
| Viên thuốc nhàn rỗi: Raster/Paint/Commit (Tracing, 5 s) | liên tục | 0 / 0 / 0 |
| Đổi 5 tab liên tiếp: raster CPU ms/giây (A/B hoàn nguyên CSS ngay trong cùng bản build, 3 lượt xen kẽ) | 1751 / 2143 / 1519 (TB ~1800) | 832 / 1067 / 868 (TB ~920), giảm ~49% |
| Lớp `.iv-clip` vẽ lại khi đổi tab: ms raster / 5 lần | ~2550 | ~370 (+ ánh sáng vẽ 1 lần ~410) |
| Viền phản quang `::before`: ms raster / 5 lần | ~1620 | ~485 |
| Cài đặt ẩn: số lần hỏi `settings:get` | mỗi 5 s | 0 |
| Cài đặt hiện, cấu hình không đổi: render lại cả trang | mỗi 5 s | không |

Chưa đo được tin cậy: FPS tuyệt đối khi mở/thu (máy bị các tác tử khác chiếm CPU: p95 khung 14-100 ms dao động giữa các lượt); số raster đã đủ để kết luận hướng giảm.

## Kiểm thử đã chạy

- `npm run build` (typecheck main+renderer, build main, build renderer): qua.
- `npx vitest run tests/design-gates/perf-render.test.ts`: 8/8 qua.
- `npx vitest run tests/island-css tests/island-views tests/a11y tests/agents tests/design-gates tests/ent-ui tests/settings`: 35 file / 523 test qua.
- `npm run visual` (KHÔNG update): pill-idle/pill-busy giống hệt; notice-perm, expanded-home đạt (khác <= ngưỡng, bằng nhau trước/sau). Lỗi còn lại KHÔNG do thay đổi này, đã xác nhận bằng hoàn nguyên CSS trong cùng máy: `vi/tab-01` (3,99%) và `tab-05` Hộp thư (21%) lệch y hệt khi chưa có thay đổi của tôi (nội dung hàng danh sách động / ảnh chuẩn cũ); 44 ảnh Cài đặt lỗi "khác kích thước 892x603 vs 890x603" (khung cửa sổ máy này) và 54 ảnh @2x thiếu ảnh chuẩn cục bộ.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP (ngoài vùng của tôi hoặc chưa làm)

1. `island.css` (dòng `.stage:not(.rm) .ic-run path { animation: calm-bar ... }`, không có `:not(.expanded)`): ba thanh của icon "đang chạy" là phần tử con SVG, hoạt ảnh stepped vẫn bắt tính lại kiểu mỗi khung hình (~145 lần/giây, ~30 ms/s style) kể cả khi island đã bung, vì thuộc tính không lên lớp compositor. Đề xuất: đổi `<path>` thành 3 `<i>` HTML (icons.tsx `ic-run`) animate `transform: scaleY` (lên lớp riêng) hoặc tạm dừng khi bung và chuột không ở trên island. Chưa làm vì đổi icons.tsx chung và hình.
2. `App.tsx`/`Expanded.tsx`: `now` đổi mỗi giây làm render lại cả Expanded (và tab đang mở) khi bung: ~1 commit/s, ~6-7 ms script/s. Đề xuất: truyền `now` chỉ cho tab thật sự cần (Home/Agents/Tools/ProfilePopover) hoặc đưa vào một component bộ đếm nhỏ; nằm trong khối JSX/khối tính của Expanded nên để cho người làm feat/dock-*.
3. Bundle: `motion/react` đầy đủ (~30 KB gzip) nạp ở island; `BubblePair` dùng `layout="position"` nên `LazyMotion` cần `domMax`; lợi nhỏ, không làm. CSS island 329 KB (47 KB gzip) nạp trọn một lần; tách CSS theo tab lazy cần thay đổi thứ tự nạp trong feature-styles.island.ts (dễ sai thầm lặng) — nên làm có kiểm thử riêng.
4. Chính (main process): vẽ phần mềm (tắt GPU) làm raster rơi vào CPU; nếu có thể bật tăng tốc GPU theo cấu hình cho máy có GPU thì số trên còn giảm mạnh (ngoài phạm vi renderer).
5. `package.json`: thêm `"perf:render": "node scripts/perf-render.mjs"` nếu muốn có lệnh npm (tôi không sửa package.json).
