# Tương tác laptop (ui-input, M7 / Prompt 11.5 và 11.7)

Nhánh `feat/ui-input`. Vùng: `src/core/gestures.ts`, `src/renderer/input/**`, `src/main/input/**`, `src/main/features/input.ts`, `src/renderer/styles/input.css`, `tests/input/**`.

## Đã làm

### Lõi cử chỉ (thuần) — `src/core/gestures.ts`
- `createWheelRecognizer`: từ chuỗi `wheel` (dx, dy, deltaMode, thời gian) nhận ra
  - vuốt hai ngón ngang → `swipe-tab` (±1), vuốt xuống → `expand` (chỉ khi đang thu), vuốt lên → `collapse` (chỉ khi đang mở rộng);
  - cuộn chuột đổi âm lượng (`volume` ±5%/nấc, tối đa 3 nấc/lệnh, cách nhau ≥ 45 ms, nấc dư được dồn rồi phát qua `flush`, trần dồn 6 nấc) CHỈ khi `overMusic`.
- Chống quán tính touchpad Windows: cộng dồn trong cửa sổ trượt 240 ms; sau khi bắn thì KHÓA tới khi im ≥ 160 ms và đã qua ≥ 350 ms (hoặc giới hạn cứng 1,8 s, không khóa vĩnh viễn). Có ngưỡng 140/110 px và yêu cầu trục trội gấp 1,6 lần.
- Phân biệt chuột có nấc / touchpad (`isNotchWheel`): deltaMode dòng/trang, hoặc bội của 100/120 không có deltaX; một mẫu "giống nấc" ngay sau mẫu touchpad (< 30 ms) vẫn là touchpad. `ctrl`+cuộn (chụm zoom) bị bỏ qua.
- Chỉ nhận khi `overIsland`; sai thì quên trạng thái. Đầu vào NaN/Infinity và đồng hồ đi lùi không làm hỏng.
- Trên khối nhạc, cuộn DỌC dành cho âm lượng (không mở/thu); vuốt NGANG vẫn đổi tab.
- `createTouchRecognizer` (pointer events, chỉ `touch`/`pen`): nhấn giữ yên 450 ms → `peek`; kéo dọc ≥ 40 px → mở/thu; kéo ngang ≥ 56 px → đổi tab; hai ngón (chụm) hủy cả lượt.

### Renderer — `src/renderer/input/`
- `useIslandGestures({ enabled, gestures, expanded, reverse, onSwipeTab, onExpand, onCollapse, onVolume, onPeek, isMusicZone })` → `{ ref }` gắn vào gốc island. Không giành quyền của danh sách đang cuộn (`scroll-guard.ts`: wheel thuộc vùng cuộn bên trong còn cuộn được thì cả đợt, kể cả quán tính, không phải cử chỉ; chạm vào vùng cuộn/ô nhập/thanh trượt thì không tính cử chỉ cảm ứng). Cử chỉ cảm ứng đã bắn thì nuốt cú click đi kèm.
- `dock-nav.ts` (thuần): `dockNavInit/Sync/Key`, `tabIndexOf` — roving tabindex: mũi tên trái/phải (RTL, dock dọc, quay vòng hoặc không), Home/End, Enter/Space, Esc; bỏ qua nút bị tắt; phím có Ctrl/Alt/Meta không bị nuốt. Hook `useDockNav(items, selectedId, { onActivate, onEscape })` trả `containerProps` + `itemProps(id)`.
- `key-registry.ts` (thuần) + `useScreenKeys(scope, bindings)` (trong `keys.ts`): phím chữ cho hành động chính của từng màn hình, PHÁT HIỆN TRÙNG (trong scope, với scope `global`, với phím dành riêng như Enter/Esc/mũi tên), chỉ nhận phím đơn không kèm Ctrl/Alt/Meta và không khi đang gõ chữ/IME. Trả danh sách `KeyConflict`; phím bị từ chối không hoạt động.
- `KeyHints` + `useActiveKeyHints`: dải gợi ý phím (dock + phím chữ màn hình hiện tại).
- `useFocusMode(onChange)` + `fetchInputStatus()` + `inputInvoke`: nối với `input:*`.
- `InputSettings` (cử chỉ bật/tắt, vùng nóng rộng/cao/độ trễ, phím tắt focus có phát hiện trùng với các phím tắt khác và cảnh báo khi bị ứng dụng khác chiếm). Dùng `Card`/`Toggle`/`Slider` của `design/` và `HotkeyInput` hiện có.
- `i18n.ts` (vi + en, namespace `input`), `model.ts` (đọc/kẹp `UiSettings.gestures/hotzone/focusHotkey`, bản vá luôn gửi cả nhóm), `styles/input.css` (tiền tố `inp-`, chỉ token).

### Main — chế độ "tập trung vào island"
- `src/main/input/focus-mode.ts`: `decide` (THUẦN, máy trạng thái idle → entering → active) + `createFocusMode(ports)` (lớp mỏng, cổng giả được). Quy tắc không cướp focus:
  1. chỉ vào khi chủ động (phím tắt/IPC từ cửa sổ của chính app), island đang hiện, đã qua 400 ms từ lần thoát trước, và không đang vào dở;
  2. sau `setFocusable(true)+focus()` phải XÁC NHẬN `isFocused()` trong ≤ 700 ms, không được thì khóa lại ngay và KHÔNG đụng ứng dụng khác;
  3. mất focus (`blur`) = người dùng đã chọn chỗ khác → chỉ khóa lại, KHÔNG kéo cửa sổ cũ lên;
  4. Esc / phím tắt lần nữa / IPC / hết giờ → trả focus cho cửa sổ cũ CHỈ KHI island vẫn đang giữ focus, rồi `focusable:false`; island bị ẩn thì không trả;
  5. watchdog: nhàn rỗi quá 45 s (phím bấm làm mới) hoặc quá 5 phút thì tự trả; bất biến "≠ idle ⇒ có đồng hồ canh" được test bằng chuỗi sự kiện ngẫu nhiên.
- `src/main/input/foreground-win.ts`: PowerShell sống lâu (C# biên dịch một lần) với giao thức có id: `fg` (HWND foreground), `raise <hwnd>` (SetForegroundWindow → AttachThreadInput → mẹo Alt cuối cùng). Dựng sẵn khi phím tắt được đặt; không có phím tắt thì KHÔNG có tiến trình nào. Cần tiến trình riêng vì `src/platform` không có lệnh đọc foreground và nằm ngoài vùng.
- `src/main/input/input-service.ts`: đăng ký phím tắt (idempotent, tự đăng ký lại nếu ai đó gọi `unregisterAll`), IPC có kiểm người gọi (chỉ cửa sổ island/Cài đặt) và whitelist lý do.
- `src/main/features/input.ts`: feature theo mẫu `perm.ts`; kênh `input:focusIsland`, `input:releaseFocus`, `input:status`; sự kiện main → island `input:focus` `{ on }`. Gắn `before-input-event` (Esc = thoát, phím khác = làm mới nhàn rỗi), `blur`, `hide`, `closed` vào cửa sổ island; không tốn gì khi đang nghỉ.

## Đã chạy (thật)
- ✅ `npx vitest run tests/input` — 118 test, 7 file (lõi cử chỉ 33, dock-nav 10, key-registry 12, focus-mode 31 gồm chuỗi ngẫu nhiên 300 lượt, foreground-win 6, input-service 12, ui-model 14).
- ✅ `npm run typecheck` (main + renderer).
- ✅ Chạy riêng `tests/integrate/cross-check`, `tests/rails/{i18n,ipc-registry,ownership}`: xanh (chưa có phần tích hợp nên chỉ xác nhận không gây hỏng).
- ✅ Tiến trình PowerShell `foreground-win` chạy thật trên máy này: đọc HWND foreground (~0,9 s lần đầu, 0 ms các lần sau), `raise` cửa sổ hiện tại → `ok`, HWND không tồn tại → `gone` (false).

## Chưa chạy / giới hạn thật thà
- ⚠️ CHƯA thử trong Electron thật: `setFocusable(true)+focus()` sau phím tắt toàn cục có được Windows chấp nhận không (Windows có thể chặn `SetForegroundWindow` của tiến trình không phải foreground). Nếu bị chặn thì island không nhận focus, `confirmEntered` thất bại sau 700 ms, island khóa lại và không đụng ứng dụng khác (đã test bằng cổng giả). Người tích hợp cần thử bằng tay một lần: đặt phím tắt → mở Notepad → bấm phím → island nhận phím mũi tên → Esc → Notepad lại gõ được.
- ⚠️ Chưa thử wheel/touchpad/cảm ứng thật. Ngưỡng và hệ số quán tính dựa trên mô hình ~60 Hz của Precision Touchpad Windows; cần chỉnh bằng thiết bị thật nếu thấy khó/nhạy. Hướng cuộn phụ thuộc cài đặt "Down motion scrolls" của Windows mà trình duyệt không cho biết: mặc định coi ngón đi XUỐNG thì deltaY < 0 và ngón đi TRÁI thì deltaX > 0; hook có `reverse: { x, y }` nhưng `UiSettings` chưa có trường lưu lựa chọn này (xem yêu cầu 9).
- Giới hạn của Electron/Windows: sự kiện `wheel` chỉ đến cửa sổ island khi nó đang bắt chuột (`island:hit = true`). Khi viên thuốc ở chế độ xuyên chuột (`passThrough` + pill) wheel đi tới cửa sổ bên dưới nên cử chỉ và cuộn âm lượng không hoạt động ở trạng thái đó (đây cũng là cách tránh xung đột với Windows). Cử chỉ chụm/ba-bốn ngón của Windows không tới ứng dụng, không thể nhận. Điều khiển hai ngón dọc trong lúc con trỏ ở ngoài island không bao giờ được nhận (đúng yêu cầu).
- Cảm ứng: để `pointermove` không bị trình duyệt hủy (pan), phần tử nhận cử chỉ cảm ứng cần lớp `inp-touch-surface` (`touch-action: none`); KHÔNG đặt lên vùng cuộn.
- `UiSettings.hotzone` mới có phần cài đặt (UI + kẹp giá trị); NGƯỜI TIÊU THỤ (logic rê mép trên mở island) nằm ngoài vùng này (hiện hover do `App.tsx`/pointer-watch xử lý, vùng nóng theo `placement`/`island` agent).
- Không có tiếng/rung (ui-input không sở hữu `haptics`).
- Phím chữ chỉ có tác dụng khi island đang nhận bàn phím (chế độ tập trung hoặc ô nhập đã xin focus), vì cửa sổ `focusable:false` không nhận phím — đây là chủ ý.

## API tóm tắt
```ts
import { useIslandGestures, useDockNav, useScreenKeys, KeyHints, useFocusMode, InputSettings } from "./input";
const g = useIslandGestures({ enabled, gestures: ui.gestures, expanded, onSwipeTab: (dir) => …, onExpand, onCollapse, onVolume: (deltaPct) => …, onPeek });
<div ref={g.ref} className="inp-touch-surface"> … <div data-gesture-zone="music">…</div></div>
const nav = useDockNav(items, view, { onActivate: setView, onEscape: collapse });
useScreenKeys("media", [{ id: "mute", key: "m", label: t("media.mute"), run: toggleMute }]);
```
Main: `applyFocusHotkey()` (xuất từ `features/input.ts`); IPC `input:focusIsland` → `{ ok, phase, reason? }`, `input:releaseFocus("escape"|"ipc")`, `input:status` → `{ supported, hotkey, registered, failed, phase }`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. `src/main/features/index.ts`: `import * as input from "./input";` và `{ id: "input", prefixes: ["input:"], register: input.register }`.
2. `src/main/preload.ts`: thêm `"input"` vào `NAMESPACES` (để `window.island.input.invoke/on` có; `useFocusMode` cần `on("focus")`). `src/renderer/global.d.ts`: thêm `"input"` vào `IslandNsName`.
3. `src/renderer/i18n.ts`: `import input from "./input/i18n";` rồi thêm `input` vào `NAMESPACES` (khóa dùng `t("input.…")`; trong vùng này dùng `useInputT()` nên không bắt buộc).
4. Fragment `ui` (UiSettings, `settings-fragments/ui.ts` + `FRAGMENTS`): `validate` phải nhận `gestures` (3 bool), `hotzone` (kẹp theo `HOTZONE_LIMITS` trong `src/renderer/input/model.ts`: rộng 120–800, cao 2–24, trễ 0–600), `focusHotkey` (`""` hoặc `isValidAccelerator`, từ `src/core/hotkey.ts`). Feature `input` đọc `settings.features.ui.focusHotkey`; chưa có fragment thì phím tắt luôn tắt.
5. `src/main/app/hotkeys.ts`: ở CUỐI `registerHotkeys()` gọi `applyFocusHotkey()` (import từ `../features/input`), vì hàm này gọi `globalShortcut.unregisterAll()` (cũng là đường của `hotkeys:resume`). Feature tự đăng ký lại sau mỗi lần lưu cài đặt (trễ 150 ms) nhưng `resume` thì cần dòng này.
6. `App.tsx` (nối cử chỉ + chế độ tập trung):
   - `const g = useIslandGestures({ enabled: !!snap, gestures: ui.gestures, expanded, onSwipeTab: (d) => setView(neighbourTab(view, d)), onExpand: () => setPinned(true), onCollapse: () => { setPinned(false); setHoverOpen(false); }, onVolume: (d) => adjustMasterVolume(d), onPeek: () => …peek })` rồi `<div ref={g.ref}>` ở gốc island (hộp `boxRef`); thêm `inp-touch-surface` cho viên thuốc/thanh tiêu đề.
   - `adjustMasterVolume(d)`: đọc `controls:state` → `audio.master.level`, gửi `controls:cmd { type: "volume", level: clamp(level + d, 0, 100) }` (cùng lệnh `ControlsTab` đang dùng).
   - `useFocusMode((on) => { if (on) { focusPinned.current = !pinnedRef.current; setPinned(true); } else if (focusPinned.current) { focusPinned.current = false; setPinned(false); } })` và vẽ `<KeyHints visible={active} />` dưới dock.
7. Khối nhạc trên viên thuốc/trang chủ (ui-island/ui-media): thêm `data-gesture-zone="music"` vào phần tử khối nhạc để cuộn đổi âm lượng nhận ra nó (hoặc truyền `isMusicZone`).
8. Dock trong `Expanded.tsx` (ui-island): `const nav = useDockNav(items, view, { onActivate: setView, onEscape: collapse })`, đặt `{...nav.containerProps}` lên thanh dock và `{...nav.itemProps(id)}` lên từng nút (giữ `aria-label`/`IconButton`). Màn hình nào có hành động chính thì gọi `useScreenKeys("<màn hình>", [...])` (ControlsTab hiện có `keyAction` riêng, có thể giữ).
9. (Tùy chọn) `UiSettings` thêm `gestures.reverseX/reverseY?: boolean` nếu muốn người dùng đảo chiều cuộn; hook đã nhận `reverse`.
10. `src/renderer/Settings.tsx`/`settings-tabs/**` (ui-settings): đặt `<InputSettings lang settings setFeature setMsg />` vào trang Giao diện hoặc Phím tắt.
11. `src/main/app/windows.ts#keyboard(take)` và `index.ts` `blur` → `setFocusable(false)` vẫn giữ nguyên, hoạt động cùng chế độ này (chế độ tự khóa lại bằng chính `lock()` nên không xung đột). Esc trong island vẫn gửi `collapse` như cũ; feature này chạy song song để trả bàn phím.
