# h-logic — Live không bị thoát khi đang dùng ("activity holds")

Yêu cầu gốc: đang nói chuyện giọng nói "Live" với AI mà bị thoát. Nguyên tắc: **việc người dùng đang THAM GIA không bị tác nhân phụ tự kết thúc/thu/ẩn**. Muốn thu/ẩn island (toàn màn hình, game, chụp) thì hoạt động chuyển sang **Orb và VẪN chạy**.

## Cơ chế thống nhất: activity holds

- Lõi thuần `src/core/activity-holds.ts` (không import electron). Lý do hold: `live | reply | speech | draft | drag | capture | permission | pointer`, mỗi lý do có tuổi tối đa (`HOLD_MAX_IDLE_MS`: live 2 h, reply 20 phút, speech 10 phút, draft 90 s, drag 60 s, capture 4,5 h, permission 15 phút, pointer 30 s). Quá tuổi → tự nhả **kèm thông báo** (không treo mãi).
- `decideCollapse(holds, trigger)`: tác nhân tự động + có hold ⇒ `ignore`; Esc + Live ⇒ `consume` (Esc chỉ kết thúc Live); hành động người dùng/hệ thống ép + Live/đang nói ⇒ `to-orb` (Orb tiếp tục nghe/nói); còn lại `collapse`.
- `liveIdle(quietMs, limit, warn)`: im lặng lâu (mặc định 5 phút, cấu hình 1–60 phút) ⇒ **cảnh báo trước 45 s** rồi mới kết thúc.
- `src/core/voice-live-policy.ts` `liveErrorPolicy`: lỗi thật nhẹ (mạng chập chờn…) ⇒ giữ Live, báo trên phụ đề, chỉ kết thúc sau 3 lỗi liên tiếp hoặc lỗi cứng (chưa cài, chưa đăng nhập, hết hạn mức).
- Renderer: `src/renderer/holds.ts` (kho hold, `watchDrafts` = đang gõ ở bất kỳ ô nhập nào, `watchDrag`, bản nháp trợ lý sống sót khi island thu, `useGrace`). `App.tsx` có **một cổng duy nhất** `requestCollapse(trigger)` (App.tsx:206); mọi đường thu (hotkey, tray, cử chỉ, tay cầm, bắt đầu chụp, nền, tắt focus mode, Esc…) đi qua đó.
- `src/core/island-state.ts` (mô hình thuần, CHƯA nối vào app) cũng có `hold`/`release`; chỉ để mô hình đủ bộ, không gây/không chữa lỗi thực.

## Bảng tác nhân × Live (trước / sau)

Kiểm bằng e2e cô lập `scripts/e2e/scenarios/s9-live-hold.mjs` (CDP, app thật, dữ liệu tạm). "Ghim cứng/mềm" = hai kiểu pin trong `core/pin-policy.ts`.

| Tác nhân | Trước | Sau | Nơi sửa |
|---|---|---|---|
| Chuột rời island (ghim mềm) | island thu, Live chết (trừ khi smart đẩy sang Orb) | island giữ mở, Live chạy ✅ | App.tsx:316–320 (`keep`/`holdOpen`/`wantExpanded`) |
| Mất focus / bấm ra ngoài (ghim mềm) | thu, Live chết | giữ mở ✅ | cùng trên |
| Hook Notification / hộp quyền tới (ghim mềm) | thu về notice, Live chết | giữ mở; quyền hiện ngay trên màn Live (`.aix-live-perms`), không ngắt âm thanh, không tự duyệt ✅ | LiveView.tsx:47, AssistantView.tsx:604 |
| Smart → Orb rồi quay lại normal (game xong) | rơi ghim ⇒ cây unmount ⇒ Live chết (cả ghim cứng) | khôi phục ghim cứng, Live chạy ✅ | App.tsx:222–225 (`prevOrbWanted`) |
| Toàn màn hình/game | `island.hide()` ⇒ Chromium giảm tốc cửa sổ ẩn ⇒ Live/barge-in hỏng | Orb đảm nhận, Live tiếp tục; island không bị ẩn khi đang Live; cửa sổ ẩn không giảm tốc khi Live | index.ts:260 `applyFullscreen`, :270 `setKeepAliveWhenHidden`, smart-decide.ts:80 (quy tắc fullscreen), window.ts (handler "hide") |
| Im lặng ≈25 s (3×8 s không nói) | tự kết thúc đột ngột | cảnh báo trước, kết thúc sau 5 phút im (cấu hình được ở lõi) ✅ (mô phỏng giờ; test đơn vị) | live-mic.ts (bỏ IDLE_STRIKES), AssistantView.tsx:462 `liveIdle` |
| Lỗi trợ lý bất kỳ | kết thúc Live | giữ Live với lỗi nhẹ, kết thúc rõ lý do với lỗi cứng/3 lần liên tiếp | AssistantView.tsx:237 |
| Esc | main luôn gửi "collapse" ngoài việc renderer dùng Esc | Esc chỉ kết thúc Live (hoặc đóng picker), không thu cả island ✅ | index.ts:121, App.tsx `onCollapse` |
| Thu CHỦ Ý (hotkey/tray/cử chỉ/tay cầm/nền/bắt đầu chụp) | unmount ⇒ Live chết | đi Orb, Live tiếp tục | App.tsx:206 `requestCollapse`, controls.ts:79 |
| 60 s không thao tác (hết ân hạn) | thu | giữ mở khi còn Live ✅ | `useGrace` (holds.ts) |
| Đang gõ nháp, chuột rời / bỏ ghim | island thu, mất nháp | island giữ mở (hold `draft` 90 s); thu chủ ý xong nháp vẫn còn ✅ | holds.ts `watchDrafts`, AssistantView (`getAssistantDraft`) |
| Kéo thả vào Shelf, chuột rời | thu giữa lúc kéo | hold `drag` 60 s | holds.ts `watchDrag` |
| Chuyển tab trong Expanded | unmount Live | **không đổi** (hành động người dùng — xem quyết định) | — |

## Pha 2 (quét nhẹ)

- Ghi hình/chụp màn hình (guard), Pomodoro/countdown, media, quyền chờ: logic nằm ở main nên không bị island thu. Quyền chờ **không bao giờ tự allow** (hết 590 s trả `{}` để terminal hỏi).
- **Lỗi thật đã sửa**: chuông "hết giờ tập trung" của Pomodoro bị chính DND (do pha tập trung bật) nuốt, vì `publish()` xả DND *sau* khi chuông phát. Nay phát chuông SAU `publish()` (`modules/pomodoro.ts:86/:94`, có test `tests/work/pomodoro-subject.test.ts`).
- Trợ lý đang stream/đọc (`reply`, `speech`): giữ island, không cắt TTS khi cây bị unmount do tác nhân phụ.
- Chưa làm (cần quyết định, xem dưới): guard ghi hình dừng sau 3 lần poll "không overlay" (~2,1 s); hồ sơ họp ẩn pill Pomodoro (`profile-policy.ts:83`); Camera Mirror dừng khi thu; kéo vào pill đang thu chưa tự bung.

## Đã chạy thật

- ✅ `npm run typecheck` sạch. ✅ `npm run build` OK.
- ✅ e2e `s9-live-hold.mjs` (app Electron cô lập, thoát êm bằng `Browser.close`): TRƯỚC sửa 8/15 (Live chết/ẩn ở ghim mềm khi rời chuột, bấm ngoài, thông báo, quyền, Orb quay lại; ghim cứng khi Orb quay lại). SAU sửa: tất cả 6 tác nhân × ghim cứng, 5 tác nhân × ghim mềm, + Esc, + hết ân hạn 60 s (`S9_FULL=1`), + hộp quyền trên màn Live, + nháp khi gõ: OK. (Hộp quyền trên màn "đang cài giọng" lúc đầu bị thiếu — đã sửa, chạy lại `S9_ONLY=perm` OK.)
- ✅ vitest vùng của tôi + cổng chất lượng: `tests/core assistant-ui voice orb smart controls work barge design-gates a11y integrate rails` 1155/1156 → sửa 1 test sai của chính tôi (smart fullscreen) → `tests/smart` 104/104. Quét thêm `i18n island-css permq game qa functional dock-smart profiles shelf-ui settings-ui hardening`: 2097 đạt; 1 lỗi `qa/fuzz/la-core` chỉ khi chạy chung (quá tải), chạy riêng 18/18 (không thuộc phần tôi). `scripts/i18n-check.mjs`: 0 lỗi.

## ⚠️ Cần người thật thử (không bơm được qua CDP)

1. **Mic/loa thật**: bật Live, nói chuyện, rồi: rê chuột ra ngoài island, nhấn sang cửa sổ khác, nhận thông báo → Live phải chạy tiếp, island không thu.
2. **Toàn màn hình**: bật Live, mở video/game toàn màn hình → Orb hiện, vẫn nghe/nói; thoát toàn màn hình → island trở lại, Live còn.
3. **Im lặng**: im ~4 phút 15 s → thấy dòng cảnh báo đếm ngược; nói lại → huỷ cảnh báo.
4. **Hotkey thu island** khi đang Live → thành Orb, không mất Live (hotkey toàn cục không bơm được qua CDP).
5. Ngắt mạng ngắn giữa Live → phụ đề báo lỗi nhẹ, Live vẫn sống.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

- `App.tsx` và `src/main/index.ts` dùng chung với h-ram: tôi chỉ chạm đoạn thu/hold/fullscreen/orb-report (xem các dòng ở bảng). Khi gộp, giữ `requestCollapse`, `holds`, `keep/holdOpen`, `applyFullscreen` mới.
- Hai tệp ngoài vùng liệt kê nhưng sửa rất nhỏ: `src/main/window.ts` (`setKeepAliveWhenHidden`, handler "hide") và `src/main/modules/pomodoro.ts` (thứ tự chuông).
- `src/renderer/global.d.ts`: `onCollapse(cb: (why?: string) => void)`; `tests/controls/feature.test.ts` đổi kỳ vọng `["collapse","capture"]`.
- i18n mới (vi+en): `assistant.idleWarn`, `assistant.liveErrKeep`, `assistant.livePerm`; `idleStop` mở rộng. CSS mới dùng token `--ai-*` ở `assistant.css`.

## Quyết định sản phẩm cần người dùng

1. Ngưỡng im lặng Live mặc định 5 phút (cảnh báo 45 s): giữ? có đưa thành cài đặt?
2. Esc kết thúc Live — hay chỉ dừng AI đang nói?
3. Thu island chủ ý (hotkey) khi đang Live ⇒ sang Orb (nay) hay kết thúc Live?
4. Island giữ mở khi còn hold + ân hạn 6 s sau khi hết (nháp 90 s): đủ chưa?
5. Game + Live + ghim mềm: island vẫn hiện (chỉ toàn màn hình mới ép Orb) — chấp nhận?
6. Toàn màn hình + Live khi smart bị tắt: island vẫn hiện (không có Orb để đẩy sang).
7. Chuyển tab trong Expanded vẫn kết thúc Live (hành động người dùng): có muốn giữ Live nền?
8. Guard ghi hình dừng sau ~2,1 s; đề xuất 10 lần poll cho ghi hình. Hồ sơ họp nên đừng ẩn Pomodoro (thêm `pomodoro` vào `MEETING_TOOL_MODULES`). Camera Mirror có nên tiếp tục khi thu? Kéo-thả vào pill đang thu có nên tự bung?
