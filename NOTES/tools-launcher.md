# tools-launcher — Launcher M8 (Prompt 12.1): lõi + main

Nhánh `feat/tools-launcher`. Phần giao diện do agent `tools-launcher-ui` làm; hai bên chỉ gặp nhau ở hợp đồng `LauncherResponse` (`src/core/m8-types.ts`) và các kênh `lnc:*`.

## Đã làm

### Lõi thuần (`src/core/lnc-*.ts`, không import electron/node)
| File | Việc |
| --- | --- |
| `lnc-parse.ts` | `parseQuery`: `>` lệnh, `=` tính toán, và `t `/`n `/`m `/`c ` (MỘT chữ thường đứng đầu + khoảng trắng). "tm", "note", "calc", "c" một mình, "T shirt" vẫn là tìm kiếm. `parseMailDraft` (`to | subject | body`), `parseEventDraft` (giờ 3pm/15:00/15h30, ngày mai/thứ sáu/dd/mm, thời lượng "45 phút"/"for 2 hours"). |
| `lnc-units.ts` | `convertUnits`: độ dài, khối lượng, nhiệt độ (offset đúng), thể tích, dung lượng (KB/MB/GB… theo 1024), thời gian, tốc độ. `10 km to mi`, `5kg in lb`, `100f sang c`, `đổi 3 giờ ra phút`; vi + en, không dấu; "5 in in cm" tách đúng. |
| `lnc-zones.ts` | `parseZoneQuery`: `time tokyo`, `giờ london`, `mấy giờ ở new york`, `9am hanoi in tokyo`, `15h hà nội sang london` (Intl.DateTimeFormat, xử lý giờ mùa hè, báo lệch ngày). ~50 nhóm tên thành phố → IANA (có dấu/không dấu/viết tắt), nhận cả tên IANA. |
| `lnc-fuzzy.ts` | Tìm mờ cho danh sách nhỏ: `score` có sẵn + chữ cái đầu ("vsc") + gõ sai một chữ ("chorme"). |
| `lnc-frecency.ts` | Xếp hạng theo mức dùng, suy giảm theo thời gian (nửa đời 14 ngày), JSON cục bộ, ghi nguyên tử (tệp tạm + rename), xóa được; fs/đồng hồ/timer truyền vào. Cộng điểm tối đa 25/100 để đảo thứ tự giữa kết quả gần nhau, không át khớp tốt hơn. |
| `lnc-merge.ts` | `pickRows`: TỔNG ≤ 8, trần mỗi nhóm, giữ chỗ cho agent/web, thứ tự nhóm cố định (calc, units, zones, timer, draft, commands, apps, tasks, calendar, inbox, notes, clipboard, files, agent, web), tôn trọng `settings.sources`. |
| `lnc-commands.ts` | Lệnh island dạng dữ liệu (`ISLAND_COMMANDS`: mở 8 trang, DND bật/tắt, bắt đầu/hủy tập trung (`focus 45`), Cài đặt, mở/đóng island, dựng lại chỉ mục, xóa lịch sử Launcher, thoát) + `matchCommands`. |
| `launcher.ts` (đã có) | Giữ nguyên `calculate()` và mọi hàm cũ; thêm `scoreWords`/`isSubsequence` xuất ra và bỏ cấp phát trong chấm điểm (kết quả không đổi; `tests/launcher*.test.ts` cũ vẫn xanh). |

### Main (`src/main/launcher/**`, không import electron trừ `features/lnc.ts` và `launcher.ts`)
- `types.ts`: `LauncherProvider`, `LauncherHit`, **`LauncherDeps`** (xem mục tích hợp), `LauncherSource`.
- `engine.ts`: `createLauncherEngine(deps)` → `query(text, seq?)` / `run(id, {alt, confirm})` / `warm()` / `reset()`. Mỗi nguồn có hạn chót 300 ms + try/catch (nguồn lỗi/treo bị bỏ êm). Hành động nằm ở main; renderer chỉ biết id dòng của lần trả lời gần nhất (`q<seq>-<n>`), id cũ bị từ chối. Câu gõ cũ về muộn không ghi đè hành động của câu mới.
- `providers/`: apps (Start Menu), files (chỉ mục + loại tệp "images", "tài liệu …"), recent (thư mục Recent của Windows), commands, calc, units, zones, timer, agent, web, inbox/calendar/notes/clipboard/tasks (nhận qua deps), compose (`t `, `n `, `m `, `c `).
- `recent.ts`: đọc `%APPDATA%\Microsoft\Windows\Recent` (chỉ tên + mtime; bỏ lối tắt ảo `ms-…`).
- `channels.ts`: kiểm chặt tham số kênh + `checkHotkeyWith` (thuần, test được).
- `launcher-index.ts` (nâng cấp): `configure({indexFiles, folders, scanDrives})`, `resolveScanRoots`, `scanFiles` (lát ≤ 4 ms rồi `setImmediate`, hủy được, giới hạn 150k mục/độ sâu 9, bỏ node_modules/.git/Windows/Program Files/thư mục ẩn…), `refresh(force)` hủy-và-dựng-lại, `cancel()`, `status()`, `searchScored` (lọc trước khi chấm điểm, giữ top-N bằng chèn).
- `launcher.ts` (cửa sổ): `prewarmLauncher`, `destroyLauncher`, `openStats`, `setLauncherListeners`; lần lạnh hiện ở `ready-to-show`.
- `features/lnc.ts`: 7 kênh `lnc:*`, `connectLauncher()`, tạo sẵn cửa sổ ẩn 3 s sau khi đăng ký feature, áp cấu hình chỉ mục khi đổi cài đặt, `checkHotkey` (đăng ký thật tạm thời).

### Quy tắc an toàn đã cài và có test
- `m ` / `c `: chỉ tạo `LauncherDraft` (`needsConfirm: true`); `lnc:run` chỉ gọi `deps.confirmMail/confirmEvent` khi `confirm === true` (đúng kiểu boolean). Không có confirm → hàm thi hành **không bao giờ được gọi** (test với `undefined`, `{}`, `false`, `"true"`, `1`, `alt: true`). Gói này không gửi thư, không tạo sự kiện.
- Chỉ mục: chỉ thư mục trong `settings.folders` (rỗng → Desktop/Documents/Downloads của người dùng); **không quét ổ đĩa** trừ `scanDrives`; `indexFiles=false` → không mở thư mục nào, danh sách tệp rỗng; thư mục tương đối/không tồn tại bị bỏ; chọn thư mục mà không cái nào hợp lệ → không quét (không lén dùng mặc định).
- Ứng dụng (Start Menu, ~vài trăm lối tắt) vẫn quét khi `indexFiles=false` (đúng mô tả `LauncherSettings.indexFiles`: "Tắt = chỉ tìm ứng dụng + nguồn nội bộ").
- Không `setInterval` ở đâu trong vùng này; timer duy nhất: debounce ghi lịch sử (bị hủy ngay vì ghi tức thì sau mỗi lần chạy), hạn chót nguồn (xóa khi xong), một timer tạo sẵn cửa sổ. Test đồng hồ giả: sau truy vấn/rảnh `vi.getTimerCount() === 0`.

## Bằng chứng

### Test (✅ đã chạy)
`tests/launcher-v2/*` (10 file) + `tests/launcher.test.ts` + `tests/launcher-results.test.ts` + `tests/launcher-ui.test.ts` (của UI, không đụng) + `tests/rails` + `tests/design-gates` + `tests/integrate`: 28 file, 395 test xanh. `npm run typecheck` xanh (cả main lẫn renderer).

### Chạy thật, app cô lập (✅)
`AGENT_ISLAND_HOME` + `--user-data-dir` tạm, cổng 47998/47999, phím `Ctrl+Alt+F9`, CDP `Browser.close` để thoát, dọn thư mục tạm; KHÔNG đụng bản đã cài. Gọi thật các kênh qua `window.island.lnc.invoke`:
- `=2+3*4` → `= 14`; `10 km to mi` → `6.21371 mi`; `100f sang c` → `37.7778 °C`; `time tokyo`, `9am hanoi in tokyo` → `11:00 · Tokyo`; `>cai dat` → "Mở Cài đặt"; `5 min` → dòng hẹn giờ, `run` → ok (pomodoro bắt đầu).
- `folders:[thư mục tạm]` → chỉ mục đúng 1 tệp, `node_modules` bên trong không lộ; tìm "zzq unique" ra đúng tệp.
- `m an@x.com | Hop | Mai 9h` → `draft.kind = "mail"`; `run` không confirm → `{ok:false}`; `run` có confirm khi chưa nối → "Hộp thư chưa được kết nối.".
- `run` với tùy chọn lạ / id sai kiểu / `query` sai kiểu bị từ chối; `query` >500 ký tự → rỗng + ghi chú.
- `run` lệnh → tạo `launcher-usage.json` (`{"v":1,"items":{"cmd:settings:open":[1,…]}}`); `clearUsage` xóa tệp.
- `checkHotkey`: phím đang dùng → ok; trùng phím island → `duplicate`; `Shift+A` → `invalid`; phím trống → ok; `Super+L` → `taken`.

### Hiệu năng
- **Cửa sổ mở (đo thật, hotkey toàn cục bơm bằng `keybd_event`, đo trong main từ lúc callback phím tắt đến `w.show()`):**
  - Đã tạo sẵn (trạng thái bình thường sau vài giây): 2 lượt chạy app × 12 lần mở: lượt 1 nhỏ nhất 7 / trung vị **19** / lớn nhất 23.3 ms; lượt 2 nhỏ nhất 6.9 / trung vị **8** / lớn nhất 10.9 ms. Renderer vẽ khung đầu < 1 ms sau khi hiện (đo bằng `visibilitychange` → `requestAnimationFrame` qua CDP). ✅ trong ngân sách 150 ms.
  - "Lạnh" (bấm phím trước khi kịp tạo sẵn; 5 lượt): **105, 110, 164, 188, 200 ms** → ⚠️ 3/5 lần vượt 150 ms. Khi đo, độ trễ tạo sẵn là 6 s; đã rút còn 3 s (chưa đo lại cửa sổ lạnh sau khi rút). Lần lạnh = tạo BrowserWindow + tiến trình renderer + tải trang, không rút ngắn thêm được trong vùng này.
  - ⚠️ Số đo là thời gian trong tiến trình main (không gồm độ trễ phím của HĐH và lúc compositor thật sự đưa khung lên màn hình); chưa đo end-to-end bằng camera/ETW.
- **Truy vấn chỉ mục 100k mục** (`tests/launcher-v2/index.test.ts`, in số đo mỗi lần chạy): **4.5 – 9 ms** cho `report`, `invoice 99`, `photo`, `xyzzy`, `budget final`, `rsm` (máy này). Ngưỡng test là 250 ms để máy chậm không đỏ giả. Trước khi tối ưu (`scoreFolded` tách chuỗi mỗi mục): 12–23 ms.
- Quét 20k mục giả: ~64 ms, timer 1 ms vẫn chạy xen kẽ 63 lần (nhường vòng lặp sự kiện thật).

## API

### Kênh IPC (renderer: `window.island.lnc.invoke("<tên>", …)`)
| Kênh | Tham số | Trả về |
| --- | --- | --- |
| `query` | `text: string` (≤ 500 ký tự), `seq?: số nguyên ≥ 0` | `LauncherResponse` (`seq` trả lại nguyên vẹn; không truyền thì main tự đếm) |
| `run` | `id: string` (id dòng của lần trả lời mới nhất), `{ alt?: boolean, confirm?: boolean }` (không nhận khóa khác) | `LauncherRunResult` (`close: true` → main đã ẩn launcher) |
| `hide` | — | — |
| `status` | — | `{ indexing, count, folders, ready, apps, openMs:{cold,warm,lastMs,lastCold,opens}, usage }` |
| `reindex` | — | status (dựng nền; bỏ qua nếu Launcher/chỉ mục tắt) |
| `clearUsage` | — | `{ ok: true }` |
| `checkHotkey` | `accelerator: string` | `{ ok: boolean, reason?: "invalid" \| "duplicate" \| "taken" }` |

Dòng trả về: `LauncherRow.icon` dùng các tên: `app`, `file`, `ext:.pdf`, `calc`, `units`, `zones`, `timer`, `sparkle`, `link`, `mail`, `calendar`, `note`, `clip`, `check`, `compose`, và icon của lệnh (`grid`, `bell`, `timer`, `gear`, `history`, `trash`, `x`). Tên nào renderer chưa có thì UI dùng icon mặc định. `hint`/`altHint` là nhãn chữ ("Mở", "Hiện trong thư mục"), rỗng nếu không có hành động phụ. `draft` có mặt khi mode `mail`/`event` và đã đủ nội dung. Ghi chú (`note`): chỉ mục đang dựng, nguồn chưa nối, câu gõ quá dài, Launcher tắt.

### Mã
`createLauncherEngine(deps, {providers?, timeoutMs?})`; `connectLauncher(extras)` (xuất từ `features/lnc.ts`); `launcherEngine()`; `checkHotkey(acc)`; `LauncherIndex.configure/refresh/cancel/status`; `prewarmLauncher/destroyLauncher/openStats` (src/main/launcher.ts).

## Giới hạn đã biết
- Ô nhập trống không gợi ý gì (chưa có "mục dùng gần đây" khi mở); frecency theo từng mục, không học theo từng câu gõ.
- Tệp gần đây có thể trỏ tới tệp đã xóa (mở lỗi → báo `ok:false`, không đóng). "Hiện trong thư mục" cần `shell.readShortcutLink` (đã nối).
- Bảng múi giờ ~50 nhóm thành phố; tên lạ không nhận (có thể gõ tên IANA). `time` trần chỉ hiện 4 múi giờ mặc định hoặc theo `settings.zones`; tên thành phố trần ("tokyo") chỉ khớp khi nằm trong `settings.zones`.
- Đổi đơn vị chỉ nhận số trần (không biểu thức) và phải có đích ("10 km" một mình không đổi). `kb/mb/gb` = 1024.
- Lệnh island là danh sách cố định (8 trang lõi). Tab đăng ký thêm (calendar, inbox…) chưa có lệnh mở riêng; muốn thêm, sửa `ISLAND_COMMANDS` hoặc ghi đè `runCommand`.
- `c `: thời lượng giờ chỉ nhận khi có "for/trong/kéo dài" (vì "15h" là giờ bắt đầu); "mai" đứng một mình bị hiểu là ngày mai (có thể trùng tên người) — dòng thư nháp luôn hiện đủ trường để người dùng xem trước khi xác nhận.
- Tạo sẵn cửa sổ tốn một tiến trình renderer ẩn (~vài chục MB) khi Launcher bật. Tắt `lnc.enabled` thì hủy cửa sổ và dọn chỉ mục. Không thêm cờ riêng cho "tạo sẵn" (cần sửa `LauncherSettings` trong `m8-types.ts`, file chung).
- Nguồn hộp thư/lịch/ghi chú/clipboard/việc chưa nối (chờ vùng khác): dòng tương ứng không xuất hiện, `t `/`n ` báo "chưa được kết nối".

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Nối dữ liệu các vùng khác** bằng `connectLauncher` (xuất từ `src/main/features/lnc.ts`; gọi ở `register()` của feature tương ứng hoặc ở `index.ts` sau `registerFeatures`; trả hàm gỡ):
   ```ts
   import { connectLauncher } from "./lnc";
   connectLauncher({
     inbox:     { search: (q, limit) => hits, open: (id, alt) => {/* mở thư */} },   // LauncherSource: hits = {id,title,sub?,icon?,score? 0..1}[]
     calendar:  { search, open },   // sự kiện sắp tới/khớp tên
     notes:     { search, open },   // tools-notes
     clipboard: { search, open },   // tools-clip: open = chép lại mục (mục riêng tư/bị bỏ qua thì đừng trả về)
     tasks:     { search, open },   // tools-tasks
     addTask:  (title) => ({ ok: true }),          // `t …`   (tools-tasks)
     addNote:  (text)  => ({ ok: true }),          // `n …`   (tools-notes quick)
     confirmMail:  (fields) => ({ ok: true }),     // `m …`   fields = { to, subject, body } — CHỈ gọi sau khi người dùng xác nhận
     confirmEvent: (fields) => ({ ok: true }),     // `c …`   fields = { title, date: "YYYY-MM-DD", time: "HH:mm", durationMin, start?: "YYYY-MM-DDTHH:mm" }
   });
   ```
   `search` phải nhanh (hạn chót 300 ms, quá hạn bị bỏ qua). Thiếu hàm nào thì dòng/chức năng đó biến mất êm.
   Có thể ghi đè `startTimer`, `startAgent`, `runCommand`, `commandAvailable`, `recent` bằng cùng hàm. Mặc định: hẹn giờ → `mods.pomodoroMod.begin("timer")`; agent → `launchAgent`; lệnh → `tab:*` gửi `open-tab`, `dnd:*` → `snooze()`, `focus:start/cancel` → `pomodoroMod.begin/cancel` (khi `tools-focus` có focus session mới, ghi đè `runCommand` hoặc sửa `commandRunner` trong `features/lnc.ts`).
2. **Phím tắt** (`src/main/app/hotkeys.ts`, file chung): giữ `launcherHotkey` hiện có. Thêm điều kiện bật: `reg(ctx.settings.launcherHotkey, …)` chỉ khi `fragmentOf(ctx.settings, lncFragment).enabled`. `toggleLauncher(rendererUrl("launcher.html"))` giữ nguyên chữ ký. Mặc định hiện là `CommandOrControl+Alt+Space` (không phải Alt+Space, xem `core/hotkey.ts`). Trang Cài đặt "Công cụ": ô phím tắt gọi `lnc:checkHotkey` trước khi lưu và hiện lý do (`invalid` không hợp lệ / `duplicate` trùng phím khác của app / `taken` ứng dụng khác đang giữ).
3. **Cửa sổ**: `launcher.html` (đã có entry trong `vite.config.ts`). Cửa sổ được tạo sẵn ẩn 3 s sau khi đăng ký feature (tự, không cần làm gì); đổi trang `launcher.html` sang UI mới thì không cần đổi code main. Sau khi UI mới nối xong: gỡ `registerLauncherIpc()` (`app/ipc-launcher.ts`, kênh `launcher:*`) và `buildResults/runItem/setLast` trong `src/main/launcher.ts`.
4. **Cài đặt**: component cài đặt của vùng này nằm ở agent UI (`src/renderer/launcher/…`). Trường: `enabled, indexFiles, folders[], scanDrives, sources{15 nhóm}, frecency, zones[]`. Nút "Dựng lại chỉ mục" → `lnc:reindex`; "Xóa lịch sử" → `lnc:clearUsage`; `lnc:status` cho "đang dựng/số mục/thư mục".
5. **Dữ liệu trên đĩa**: `<DATA_DIR>/launcher-usage.json` (lịch sử mở, ghi nguyên tử, xóa được). Đọc (chỉ tên) thư mục Recent của Windows; Start Menu. Mảnh cài đặt `lnc` đã cập nhật `dataNotice` cho đúng.
6. **Thoát**: `index.ts` đã gọi `launcherIndex.clear()`; `features/lnc.ts` tự ghi nốt lịch sử ở `before-quit`.
7. **Giao diện UI cần biết** (agent `tools-launcher-ui`): gọi `lnc:query(text, seq)` mỗi lần gõ và bỏ trả lời có `seq` cũ; Enter → `lnc:run(id)`; Ctrl+Enter → `lnc:run(id, {alt:true})`; khi `response.draft` có mặt, hiện các trường rồi `lnc:run(id, {confirm:true})` chỉ sau khi người dùng bấm xác nhận; Esc → `lnc:hide`. Ẩn launcher thì main đã quên kết quả cũ (id cũ báo "Kết quả đã cũ.").
