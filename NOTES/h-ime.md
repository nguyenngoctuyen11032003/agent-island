# h-ime — Enter lúc đang soạn chữ (IME) trong mọi ô nhập của renderer

Nhánh `feat/h-ime`. Vùng: `src/renderer/**` (chỉ thêm guard IME) + test.

## Vấn đề
Bộ gõ (Telex/VNI, CJK) dùng Enter để chốt chữ đang soạn. Ô nào coi Enter là "gửi/xác nhận/bắt đầu" mà không chặn thì chữ chưa chốt bị gửi sớm hoặc mất ký tự cuối.
Đã đo thật trước khi vá (CDP, vô hiệu guard ở ô tác vụ Tập trung): Enter lúc đang soạn **bắt đầu phiên tập trung ngay** (`isComposing=true` ở keydown).

## Helper dùng chung: `src/renderer/i18n/ime.ts` (mô-đun có sẵn, mở rộng)
- `isImeKey(e)`: `isComposing` (cả `e.nativeEvent`), `keyCode === 229`, `key === "Process"`, **hoặc vừa `compositionend` trong cùng nhịp sự kiện**.
- `isRealKey(e, key = "Enter")`: phím `key` là hành động thật = `e.key === key && !isImeKey(e)`.
- Cờ "vừa chốt chữ": một lắng nghe `compositionend` ở pha capture trên `document` (cài khi nạp mô-đun, mỗi cửa sổ có bản riêng), giữ cờ đến hết nhịp (`setTimeout 0`).
  Chromium phát keydown (isComposing=true, 229) rồi mới compositionend; WebKit/biến thể phát compositionend trước, keydown Enter sau với isComposing=false:
  cả hai đều không kích hoạt. Enter thật của người dùng luôn đến ở nhịp sau nên không bị chặn nhầm.
- `installImeTracking(target)` (cho test), `justEndedComposition()`, `resetImeState()` (chỉ test).
- `assistant/compose-keys.ts › shouldSubmit`, `launcher-ui.ts › isComposing`, `launcher/model.ts › lncKey` cùng hỏi `justEndedComposition()` (mỗi nơi 1 dòng) nên Composer.tsx/Launcher.tsx không phải sửa (tránh đụng PR #121).

## Liệt kê mọi chỗ xử lý phím Enter trên `src/renderer/**` và cách xử lý
Ô văn bản (cần IME), đã vá bằng `isRealKey`/`isImeKey`:
| Tệp | Ô |
|---|---|
| `AgentsTab.tsx` | ô giao việc cho agent (1 chỗ; chỗ thứ 2 là hàng `li` không phải ô văn bản, xem dưới) |
| `focus/FocusView.tsx` | ô tác vụ Tập trung (Enter bắt đầu/lưu) — **đã đo thật là lỗi** |
| `ent/EntSettingsView.tsx` | thêm môn học |
| `la-int/ci/CiSettings.tsx` | ô cấu hình CI |
| `launcher/LauncherSettings.tsx` | thêm đường dẫn |
| `live/LiveSettings.tsx` | cổng |
| `notes/NotesPanel.tsx` | ghi chú (Ctrl+Enter) |
| `notes/NotesSettings.tsx` | thư mục ghi chú |
| `perm/SafeListView.tsx` | thêm lệnh an toàn |
| `priv/WipeDialog.tsx` | gõ từ xác nhận xóa dữ liệu |
| `profiles/settings/AppList.tsx` | thêm ứng dụng |
| `quick/QuickSettings.tsx` | thư mục lưu nhanh |
| `ToolsTab.tsx` | ghi chú nhanh (Ctrl+Enter) |
| `settings-ui.tsx` (2 chỗ) | ô số / ô chữ: Enter = bỏ focus (chốt); thêm Escape qua `isRealKey(e,"Escape")` |
| `settings-tabs/assistant-core.tsx` | ô khóa API (kiểu mật khẩu: IME ít gặp nhưng dùng chung cho đồng nhất) |
Đã có guard một phần, nâng lên helper chung (thêm `keyCode 229` + cờ vừa chốt): `assistant/ModelPicker.tsx` (ô tìm model: Enter chọn), `assistant/Drawer.tsx` (đổi tên cuộc trò chuyện), `settings-chrome.tsx` (tìm kiếm Cài đặt), `design/components.tsx` (SearchField `onSubmit`), `agents/SessionList.tsx` (đổi tên phiên).
Đã đúng sẵn, giữ nguyên: `assistant/Composer.tsx` (qua `shouldSubmit`), `Launcher.tsx` (qua `lncKey`), `InboxTab.tsx` (Esc/mũi tên, có `composing` ref), `onboarding/parts.tsx` (mũi tên).
Không phải ô văn bản (nút/hàng; không có IME, đổi sang `isRealKey` chỉ để bộ đếm về 0 và dùng một kiểu viết, hành vi y hệt): `AgentsTab.tsx` hàng đã kết thúc, `HotkeyInput.tsx` (nút ghi phím), `launcher/LauncherParts.tsx` (hàng kết quả), `Notice.tsx` (nút giữ để xác nhận, keydown + keyup), `Pill.tsx` (nút media).
Không đụng (không bắt Enter trên ô văn bản): `input/keys.ts` + `dock-nav.ts` (bỏ qua đích có thể sửa: `isEditableTarget`), `inbox/keys.ts` (`inField` trả null), `ent/StudyView.tsx` (chỉ khi `target === currentTarget`, thẻ lật), `a11y/useFocusTrap.ts` (chỉ Tab), `Settings.tsx`/`AssistantView.tsx` listener toàn cục (Ctrl+F, Ctrl+/, Esc), `input/key-registry.ts` (đã loại `isComposing` và ô sửa được). Không có `contentEditable` trong renderer.

Bộ đếm `tests/i18n/ime-baseline.json`: **20 tệp / 24 chỗ → 0 tệp / 0 chỗ** (không nới; `files: {}`).
Lưu ý PR #121 (`feat/integ-final`) đụng `Composer.tsx`, `Settings.tsx`, `AssistantView.tsx`, `onboarding/parts.tsx`: **không sửa** các tệp này.

## Test
- `tests/i18n/ime-enter.test.ts` (8 ca) + `tests/i18n/ime-harness.ts`: repo không có jsdom/react-test-renderer, nên dựng khung hook giả (dispatcher của React) để gọi THÀNH PHẦN THẬT lấy props `onKeyDown/onChange` thật.
  Chuỗi: `compositionstart` → Enter (isComposing, 229) → Enter (isComposing=false, 229) → `compositionend` → Enter ngay trong nhịp (kiểu WebKit) → [nhịp sau] Enter thật. Ba Enter đầu KHÔNG kích hoạt, Enter cuối kích hoạt đúng 1 lần.
  Áp cho `Composer` (chat trợ lý), `SearchBox` (Cài đặt), `AddCommandForm` (an toàn). Cộng test helper thuần (`isImeKey`, `isRealKey`, cờ vừa chốt, gỡ lắng nghe) và `shouldSubmit` dùng chung cờ.
- Bộ đếm `tests/i18n/ime.test.ts` giữ nguyên mã, baseline về 0.
- Đã chạy: `tests/i18n`, `tests/launcher-ui*`, `tests/assistant-ui`, `tests/design`, `tests/agentx`, `tests/perm-rules`, `tests/a11y`, `tests/design-gates`, `tests/integrate`, `tests/rails`, `tests/notes`, `tests/ent-ui`, `tests/priv`, `tests/quick`, `tests/inbox-ui`, `tests/input`, `tests/onboarding`, `tests/settings-ui`, `tests/launcher-v2`, `tests/focus`, `tests/agents`: đều xanh (đợt đầu 1382, đợt hai 2001 test; sau đó chạy lại i18n + launcher + assistant-ui: 465 xanh). `npm run typecheck` sạch.

## Chạy thật qua CDP (app build trong worktree, môi trường cô lập)
`node tests/i18n/manual/ime-enter-probe.mjs` (`Input.imeSetComposition` → `Input.dispatchKeyEvent` Enter → `Input.insertText` chốt → Enter thật). Chạy vi, 2 lần liên tiếp: **8/8 đạt**.
| Ô | Enter lúc đang soạn | Enter thật sau chốt |
|---|---|---|
| Chat trợ lý (`textarea.ai-input`) | 0 tin gửi (keydown `isComposing:true`) | 1 tin của người dùng |
| Tập trung › tác vụ (`#fcs-task-input`) | không bắt đầu (`.fcs-now-task` = 0) | bắt đầu (= 1) |
| Cài đặt › tìm kiếm (`.sx-in`) | trang giữ "Chung", không mở kết quả | mở kết quả đầu ("Thông báo & tập trung") |
Đối chứng âm: bỏ guard ở ô tác vụ Tập trung rồi build lại → probe **FAIL** (Enter lúc đang soạn đã bắt đầu phiên). Khôi phục guard, build lại, đạt.
Chưa chạy: bản `--lang en` của probe (mã hóa không phụ thuộc ngôn ngữ; ô tìm kiếm Cài đặt vẫn dùng chuỗi vi ở probe cũ).

## Giới hạn
- `Input.dispatchKeyEvent` qua CDP không phát được thứ tự "compositionend trước keydown" của WebKit; ca đó chỉ được kiểm ở test đơn vị (cờ vừa chốt), không ở app thật. Electron là Chromium nên thực tế là keydown `isComposing=true`/229 trước.
- Số bộ gõ thật (Unikey/EVKey, Microsoft Vietnamese IME) chưa thử bằng tay; Unikey/EVKey không dùng composition nên vốn không bị.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
- Gộp với PR #121: không trùng dòng với các sửa ở đây (không sửa Composer/Settings/AssistantView/onboarding). Nếu sau này thêm ô nhập mới có Enter: dùng `isRealKey(e)` từ `src/renderer/i18n/ime.ts`; bộ đếm sẽ chặn nếu quên.
