# UX-C · ux-layout-island — bố cục toàn bộ giao diện ĐẢO

Nhánh `feat/ux-layout-island`. Vùng sửa: Pill, thông báo đảo, Chips/UsageRings/Home, phần bố cục của Expanded, `island.css` (trừ phần orb), CSS tab đảo, `tests/island-css`, `tests/design-gates` (chỉ thêm).

## 1. Lỗi người dùng báo và nguyên nhân gốc (đã tái hiện bằng harness cô lập)

| | Hiện tượng | Nguyên nhân gốc |
|---|---|---|
| (a) | Viên thuốc 2 mục (chip xanh "5", huy hiệu cam "99+") cách xa, trống giữa | `.pill { justify-content: space-between }` + `.pill-gap` co giãn + bề rộng tối thiểu 112/150 → phần dư dồn vào giữa |
| (b) | "Claude xin quyền: Bash" — "1" và "99+" dính nhau, sóng bị che | `.inb-badge.inb-pill` định vị tuyệt đối (App dựng như anh em của viên thuốc) đè lên nội dung bên phải |
| (c) | "▶ 1 ⏱ 1" rồi khoảng trống lớn trước huy hiệu cam "1" | cùng nguyên nhân (a) |
| (d) | Chấm xanh/đỏ đè lên huy hiệu hoặc icon | chấm ghi âm `.nte-island-rec` và huy hiệu hộp thư cùng neo ở mép phải, không ô riêng |

## 2. Quy tắc bố cục chung đã áp dụng

- Viên thuốc là MỘT hàng flex, cụm nội dung nằm GIỮA (`justify-content:center`), khoảng cách bằng `gap` theo token `--ai-sp-*` (8 px; giữa cụm trái và cụm phải 12 px). Không còn `space-between`, không còn `.pill-gap`, không margin lẻ.
- Huy hiệu/chấm neo tuyệt đối có **ô đệm riêng** ở đệm phải của viên thuốc (tệp mới `src/renderer/styles/pill-slots.css`): mép sp-2 → ô huy hiệu rộng cố định 28 px (vừa "99+", đổi 9→10 không làm viên thuốc nhảy rộng) → ô chấm 12 px, mỗi ô cách nhau sp-3 (bằng đệm trái nên cụm vẫn cân). Viên thuốc rộng thêm đúng bằng các ô đang có; App.tsx đo bề rộng tự nhiên đã tính đệm.
- Cỡ chữ 200 %: chiều cao viên thuốc/thông báo/khung xin quyền và `.cmd` co giãn theo `--ai-text-scale` (helper `island/text-scale-size.ts`).
- Ngoại lệ chồng lấn có chủ đích phải gắn `data-overlap-ok="<lý do>"` (huy hiệu số bám góc nút dock, số trong vòng tiến độ Home, biểu tượng nguồn xếp chồng).

## 3. Tệp chính

- Mới: `src/renderer/styles/pill-slots.css`, `src/renderer/island/pill-measure.ts` (`measurePillNatural`), `src/renderer/island/text-scale-size.ts` (`pillHeightFor`, `noticeHeightFor`, `permMaxHeightFor`, `readTextScale`).
- Sửa: `island.css` (khối viên thuốc, `.cmd`, `.usage`, `.launch`), `Pill.tsx` (bỏ 3 `pill-gap`), `Expanded.tsx`, `Home.tsx` (chỉ thêm `data-overlap-ok`), `styles/agentx.css` (`.ax-bar` lề).
- Harness + kiểm tự động: `scripts/layout-check.mjs`, `scripts/layout/{fixture.tsx,collect.mjs,geometry.mjs}`.
- Test: `tests/island-css/{layout-geometry,pill-layout}.test.ts` (21 test), `tests/design-gates/island-layout-exempt.test.ts` (1 test).

> **Đính chính giả định của brief:** `scripts/e2e/lib/layout.mjs` **không tồn tại**. Lõi đo hình học được viết mới ở `scripts/layout/` (chạy trong app cô lập qua CDP, không đụng app đã cài).

## 4. Harness và kiểm tự động

`node scripts/layout-check.mjs [--langs vi,en] [--scales 100,200] [--dprs 1,2] [--only <chuỗi con>] [--sheet] [--legacy] [--dump] [--no-shots] [--no-fail] [--out <thư mục>]`

Dựng app thật (đã build, dữ liệu tạm cô lập), thay CSS bằng CSS đóng gói và gắn **component thật** với dữ liệu giả (`window.island` không mock được nên nạp fixture qua CDP). Cảnh: viên thuốc (116 lượt: rỗng/1/2/3/99+ mục, huy hiệu hộp thư xanh/99+, xin quyền, danh sách agent, nhạc, đếm ngược, cuộc gọi mic/cam, tiến độ, DND, ghi âm, chữ dài…), thông báo (40: agent, xin quyền Bash/nguy hiểm/hàng đợi, bell, đếm ngược, nhắc, âm lượng), bong bóng (4), mọi tab đảo (`exp-*` bản giới hạn chiều cao và `expfull-*` bản không cắt) — 308 lượt = cảnh × {vi,en} × {chữ 100 %, 200 %}, ảnh ở DPR 1 và 2.

Kiểm: đè bounding-box (trừ `data-overlap-ok`), khoảng cách anh em ngoài [min,max] (quy tắc theo lớp: pill 4–20, ros-badge 2–10, pl/pr 3–14, pill-count 2–8; tối thiểu chung 3), tràn khung, bị cắt, lệch trục dọc, lệch tâm cụm, lệch lề các khối rộng trong tab, danh sách chữ bị cắt `…`.

Light/dark: **không áp dụng** — đảo luôn tối (`data-scheme` dark), không có đảo sáng.

## 5. Số đo trước / sau (cùng bộ phân tích, cùng 308 lượt; "trước" = mã gốc `4f18e4e` với `--legacy`)

| | Trước | Sau |
|---|---|---|
| Lượt có lỗi | **264 / 308** | **0 / 308** |
| Loại lỗi | overlap 426, wide 94, offcenter 56, outside 48, clipped 16, edge-align 7 | không |
| Viên thuốc: cảnh có lỗi | 106 / 116 | 0 / 116 |
| Khoảng cách giữa các mục viên thuốc (164 phép đo) | 7 … **305** px | **8 … 12** px |

Chi tiết các ca người dùng báo (vi, chữ 100 %, DPR 1), khoảng cách giữa các mục:

| Cảnh | Trước | Sau |
|---|---|---|
| (a) `pill-count-2-inbox-99` | khung 112, cách **37** px, chip "5" bị cắt, huy hiệu đè | khung 116, cách **8** px |
| (b) `pill-agent-needs` | cách 44 và 12 px, 4 lần đè nhau | 12 và 8 px, 0 đè |
| (c) `pill-agent-run-wait-done` | cách **42,2**/16/12 px, 3 lần đè | 12/8/8 px, 0 đè |
| (d) `pill-rec-inbox` | cách 43,7/12 px, **7 lần đè** | 12/8 px, 0 đè |

Ảnh trước → sau (1×, trong `NOTES/img/`):

| | Trước | Sau |
|---|---|---|
| (a) | ![](img/ux-layout-pill-count-2-inbox-99-truoc.png) | ![](img/ux-layout-pill-count-2-inbox-99-sau.png) |
| (b) | ![](img/ux-layout-pill-agent-needs-truoc.png) | ![](img/ux-layout-pill-agent-needs-sau.png) |
| (c) | ![](img/ux-layout-pill-agent-run-wait-done-truoc.png) | ![](img/ux-layout-pill-agent-run-wait-done-sau.png) |
| (d) | ![](img/ux-layout-pill-rec-inbox-truoc.png) | ![](img/ux-layout-pill-rec-inbox-sau.png) |

Ghi chú trung thực: ở "trước" fixture dùng chế độ `--legacy` (đo bề rộng kiểu cũ với `.pill-gap`=22 và chiều cao cố định 36/46/336) để mô phỏng đúng App cũ; số đo "trước" vì vậy là của mã cũ + harness, không phải đo trên app đang chạy thật.

## 6. Đã chạy thật

- ✅ `node scripts/layout-check.mjs --langs vi,en --scales 100,200 --dprs 1,2 --sheet`: 0/308 lỗi (lần cuối, sau khi chuyển CSS sang `pill-slots.css`). Đã xem ảnh bảng (sheet) viên thuốc, thông báo (vi 200 % 2×) và ảnh trước/sau các ca (a)–(d).
- ✅ `npx vitest run tests/island-css tests/island-views tests/integrate tests/design-gates tests/a11y tests/rails`: 29 tệp, 375 test đạt.
- ✅ `npm run typecheck` (main + renderer).
- Các lỗi tìm thấy trong lúc làm và đã sửa: ma trận chạy nhầm đơn vị `--scales 1,2` (là phần trăm → chữ 1 %), bị bỏ; hai lỗi `misaligned` giả (cảnh giới hạn chiều cao cắt thẻ nhạc; chữ trần so với ô chọn lệch 3,2 px) xử lý ở bộ phân tích (bỏ qua mục bị cắt, dung sai chữ +1 px); lõi `island.css` không được nhắc `.inb-badge/.nte-island-rec/.lva-pill-prog` (cổng `tests/integrate`) → chuyển sang `pill-slots.css` với tiền tố `:where(.island.pill)`.

## 7. Giới hạn / chưa làm

- ⚠️ Chỉ có DPR 1 và 2 và hai ngôn ngữ; các tab `exp-*` chỉ qua kiểm tự động + xem mắt mẫu (home, agents, timer, today, inbox, controls, system, shelf, quick, assistant). Chưa xem từng ảnh: notes, clip, calendar, notifications, mirror, lyrics, liveact, study.
- ⚠️ Harness dùng dữ liệu giả; chưa chạy kịch bản đầy đủ trên app thật với agent thật.
- ⚠️ Biểu đồ tuần ở tab Focus (`focus/FocusView.tsx`, `styles/focus.css`, ngoài vùng) có nhãn gần chạm nhau ở bề rộng hẹp.
- ⚠️ `ProfileBadge .prf-pill`, `MovieEdge`, `ProgressChips` (anh em của viên thuốc trong App.tsx) không có CSS định vị trong vùng của tôi — chúng dựng dưới viên thuốc 36 px nên không thấy; chưa đo được ở dạng hiển thị thật.
- ⚠️ Đã sửa `styles/agentx.css` (`.ax-bar` lề) — thuộc CSS tab Agents của đảo nhưng nằm trong thư mục styles; báo để người tích hợp biết.
- macOS có tai thỏ: `justify-content:center` thay `space-between`; không ảnh hưởng Windows, chưa chạy trên macOS.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `src/renderer/App.tsx` (ngoài vùng): thay đoạn đo bề rộng tự nhiên viên thuốc bằng `measurePillNatural(p)` từ `island/pill-measure.ts`. Bản cũ còn nhánh `.pill-gap` (vô hại) và **đếm nhầm con định vị tuyệt đối** (thanh tiến độ `lva-pill-prog` làm viên thuốc rộng hơn thật).
2. `App.tsx` và `src/core/island-view.ts` (`SIZE`, `viewSize`: pillH 36, noticeH 46–48, permMaxH 336/340): dùng `pillHeightFor` / `noticeHeightFor` / `permMaxHeightFor(readTextScale(), winH, 336)` từ `island/text-scale-size.ts`. Ở chữ 200 % hiện khung xin quyền và thông báo gọn bị cắt vì chiều cao cố định (harness đã dùng helper nên không lộ). Ở 100 % các helper trả đúng giá trị cũ.
3. (Tùy chọn, bền hơn `:has()`) dời `InboxBadge` và chấm ghi âm vào trong `Pill` làm ô cuối trong luồng; khi đó xóa `styles/pill-slots.css`.
4. `ProfileBadge`, `MovieEdge`, `ProgressChips`: chủ sở hữu bổ sung CSS định vị hoặc đưa vào ô trong luồng của viên thuốc.
5. Tab Focus: nhãn biểu đồ tuần chật ở bề rộng hẹp (chủ `focus`).
6. Ghi vào kế hoạch: `scripts/e2e/lib/layout.mjs` không có; dùng `scripts/layout-check.mjs` + `scripts/layout/*`. Chạy ghi `--sheet` để có ảnh tổng; lệnh lấy số đo "trước" cần `git stash` các tệp theo dõi rồi `--legacy`.
