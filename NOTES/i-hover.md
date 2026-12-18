# Gói I — i-hover: độ nhạy rê/nhấp chuột

Báo cáo của người dùng: "trỏ chuột vào các nút chức năng rồi mà nhận bị chậm hoặc không chính xác, như nút nói trò chuyện với AI".

## Nguyên nhân gốc (có bằng chứng, đo bằng con trỏ THẬT)

Island là cửa sổ trong suốt `setIgnoreMouseEvents(true, {forward:true})`; renderer bật bắt chuột (`island:hit`) khi `mousemove` được chuyển tiếp rơi vào vùng island.

1. **Chớp bắt/xuyên chuột ở MỖI lần di chuột (nguyên nhân chính).** Mỗi lần main đổi `setIgnoreMouseEvents(false)`, Chromium phát ngay (~2–3 ms sau) một `mouseout`(relatedTarget = null) + `mouseleave` GIẢ, toạ độ là điểm vừa di chuột (nằm giữa island). `App.tsx` coi mọi `mouseout` có `relatedTarget === null` là "chuột rời cửa sổ" ⇒ `island:hit false` ⇒ xuyên chuột ngay ⇒ `mousemove` kế tiếp lại bật bắt ⇒ lặp. Dòng thời gian đo được (ms, 0 = lần bắt đầu tiên): `0:CAPTURE 3:outnull(314,43) 3:IGN … 20:move 21:CAPTURE 22:outnull 22:IGN …`.
   Hậu quả: (a) cú bấm rơi đúng lúc cửa sổ đang xuyên chuột ⇒ "nhấp không ăn/phải nhấp lại"; (b) khi con trỏ DỪNG trên nút, trạng thái cuối có thể là xuyên chuột (đo: 4/36 lượt T1 + 1/12 lượt T2 kết thúc ở xuyên chuột; có lượt chớp 10 lần); (c) `setInside(false/true)` liên tục huỷ đếm giờ rê-để-bung 120 ms ⇒ island không bung/bung chậm; (d) Orb: `mouseleave` giả huỷ đếm giờ rê-dừng 650 ms.
2. **Island bung/thu dưới con trỏ ĐỨNG YÊN không xét lại vùng hit** (chỉ xét khi có `mousemove`). Mở bằng phím tắt/thông báo khi chuột nằm sẵn chỗ nút Live ⇒ cửa sổ vẫn xuyên chuột, cú bấm đầu rơi xuống cửa sổ bên dưới (đo: 0/8 tự bắt chuột).
3. **`:hover` không được làm mới khi nút xuất hiện dưới con trỏ** (hoạt ảnh FLIP chỉ đổi `transform`): có lần 110 ms, 884 ms mới có hover; và nút vừa rê qua kẹt `:hover` khi chuột rời nhanh (cửa sổ xuyên chuột không nhận WM_MOUSELEAVE).
4. Phụ: hover-in của nút đổi nền theo `transition .15s` ⇒ cảm giác phản hồi chậm một nhịp.

Đã loại trừ (đo): độ trễ chuyển trạng thái trong trạng thái tĩnh KHÔNG phải vấn đề (con trỏ vào nút → `mousemove` tới renderer 2–8 ms → `setIgnoreMouseEvents(false)` 0–3 ms sau đó, vì vùng island + đệm 4 px đã bắt chuột TRƯỚC khi con trỏ chạm nút); không có vòng thăm dò theo timer ở đường vào (IPC `island:hit` khứ hồi < 1 ms); DPI 125% đúng toạ độ.

## Sửa

- `src/core/hit-zone.ts`: `isWindowExit()` — chỉ coi `mouseout`(null) là rời cửa sổ khi toạ độ đã chạm/vượt mép trái-phải-dưới hoặc vượt mép trên (dán mép trên y=0 vẫn là "trong", đúng định luật Fitts của `insideIsland`). Rời nhanh qua mép mà thiếu sự kiện vẫn do `pointer-watch` của main bù như cũ.
- `src/renderer/App.tsx` (**chỉ 3 chỗ nhỏ, để gộp với i-live**): (1) import `isWindowExit`, `HIT_RETEST_EVENT`, `useHitRetest`; (2) hai chỗ `e.relatedTarget === null` trong `leave` → `isWindowExit(e, window.innerWidth, window.innerHeight)`; (3) trong effect chuột: hàm `retest` + nghe `HIT_RETEST_EVENT`; (4) một dòng `useHitRetest(cmode, size.w, size.h)` ngay trước `const lastBig`. `retest` hỏi main vị trí con trỏ thật rồi chạy lại đúng hàm `move`.
- `src/core/hit-retest.ts` + `src/renderer/island/useHitRetest.ts`: khi chế độ/cỡ island đổi, hẹn 20 lần xét lại (0→900 ms, dày ở 0–300 ms lúc lò xo chạy). Không có timer nào lúc nhàn rỗi.
- `src/main/app/ipc-core.ts` (+ `preload.ts` RAW_INVOKE): IPC mới `island:cursor` trả vị trí con trỏ (DIP); với `refresh=true` còn bơm một `mouseMove` (`webContents.sendInputEvent`, không dịch con trỏ thật) tại đúng chỗ đó để Chromium làm mới `:hover` cho nút vừa hiện/di chuyển dưới con trỏ.
- `src/main/index.ts`: `pointer-out` của main còn phát `mouseLeave` vào Chromium để nút không kẹt `:hover`.
- `src/renderer/orb/OrbHost.tsx`: `mouseleave` giả không huỷ đếm giờ rê-dừng của Orb.
- `src/renderer/island.css`: hover/active của nút phản hồi tức thì (`transition-duration: 0s` ở trạng thái `:hover/:active`, chỉ rời/nhả mới mờ dần); nút `.ai-tool`/`.ai-send` (34 px) có thêm viền đệm vô hình 2 px (vùng chạm 38 px, ≥ 32 px theo WCAG 2.2; khoảng cách giữa nút ≥ 4 px nên không chồng).

## Phép đo (E2E cô lập `scripts/e2e/scenarios/s12-hover.mjs`, `E2E_OS_MOUSE=1 node scripts/e2e/run.mjs --only s12`; mặc định kịch bản tự bỏ qua vì nó di con trỏ thật của máy)

Cách đo: con trỏ thật qua `SendInput` (PowerShell nền, `scripts/e2e/lib/os-mouse.mjs`, đồng hồ QPC hiệu chỉnh ±0,1 ms), lướt từ xa tới nút (không bấm để khỏi lỡ bấm vào cửa sổ của người dùng); app chạy `--inspect` loopback để móc `BrowserWindow.prototype.setIgnoreMouseEvents` (mốc ignore=false = cú bấm trúng cửa sổ). Cửa sổ thử được dời sang phải màn hình để không tranh chuột với island thật đang chạy. Chạy `motion: "full"` (mặc định e2e là "reduced" làm mất FLIP). Máy dùng chung nên bước đầu tự đợi CPU < 35% (tối đa 60 s, ghi nhận nếu vẫn bận). 12 lượt mỗi ca.

| ca | trước | sau |
|---|---|---|
| T1 viên thuốc: lượt kết thúc ở "xuyên chuột" khi con trỏ dừng trên island | 1/12 | 0/12 |
| T1 nút dock: lượt kết thúc ở "xuyên chuột" khi con trỏ dừng trên nút | 3/12 | 0/12 |
| T1 nút Trò chuyện (Live) / mép trong 3 px | 0/12 / 0/12 | 0/12 / 0/12 |
| T1 số lần đổi xuyên↔bắt chuột mỗi lượt rê vào | 5–10 (chớp) | 1 |
| T1 độ trễ bắt chuột sau khi nút dưới con trỏ (p50/p95) | 0 / 0–3 ms | 0 / 0–8 ms (bắt sẵn trước khi tới nút 8–12/12) |
| T1 hover nút Live (p50/p95) | 6,1 / 20,4 ms | 6,5 / 20,6 ms (tải CPU 100% do agent khác) |
| T2 lướt vào viên thuốc → bung (FLIP) → nút dock: không bung/không bắt được | 1/12 (lần trước 4/6) | 0/12 |
| T2 hover sau khi phần vẽ phủ tới con trỏ (p50/p95) | 5,8 / 9,8 ms (có lần 884 ms) | 7,7 / 11,4 ms |
| T3 con trỏ ĐỨNG YÊN, island bung bằng IPC/phím tắt: tự bắt chuột không cần nhúc nhích | **0/8** | **8/8**, p50 0 / p95 16,5 ms sau khi phần vẽ phủ tới con trỏ (≈163 ms từ lệnh mở, hết lò xo) |

Cổng trong e2e (22 ca đạt ở lần cuối): bắt chuột p95 ≤ 16 ms, hover p50 ≤ 16 / p95 ≤ 64 ms (T1 nút), không trượt lượt nào, ≤ 2 lần đổi trạng thái mỗi lượt, T2 hover p50 ≤ 32 / p95 ≤ 100 ms, T3 tự bắt chuột 8/8 và p95 ≤ 160 ms. Ngưỡng chỉnh bằng `HOVER_CAPTURE_P95`, `HOVER_ENTER_P50/P95`, `HOVER_LAG_P95`. Bản "trước" đo bằng cách `git stash` phần `src/` rồi build lại, chạy cùng kịch bản.

## Kiểm thử đơn vị
`tests/core/hit-zone.test.ts` (isWindowExit: toạ độ giữa island = giả, mép = rời thật, y=0 còn trong), `tests/core/hit-retest.test.ts` (đúng mốc, huỷ, không còn timer sau khi chạy hết = 0 lần đánh thức lúc rảnh).

## Còn nợ / lưu ý
- Orb: chưa có ca đo riêng trong e2e (chỉ sửa `mouseleave` giả ở `OrbHost`, kiểm bằng đọc mã + unit); cần nhìn bằng mắt.
- Màn hình nhiều DPI khác nhau: `island:cursor` trả DIP của màn hình chính theo Electron; chưa thử máy hai màn hình hỗn hợp DPI.
- Tab dock ngoài island (popover/tooltip ngoài `.iv-clip`) vẫn không nằm trong vùng hit — chưa gặp nút nào như vậy ở đường người dùng báo.
- Hover của viên thuốc trong e2e là "chỉ ghi nhận" (đôi lần ~130 ms do mouseover đầu bị Chromium bỏ ở lượt có hover cũ kẹt); không phải nút chức năng.
- Khi gộp: `App.tsx` chỉ có 4 hunk nhỏ (xem trên); i-live sửa gần dòng `const retest`/`leave` thì giữ cả hai.

## Tệp đã sửa/thêm
`src/core/hit-zone.ts`, `src/core/hit-retest.ts` (mới), `src/renderer/island/useHitRetest.ts` (mới), `src/renderer/App.tsx`, `src/renderer/orb/OrbHost.tsx`, `src/renderer/island.css`, `src/main/app/ipc-core.ts`, `src/main/preload.ts`, `src/main/index.ts`, `tests/core/hit-zone.test.ts`, `tests/core/hit-retest.test.ts` (mới), `scripts/e2e/lib/os-mouse.mjs` (mới), `scripts/e2e/scenarios/s12-hover.mjs` (mới), `NOTES/i-hover.md`.
