# Tách `src/main/index.ts` (refactor thuần, không đổi hành vi)

Nhánh `feat/split-index`. `src/main/index.ts` từ 800 dòng còn 205 dòng; phần còn lại chuyển sang `src/main/app/` (mỗi file ≤ 95 dòng).

## Cấu trúc mới

| File | Nội dung |
| --- | --- |
| `app/context.ts` | `ctx` (trạng thái gán lại được: settings, island, settingsWin, tray, desktopRunning, sendTimer, wakeTimer, manualOpen, featureStatus, glassPreview, hotkeyFailed, fullscreenWatch), các singleton tạo ở mức module (store, broker, phone, launcherIndex, chatStore, shelf, usageTracker, contextBySession, transcripts, settingsListeners), `mods` + kiểu `Mods`, helper `log`, `modOn`, `dnd`, `inTempDir`, `DEV` |
| `app/modules.ts` | `initModules()`: dựng host + các module (media, calls, system, pomodoro, clipboard, assistant, schedule, power, voice, tts), `cleanTtsOut()`, `host.register` đúng thứ tự cũ, và `doubleCtrl` |
| `app/snapshot.ts` | `views`, `agentActivities`, `snapshot`, `pushState`, `codexOriginator`, `applyEnvelope` |
| `app/tray.ts` | `createTrayIcon`, `refreshTray`, `snooze`, `buildMenu` |
| `app/actions.ts` | `findOnPc`, `runAction` |
| `app/windows.ts` | `rendererUrl`, `hookJsSource`, `openSettings`, `keyboard`, `openAssistant`, `openLive`, `openVoice` |
| `app/hotkeys.ts` | `registerHotkeys` |
| `app/settings-apply.ts` | `clampInt`, `sanitize`, `systemLanguages`, `applySettings`, `syncBackground` |
| `app/enrich.ts` | `enrich`, `hooksStatus`, `endDeadCodexSessions` |
| `app/ipc-core.ts` | `registerCoreIpc()`: island:*, state:get, session:*, history:clear, perm:decide, menu:context, app:settings, app:quit, snooze, media:*, pomodoro:*, notes:*, clip:* |
| `app/ipc-assistant.ts` | `registerAssistantIpc()`: assistant:*, ChatController + `registerChatIpc`, schedule:*, app:icons, tts:*, voice:* (+ `ensureVoice`) |
| `app/ipc-settings.ts` | `registerSettingsIpc()`: system:snooze, settings:*, glass:preview, hotkeys:*, hooks:* |
| `app/ipc-shelf.ts` | `registerShelfIpc()`: shelf:*, launcher:*, phone:*, agent:launch, open:* |
| `index.ts` | khóa single-instance, `app.on(...)`, `app.setAppUserModelId/disableHardwareAcceleration/commandLine.appendSwitch`, `initModules()`, `boot()` (kèm các `setInterval`), `whenReady`, `window-all-closed`, `before-quit` |

## Điều chỉnh so với gợi ý (và lý do)

- **`initModules()` thay cho singleton tạo ở mức module.** Trước đây `host`/`mediaMod`/…/`ttsMod`/`doubleCtrl` được dựng SAU `app.setAppUserModelId`, `disableHardwareAcceleration`, `appendSwitch`. Nếu đặt chúng ở mức module của một file được import, chúng sẽ chạy trước các lệnh `app.*` (import được nâng lên đầu). Nên gom vào `initModules()` và gọi trong `index.ts` ngay sau `appendSwitch`; kết quả đặt vào đối tượng `mods` (`mods.host`, `mods.mediaMod`…). Các singleton tạo TRƯỚC khóa single-instance (settings, store, broker, phone, launcherIndex, chatStore, shelf, usageTracker…) vẫn tạo ở mức module trong `context.ts`, cùng thứ tự cũ.
- **Đường dẫn `__dirname`.** File ở `app/` nằm sâu hơn `index.ts` một cấp (`dist/main/main/app/`), nên `rendererUrl`, `hookJsSource`, `trayIconFile` thêm một `../` để trỏ đúng cùng thư mục như trước (`dist/renderer`, `hook/hook.js`, `build/tray/tray.png`).
- **Đổi tên biến cục bộ** `const ctx = contextOf(status)` trong `onStatus` thành `context` để không che đối tượng `ctx` dùng chung (không đổi logic).
- `fileIcons` (Map biểu tượng kệ) chỉ dùng trong nhóm `shelf:*` nên để cục bộ trong `registerShelfIpc()` (vòng đời giống cũ vì `ipc()` chỉ gọi một lần).
- `ipc()` chia làm 4 hàm gọi liên tiếp, các khoảng liền kề theo đúng thứ tự cũ: `app:icons` nằm trong nhóm assistant (vì liền sau `schedule:*`), `system:snooze` nằm đầu nhóm settings (liền trước `settings:get`).
- `snapshot()` lấy `settings`/`glassPreview` một lần ở đầu hàm (hàm đồng bộ, giá trị không đổi giữa chừng).
- Phụ thuộc vòng giữa các file `app/*` (snapshot ↔ tray ↔ windows ↔ settings-apply ↔ hotkeys…) chỉ dùng ở thời điểm gọi hàm; không có tham chiếu mức module khi nạp. Đã kiểm tra bằng cách nạp bản build với `electron` giả (xem bước 3).

## Bằng chứng không đổi hành vi

### 1. Danh sách kênh IPC / sự kiện / phím tắt / safeSend

Script trích (chuẩn hóa bỏ tiền tố `ctx.`/`mods.`) các mẫu: `h("…")`, `ipcMain.on/once/handle("…")`, `*.on/once("…")` (app, screen, webContents, island, tray…), `globalShortcut.*`, `reg(…)`, `safeSend(x, "…")`, `.send("…")`, `setInterval/setTimeout(`, `app.*(`, `screen/session/shell/Menu/Tray.*(`, `register*/create*/configure*/attach*(`. Chạy trên `index.ts` gốc (git HEAD) và trên `index.ts` + `app/**` mới:

- Trước: 186 dòng (67 `h(`, 1 `ipcMain.*`, 17 `.on/.once`, 4 `globalShortcut`, 5 `reg`, 16 `safeSend`, 3 `.send`, 8 timer, 16 `app.*`, 18 electron API, 31 gọi `register/create/…`).
- Sau: 186 dòng (sau khi bỏ riêng 8 dòng là tên 4 hàm `registerXxxIpc` mới: định nghĩa + lời gọi).
- `diff before.txt after.txt` → **rỗng** (IDENTICAL).
- Thứ tự đăng ký `h("…")`/`ipcMain.on("…")` giữ nguyên: so theo thứ tự xuất hiện, khác duy nhất là dòng `import { registerChatIpc }` ở đầu file gốc (import chuyển sang `ipc-assistant.ts`).
- Thứ tự các lệnh `app.*` trước `whenReady` ở `index.ts` giữ nguyên: `requestSingleInstanceLock`, `exit`, `on("second-instance")`, `on("web-contents-created")`, `setAppUserModelId`, `disableHardwareAcceleration`, `commandLine.appendSwitch`, rồi `initModules()` (thay cho khối dựng module cũ), `whenReady`, `on("window-all-closed")`, `on("before-quit")`.

Ngoài ra đã so từng dòng (bỏ thụt lề, `ctx.`, `mods.`, import) giữa file gốc và các file mới: chỉ khác ở khai báo (`export`, `let` → thuộc tính `ctx`, thuộc tính `mods`), đổi tên `ctx`→`context`, và 3 đường dẫn `__dirname`.

### 2. Typecheck và test

- `npm run typecheck`: sạch.
- `npx vitest run` (từ `D:\…`): 110 file, 1228 pass, 3 skipped (đúng như trước khi sửa).

### 3. Build và chạy

- `npm run build:main`: thành công, tạo `dist/main/main/app/*.js` (13 file).
- Nạp thử bản build trong Node với module `electron` giả (Proxy), `USERPROFILE/APPDATA` trỏ thư mục tạm: `index.js` nạp xong không lỗi ("undefined at load"), `initModules()` dựng đủ 12 mục `mods`, 4 hàm `registerXxxIpc()` chạy được và đăng ký 77 kênh (67 `h(` + `shelf:drag` + các kênh của `registerChatIpc`).
- **Chưa chạy được app thật 15 giây**: lúc kiểm tra tiến trình đang có `Agent Island.exe` của người dùng (bản cài ở `C:\Users\TUYEN\AppData\Local\Programs\Agent Island\`, 6 tiến trình). Theo quy tắc không giết/không tranh khóa single-instance nên dừng ở đây. Cần người dùng thoát app rồi chạy `npm run build` + `electron .` 15 giây để xác nhận cuối.

### 4. Tự rà diff

`git diff --stat`: `index.ts` −~600 dòng; 13 file mới trong `src/main/app/` (tổng ≈ 780 dòng). Mọi dòng logic là di chuyển nguyên văn, chỉ đổi `x` → `ctx.x`/`mods.x` và import/export.

## Lỗi quan sát được, KHÔNG sửa

1. **Bản thứ hai làm hại bản đang chạy:** `if (!gotLock) app.exit(0)` nhưng code mức module phía dưới vẫn chạy (không dừng). `initModules()` gọi `cleanTtsOut()` (xóa tệp giọng đọc tạm) và các singleton khác vẫn được dựng trong tiến trình sẽ thoát. Tương tự trước khi tách. Nên bọc phần còn lại sau `gotLock`.
2. **Handler IPC đăng ký trễ:** island được tạo và tải trang trước, rồi mới `await mods.host.sync(...)` và sau đó mới đăng ký IPC (`register*Ipc`). Renderer gọi sớm (`state:get`, …) có thể gặp "No handler registered".
3. `h("island:pinned", …)` là handler rỗng (không làm gì).
4. `hotkeys:pause` gọi `globalShortcut.unregisterAll()` nhưng không xóa `hotkeyFailed`; cảnh báo cũ còn tới lần `registerHotkeys()` kế tiếp.
5. Các `setInterval` trong `boot()` (trừ cái `pointer-out` có `.unref()`) không bị hủy ở `before-quit`.
6. Chú thích JSDoc "Giọng đọc tiếng Việt offline (Piper)…" đứng nhầm trên `let ensuring` (đúng ra thuộc về `ttsMod`); giữ nguyên vì không dọn dẹp.
