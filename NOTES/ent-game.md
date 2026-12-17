# M5 / Game: phiên chơi, nhắc nghỉ, HUD, tay cầm

Vùng: `src/core/ent-game.ts`, `src/main/game/{hud,gamepad}.ts`, `tests/game/**`. Hợp đồng: phần "Game" và `EntSettings.game` trong `src/core/ent-types.ts` (không sửa).

**Nguyên tắc cứng (Prompt 9.3):** không chèn DLL, không hook tiến trình game, không đọc bộ nhớ game, không overlay chèn đồ họa. Chỉ dùng: `os` của Node, bộ đếm hiệu năng Windows (`typeperf`), `nvidia-smi` của NVIDIA, `XInputGetState` (xinput1_4.dll). Test `PAD_PROBE (nguyên tắc an toàn)` chặn các API nguy hiểm trong script tay cầm.

## Export

`src/core/ent-game.ts` (thuần, không I/O, không `Date.now`):
- `createPlayTracker(snapshot?)` → `update(now, inGame, exe?, name?) → PlayEvent[]`, `current()`, `todayMs(now)`, `sessionsToday(now)`, `history()` (mới → cũ, tối đa 30), `clearHistory()`, `snapshot()` (JSON).
  Sự kiện: `enter`, `resume` (ghép phiên), `exit` (đã chốt, đủ ≥ 30 s), `discard` (ngắn hơn 30 s).
- `createBreakScheduler(settings.game.breaks, snapshot?)` → `tick(now, {active, inGame, lobby?}) → {notice?, held}`, `snooze(kind, minutes, now)`, `done(kind, now)`, `held()`, `upcoming(now)`, `configure(settings)`, `snapshot()`.
- `gameDigestText(record, {todayMs, sessionsToday?}) → {durationMs, name, todayMs, sessionsToday}` (chỉ cấu trúc, giao diện tự ghép chữ).
- Tiện ích/hằng số: `localDayKey`, `localDayBounds`, `splitByLocalDay`, `MIN_SESSION_MS` (30 s), `MERGE_GAP_MS` (20 s), `MAX_HISTORY` (30), `BREAK_*`.

`src/main/game/hud.ts` (electron-free): `createHudSampler(opts)` → `{start, stop, running, read}`; các hàm phân tích `parseCsvLine`, `parseTypeperfHeader`, `parseTypeperfRow`, `parseNvidiaSmiLine`, `thermalToCelsius`; `detectNvidiaSmi`.

`src/main/game/gamepad.ts` (electron-free): `createGamepad({onEvent, ...})` → `{start, stop, setSuspended, running, suspended, connected}`; `createPadNav` (máy trạng thái phím thuần), `parsePadLine`, `PAD_PROBE`, `XB`.

## Ngữ nghĩa quan trọng

**Phiên chơi.**
- `to` của phiên = lần cuối thấy đang ở game (không phải lúc phát hiện đã thoát), nên khôi phục từ snapshot sau khi ứng dụng tắt giữa phiên vẫn chốt đúng giờ.
- Phiên chỉ vào lịch sử/`todayMs` sau thời gian ghép 20 s (phiên chưa chốt vẫn được cộng vào `todayMs` nếu đã ≥ 30 s hoặc đang chạy). Vì vậy người tích hợp phải gọi `update` định kỳ (3–5 s là đủ), kể cả khi không ở game, để chốt phiên.
- `todayMs` theo ngày địa phương: tổng theo ngày (`days`, giữ 14 ngày) + phần đang chạy của ngày hiện tại; phiên qua nửa đêm được tách đúng. `clearHistory()` xóa cả lịch sử và tổng ngày (không đụng phiên đang chạy).
- Đổi sang game khác ngay (không qua trạng thái không-game) chốt phiên cũ rồi mở phiên mới.

**Nhắc nghỉ.**
- Đồng hồ chạy theo thời gian DÙNG MÁY: chỉ cộng khi hai tick liên tiếp đều `active` và khoảng giữa ≤ 90 s (máy ngủ/ứng dụng không chạy thì không cộng). Người tích hợp suy `active = máy không khóa && không idle quá ngưỡng` (idle/lock đã có ở `src/main/profiles/system.ts`) và PHẢI tiếp tục gọi `tick` khi khóa/vắng (để biết đã vắng bao lâu).
- Vắng/khóa ≥ 5 phút = đã nghỉ thật: đặt lại đồng hồ `rest` và `eyes`, xóa mục chờ của hai loại này; `water` chỉ tạm dừng, không đặt lại.
- Chỉ phát khi `active && (!inGame || lobby)`. Trong game: không phát, mục đến hạn nằm trong `held` (cái để đổ vào `GameState.breaks`) và phát gộp ngay khi thoát game. `lobby` = người dùng ở màn hình chờ/menu hoặc idle trong game (người tích hợp quyết; nếu không phát hiện được thì để `false`).
- Mọi mục đến hạn cùng lúc gộp thành MỘT `notice.kinds` (thứ tự `rest`, `eyes`, `water`). Hai lần phát cách nhau tối thiểu 2 phút. Phát `rest` đặt lại luôn đồng hồ `eyes`.
- Sau khi phát, đồng hồ loại đó về 0 (không nhắc dai). `done` = đặt lại ngay (kể cả mục đang chờ); `snooze(kind, n)` = nhắc lại sau n phút dùng máy.
- `dueAt` của `upcoming()` là ước tính giả định tiếp tục dùng máy.

**HUD** (`start()` khi island bung, `stop()` khi thu lại; dừng = không timer, không tiến trình):

| Trường | Nguồn (`sources`) | Điều kiện |
|---|---|---|
| `cpu`, `ramPct` | `"os"` (`os.cpus()`, `os.totalmem/freemem`) | luôn có (cpu có từ mẫu thứ hai) |
| `gpu`, `gpuTemp`, `vramPct` | `"nvidia-smi"` (`nvidia-smi --query-gpu=index,utilization.gpu,temperature.gpu,memory.used,memory.total -lms <chu kỳ>`, thường trú) | chỉ khi `nvidia-smi` chạy được (dò một lần); `[N/A]` thì bỏ trường |
| `gpu` (không NVIDIA) | `"perf-counter"` (`\GPU Engine(*)\Utilization Percentage`, cộng theo engine rồi lấy engine cao nhất như Trình quản lý tác vụ) | khi không có nvidia-smi |
| `cpuTemp` | `"perf-counter"` (`\Thermal Zone Information(*)\High Precision Temperature`, lấy vùng cao nhất, bỏ giá trị ngoài 10–125 °C) | máy có bộ đếm này |
| `fps` | không bao giờ có | xem dưới |

- `sources` chứa "os" ngoài ba giá trị ghi trong hợp đồng (`perf-counter`/`nvidia-smi`/`wmi`): giao diện nên hiển thị nguồn theo chuỗi này chứ đừng liệt kê cứng. Không có nguồn `"wmi"` ở bản này (`MSAcpi_ThermalZoneTemperature` cần quyền quản trị trên đa số máy, nên dùng bộ đếm công khai thay thế).
- `cpuTemp` là nhiệt độ VÙNG NHIỆT ACPI (`_TZ.TZ00` trên máy thử: 44–46 °C lúc rảnh), không đảm bảo là nhiệt độ lõi CPU. Giao diện nên ghi nhãn "nhiệt độ vùng CPU/hệ thống" hoặc bỏ nếu không muốn nhập nhằng.
- `vramPct` chỉ có với NVIDIA: bộ đếm `GPU Adapter Memory` của Windows chỉ cho dung lượng ĐANG DÙNG, không cho tổng, và registry `HardwareInformation.qwMemorySize` không có trên máy thử, nên không tính được phần trăm một cách trung thực cho AMD/Intel; bỏ trường.
- Dữ liệu cũ hơn `3 × chu kỳ + 2 s` bị bỏ (tiến trình con im). Dòng dữ liệu của `typeperf` về trễ một chu kỳ (dòng chỉ kết thúc khi mẫu kế tiếp tới): quan sát thực tế, đã tính vào hạn trên.
- `typeperf` chỉ liệt kê instance GPU Engine (theo tiến trình) lúc khởi động: nhánh không-NVIDIA khởi động lại `typeperf` mỗi 45 s để thấy game mới mở. Nhánh có NVIDIA không dùng bộ đếm này.
- Windows bản địa hóa: `typeperf` dùng TÊN BỘ ĐẾM ĐÃ DỊCH nên trên Windows không phải tiếng Anh bộ đếm có thể không tồn tại; khi đó `typeperf` thoát sớm, sau 3 lần liên tiếp chưa có dữ liệu thì thôi hẳn và chỉ còn cpu/ram (+ NVIDIA). Chưa thử trên Windows tiếng Việt. Hướng cải thiện: PdhAddEnglishCounterW qua probe C#.

**Tay cầm.**
- Probe PowerShell/C# thường trú gọi `XInputGetState`, `xinput1_4.dll` rồi `xinput1_3.dll`; không có thì báo `{"err":"xinput"}`.
- Không có tay cầm (hoặc `suspended`): chỉ dò 4 khe mỗi 3 s (`Thread.Sleep(3000)`), không vòng đọc nhanh. Có tay cầm: đọc mỗi 20 ms, chỉ in dòng khi nút đổi.
- `setSuspended(true)` khi có game ở foreground: probe tự về chế độ dò chậm (nhận `S 1` qua stdin), `Gamepad` ngừng phát `nav` nhưng vẫn phát `connected`. Hết tạm dừng: nút đang giữ lúc đó bị bỏ qua, chỉ nhấn mới mới phát (tránh bấm A trong game rồi thoát ra là island nhận "accept").
- Phím: A=`accept`; B và Back/View=`back`; Start=`menu`; D-pad và cần trái (có trễ) = `up/down/left/right`, giữ 400 ms thì lặp mỗi 120 ms; nhấn lại < 25 ms sau khi nhả bị coi là nẩy phím; hai hướng đối nhau cùng lúc bị bỏ.

## Đo thực tế (máy thử: 12 luồng, NVIDIA GeForce RTX 3050 Laptop, Windows 11)

Cách đo: chạy `createHudSampler` thật (bundle bằng esbuild), 2 s/mẫu, cộng `TotalProcessorTime` của `nvidia-smi`/`typeperf` con và `process.cpuUsage` của Node trong cửa sổ ~28 s (≥ 20 s yêu cầu), hai lần mỗi nhánh, máy đang dùng bình thường:

- Nhánh NVIDIA (nvidia-smi + typeperf chỉ vùng nhiệt): **0,11–0,34 % của MỘT lõi, tức 0,01–0,03 % tổng CPU**.
- Nhánh không NVIDIA (typeperf GPU Engine, ~430 cột/dòng, giả lập bằng `detectNvidia: async () => false`): **0,9–1,2 % của MỘT lõi, tức 0,08–0,10 % tổng CPU**.
- Sau `stop()`: 0 tiến trình con còn lại (đã kiểm). Độ phân giải thời gian CPU của Windows ~15,6 ms nên số đo dao động; kết luận: dưới 1 % tổng CPU với biên rất rộng, nhánh GPU Engine chạm ~1 % của một lõi. Tối ưu đã làm: đường nhanh trong `parseCsvLine` (giảm một nửa CPU của Node ở nhánh này).
- Dữ liệu thật quan sát: `{"cpu":6,"ramPct":71,"gpu":0,"gpuTemp":44,"vramPct":7,"cpuTemp":45}` với `sources` đúng như bảng.

Tay cầm: ⚠️ KHÔNG có tay cầm trên máy thử nên chưa thử nút thật. Đã thử thật phần không cần tay cầm: probe PowerShell chạy, nạp được `xinput1_4.dll` (không có `err`), in `{"c":0,"b":0}` ngay, trả lời `S 1`/`S 0` bằng một dòng mới, thoát trong ~0,5 s khi đóng stdin; `createGamepad` thật không phát sự kiện nào khi không có tay cầm, `stop()` dọn sạch.

## `fps`: vì sao chưa làm, đề xuất

Prompt yêu cầu FPS qua ETW kiểu PresentMon. Chưa làm ở bản này vì:
1. ETW của DXGI/DxgKrnl (provider `Microsoft-Windows-DXGI`, `Microsoft-Windows-DxgKrnl`) cần phiên ETW thời gian thực: yêu cầu quyền quản trị hoặc thuộc nhóm "Performance Log Users"; app thường không có.
2. Tự viết bộ giải mã ETW (TraceEvent/`tdh.dll`) cho present-event là phần việc lớn và dễ sai; cách thực tế là dùng **PresentMon** (Intel, MIT) làm tiến trình con: `PresentMon --process_name <exe> --output_stdout --stop_existing_session`. Vẫn chỉ là ETW công khai, không chèn gì vào game (chống gian lận chấp nhận vì PresentMon được dùng rộng rãi), nhưng phải đóng gói thêm một binary bên thứ ba (cập nhật `THIRD_PARTY_NOTICES.md`, ký, kiểm hash) và xử lý quyền.
3. Cần đồng ý của người dùng về quyền (UAC hoặc thêm vào nhóm), không hợp để bật tự động.

Đề xuất M5.1: tùy chọn "FPS (cần quyền)" mặc định tắt, tải/đóng gói PresentMon, chạy chỉ khi HUD bật và có game ở foreground, ghi `sources.fps = "etw"`. Hợp đồng `GameHudData.fps` đã sẵn chỗ; giao diện ẩn mục FPS khi thiếu trường.

## Giới hạn đã biết

- Không phát hiện được game "exclusive fullscreen" vẽ chip đè lên: ngoài phạm vi vùng này (xem prompt 9.3; dùng `urgentSound`).
- `lobby` do người tích hợp suy ra; vùng này không tự đoán menu game (không đọc game).
- Chưa thử trên Windows tiếng Việt (tên bộ đếm), chưa thử GPU AMD/Intel thật, chưa thử tay cầm thật (⚠️).
- Nhiều GPU NVIDIA: lấy tải/nhiệt cao nhất, VRAM theo GPU bận nhất. Máy lai (iGPU + dGPU) nhánh không-NVIDIA lấy engine cao nhất trong mọi adapter.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. Module `game` (ngoài vùng này) cần: (a) gọi `playTracker.update(now, inGame, exe, name)` mỗi 3–5 s từ trạng thái hồ sơ Game (kể cả khi không ở game, để chốt phiên); (b) gọi `breakScheduler.tick(now, {active, inGame, lobby})` mỗi 10 s (chu kỳ tối đa an toàn: 90 s), `active` = máy không khóa và `idleSeconds` dưới ngưỡng (gợi ý 120 s), tiếp tục tick khi vắng; (c) lưu `snapshot()` của cả hai vào store (debounce) và nạp lại khi khởi động; chỉ lưu `history` khi `EntSettings.game.keepHistory` (nếu tắt thì gọi `clearHistory()` và không lưu `snapshot()` của tracker).
2. Kênh `snoozeBreak`/`doneBreak` gọi `snooze`/`done`; `history` trả `tracker.history()`; `clearHistory` gọi `clearHistory()`; `state` dựng `GameState`: `current: tracker.current()`, `todayMs: tracker.todayMs(now)`, `breaks: scheduler.held()`.
3. Khi `PlayEvent.type === "exit"`: dựng `gameDigestText(record, {todayMs, sessionsToday})`, ghép với tin bỏ lỡ từ hộp thư (không thuộc vùng này) rồi hiện tóm tắt; khi `notice` có giá trị: hiện MỘT nhắc gộp (và `urgentSound` nếu cần). `configure()` khi người dùng đổi cài đặt `game.breaks`.
4. HUD: gọi `hud.start()` khi island bung và `EntSettings.game.hud` bật, `hud.stop()` khi thu lại hoặc tắt cài đặt; truyền `onUpdate` để đẩy `GameHudData` lên giao diện (hoặc `read()`).
5. Tay cầm: tạo `createGamepad` chỉ khi `EntSettings.game.gamepad` bật; `start()` khi bật, `stop()` khi tắt; `setSuspended(inGame)` mỗi lần hồ sơ Game đổi (kể cả game ở foreground nhưng chưa phải hồ sơ: dùng cùng tín hiệu foreground). `GameState.gamepad = {enabled: setting, connected: gamepad.connected()}`. Sự kiện `nav` cần được nối vào điều hướng island (không giả lập phím vào cửa sổ khác).
6. `GameHudData.sources` có thêm giá trị `"os"`; cập nhật chú thích trong `ent-types.ts` nếu muốn (không bắt buộc).
7. Nếu muốn hỗ trợ FPS sau này: xem mục `fps` ở trên (thêm `EntSettings.game.fps` hoặc tương tự).
