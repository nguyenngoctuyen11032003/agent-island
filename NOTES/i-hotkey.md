# Gói I — Phím tắt "Trò chuyện với AI (bóng)" (`feat/i-hotkey`)

## Đã làm
- Phím tắt toàn cục mới `orbChatHotkey`, mặc định **Ctrl+Alt+Shift+O** (Ctrl+Alt+Space là của Launcher; K/G/W đã dùng). Nhấn: island KHÔNG bung; hiện Orb ở chỗ hợp lý với **phiên MỚI trống** (lịch sử cũ vẫn trong danh sách), bật Live giọng nếu có — không có giọng thì ô nhập gọn cạnh Orb. Nhấn lần nữa = thu Orb (phiên đã lưu). Nhấn khi Live đang chạy ở phiên khác = dừng Live cũ, sang phiên mới.
- Cài đặt (Settings → Phím tắt/Trợ lý): bật/tắt, đổi phím (HotkeyInput có kiểm tra xung đột, cảnh báo phím hệ thống/phổ biến `core/hotkey-reserved.ts`, nút "Đặt lại mặc định" và xóa), tùy chọn "tự nghe". Fragment `orbchat` (enabled/hotkey/listen), có trong xuất/nhập cấu hình; i18n vi/en; `docs/user-guide.md` có mục phím tắt.
- Phím hiển thị trong tooltip nút Live (Composer) và tooltip Orb, và trang trạng thái phím tắt.
- Orb nâng cấp: chế độ chat — sóng sonar theo biên độ âm khi nghe, gợn khi nói, trạng thái nghe/nghĩ/nói/lỗi rõ; bong bóng phụ đề tự mờ (`OrbBubble`, `orbchat.css`): xuất hiện/biến mất 200 ms (reduced-motion: 120 ms chỉ opacity), token màu, forced-colors, `role=status`, phụ đề có `sens`. Không có vòng lặp nào trong bong bóng; vòng lặp Orb dừng khi ẩn.
- Thu Orb khi Live kết thúc (dừng chuẩn qua `requestEndLive`/`announceActivityEnd`); câu "kết thúc đi" của i-live sẽ đi qua đường dừng chuẩn này (mình KHÔNG viết `voice-end-intent.ts`).

## Bằng chứng đo được
- `npm run typecheck` sạch; `node scripts/i18n-check.mjs` 54 từ điển/4741 khóa, 0 lỗi.
- Vitest: `tests/orb-chat` 27/27 (mới), orb geometry/controller/model có thêm ca chat; nhóm design-gates/priv/orb/orb-chat/a11y/settings-ui/hotkeys/cfg 42 file/656 test đạt; chạy toàn bộ trước đó 612 file đạt (1 file claude-live flake khi tải song song, chạy riêng 16/16 đạt).
- E2E cô lập `node scripts/e2e/run.mjs --only s12`: **35/35** (3 lần liên tiếp đạt trước khi sửa nhỏ + 1 lần sau cùng): phím đăng ký thật, cửa sổ 660→352 px, hội thoại 0→1→2 riêng biệt, phiên 2 trống, Esc đóng, chế độ giọng + thay Live, không ngoại lệ JS, thoát êm qua CDP.
- Ảnh chuẩn: `NOTES/img/orb-chat-states.png` (8 ô: nghe nhỏ/to, nghĩ, nói, lỗi mic, ô nhập, tiếng Anh bên trái, reduced-motion) — đã xem bằng mắt.

## ⚠️ Nợ / lưu ý
- Ô nhập dự phòng (không có giọng) **chỉ dùng bàn phím**: hit-test chuột không được sửa (cấm), vòng tròn orb là vùng bấm duy nhất. Có thể thêm `|| orbChatHit(e)` vào hit-test sau.
- Chưa thử mic/TTS thật, chưa nhấn phím bằng tay thật (e2e gọi qua `hotkeys:test`/sự kiện DOM `ai:orb-chat`); chưa đo CPU nhàn rỗi bằng số (thiết kế: không vòng lặp khi ẩn).
- e2e: khi con trỏ thật nằm trên vùng island, island tự mở (hover) — assertion chỉ kiểm "không ghim cứng, không `.ai-live`".
- Chưa có `voice-end-intent` (i-live): bóng chat tự đóng khi Live kết thúc (watch `liveOn` true→false + `handleEnd`). Ở chế độ chữ nếu TTS đang nói lúc đóng, hold `speech` có thể giữ ≤1,5 s.
- Fragment `orbchat` cố ý không có `dataNotice` (cổng `tests/priv/sources` yêu cầu mỗi dataNotice phải có nguồn).

## Merge vào `src/renderer/App.tsx` (i-live sở hữu) — các mảnh nhỏ, đúng như đã sửa
1. import `OrbBubble, orbChatOpenNow, useOrbChat, useOrbChatOpen, type OrbChatCtl` (từ `./orb`) và `parseOrbChatSettings` (`../core/orb-chat`).
2. `const ocOpen = useOrbChatOpen(); const ocRef = useRef<OrbChatCtl|null>(null);`
3. `orbWanted = … || liveOrb || ocOpen`; `useOrb(..., ocOpen)` (đối số thứ 4 `chat`).
4. `leaveOrb` và `expandFromOrb` gọi `ocRef.current?.release()`.
5. `setPinner(() => { if (!orbChatOpenNow()) setPinned(true); })`.
6. `onActivityEnd` dòng đầu: `if (ocRef.current?.handleEnd(why)) return;`.
7. Sau khi có `act`: `const live = …; const oc = useOrbChat({ settings: parseOrbChatSettings(snap?.settings.features?.orbchat), act, busyHold: live || isHeld(holds,"speech"), prepare: () => { setView("assistant"); setForceClosed(false); setNoticeOpen(false); } }); ocRef.current = oc;`
8. `assistantHot` thêm `|| ocOpen`; effect hẹn về view-home thêm `&& !ocOpen` (+ dep).
9. `treeUp` ref và `cmode = orb.view.disc ? (keepAlive && (!ocOpen || orb.view.orbShown || treeUp.current) ? "expanded" : "orb") : mode; treeUp.current = cmode === "expanded";`
10. `orbAttention` thêm `oc.status === "error" ? 3 : 0`.
11. `<OrbHost … chat={oc.open} side={orb.side} hint={oc.tip} />` và `{oc.open && orb.view.windowed && orb.view.orbMounted && <OrbBubble oc={oc} side={orb.side} />}`.

File dùng chung khác cần để ý khi gộp: `settings-fragments/index.ts` (thêm `orbchat` vào `FRAGMENTS`), `core/settings-export.ts` (`FEATURE_EXPORT.orbchat`, mục hotkeys), `assistant/AssistantView.tsx` + `liveBus.ts` + `Composer.tsx` (`requestLive({fresh})`, `requestEndLive`, `sendOrbText`, `liveHint`), `Settings.tsx`.

## Tệp thay đổi
Mới: `src/core/orb-chat.ts`, `src/core/hotkey-reserved.ts`, `src/main/settings-fragments/orbchat.ts`, `src/renderer/i18n/orbchat.ts`, `src/renderer/orb/{useOrbChat.ts,OrbBubble.tsx,orbchat.css}`, `tests/orb-chat/`, `scripts/e2e/scenarios/s12-orb-chat.mjs`, `scripts/visual/orb-chat-sheet.mjs`, `scripts/visual/orb-chat/`, `NOTES/img/orb-chat-states.png`.
Sửa: `core/{orb-geometry,settings-export}.ts`, `main/{app/hotkeys,app/windows,features/orb,placement/orb,settings-fragments/index}.ts`, `renderer/{App,HotkeyInput,Settings,settings-model,liveBus}.ts(x)`, `renderer/orb/{Orb,OrbHost,activity,bridge,index,model,useOrb}`, `renderer/assistant/{AssistantView,Composer}.tsx`, `renderer/settings-tabs/hotkey-status.tsx`, `renderer/profiles/settings/other-hotkeys.ts`, `renderer/settings.css`, `docs/user-guide.md`, tests orb (geometry/controller/model).
