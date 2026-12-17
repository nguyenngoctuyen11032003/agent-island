# Máy trạng thái island + bộ lập lịch thống nhất

Trạng thái: **thuần, đã test; chưa nối vào app.** Hai module chưa được `main/index.ts`, `window.ts`, `App.tsx` gọi tới; chưa đo trên máy thật, chưa chạy trong app, chưa có số đo CPU/pin. Chỉ có test đơn vị với đồng hồ giả.

| File | Vai trò |
|---|---|
| `src/core/island-state.ts` | `transition(state, event, now, config?) => { state, effects }`, máy trạng thái hiển thị |
| `src/core/scheduler.ts` | `Scheduler` (+ `FakeClock`, `createSystemClock`), thay các `setInterval` rải rác |
| `tests/core/island-state.test.ts` | 57 test, gồm tái hiện lỗi "kẹt ở trạng thái bung" và test thuộc tính (PRNG có seed, 250 chuỗi × nhiều kịch bản) |
| `tests/core/scheduler.test.ts` | 40 test với `FakeClock` |

## 1. Máy trạng thái island

### Trạng thái (`state.mode`) và cách suy ra

`mode` luôn được TÍNH LẠI từ các yếu tố (`deriveMode`), không gán tay, nên không thể ở tổ hợp vô lý:

```
pinned  >  hidden (toàn màn hình)  >  expanded / full (đang mở)  >  alert (còn việc mức 4)  >  compact (còn hoạt động mức >= 1)  >  idle
```

- `alert` không giành chỗ của người đang xem: đang `expanded` thì việc mức 4 hiện trong panel; khi panel đóng mà việc còn đó thì về `alert` (không về idle).
- `full` = đang mở và nội dung cần khung cao (trợ lý...), vào bằng sự kiện `expand-full`, ra bằng `shrink-full`.
- Mức 2 không bền (`persistent:false`) = "bung ngắn": mở `expanded` kiểu `notice`, tự đóng sau `noticeMs`; chuột rê vào lúc đó thì chuyển sang kiểu `hover` (giữ đến khi rời). Không bung khi đang kéo thả, toàn màn hình, đã ghim, hay đang có việc mức 4.
- `hidden` (toàn màn hình) vẫn cho việc mức 4 đường lên: effect `show-urgent-chip` / `hide-urgent-chip`.
- `pinned` thắng cả toàn màn hình (người dùng chủ động), không bị watchdog hay rời chuột thu.
- Esc / `hotkey-toggle` khi đang mở hoặc ghim: thu hẳn và đặt `suppressHover` (không bung lại cho tới khi chuột ra rồi vào lại). Esc không tắt được `alert`.

### Sự kiện

`pointer-enter, pointer-leave, pointer-out, pointer-move, click, esc, activity{key,priority,persistent,ttlMs?}, activity-clear{key?}, timeout{id?}, fullscreen-on/off, display-change, hotkey-toggle, pin, unpin, drag-start/end, focus, blur, heartbeat, expand-full, shrink-full`.

Ngoài danh sách yêu cầu ban đầu, có thêm: `pointer-move` (chuột nhúc nhích trong island: vừa là "vào" tự phục hồi, vừa là bằng chứng sống cho watchdog), `focus/blur/heartbeat` (bằng chứng người dùng còn dùng panel: gõ phím, cuộn), `expand-full/shrink-full`. Lý do: không có bằng chứng sống thì watchdog không phân biệt được "chuột đứng yên đọc panel" với "leave bị nuốt, niềm tin về chuột đã cũ".

### Effects (dữ liệu, nơi gọi thực thi)

`arm-timer{id,ms}` (đặt lại nếu đã có), `cancel-timer{id}`, `set-hit-region{region: none|dot|pill|panel|full, mode}`, `notify-renderer{mode,prev,full,reason}`, `release-keyboard`, `show-urgent-chip{key}`, `hide-urgent-chip`, `reposition`.
Id bộ hẹn: `hover-in`, `hover-out`, `watchdog`, `notice`, `act:<key>` (TTL hoạt động tạm). Khi hết hạn nơi gọi gửi `{type:"timeout", id}`.

### Chống "kẹt ở trạng thái bung" (nhiều lớp)

Lỗi gốc: cửa sổ không focus + xuyên chuột thì Windows không gửi mouseout, `pointer-leave` bị nuốt, island bung mãi (commit `66f3df1`).

1. `pointer-out` (do tiến trình chính báo) thay cho leave bị nuốt; lặp 3 lần như vòng 120 ms hiện nay cũng không kéo dài hẹn thoát.
2. **Watchdog cứng**: `open !== null` thì LUÔN có bộ hẹn `watchdog` (bất biến, `checkInvariants` kiểm). Hết hạn mà `now - lastLifeAt >= watchdogMs` (mặc định 45 s) thì thu; đang có `focus` thì `focusIdleMs` (mặc định 5 phút, hữu hạn phòng `blur` cũng bị nuốt). Ghim thì không có watchdog.
3. Hạn nằm trong state: nơi gọi làm mất `setTimeout` thì sự kiện BẤT KỲ kế tiếp (kể cả `display-change`) vẫn xử lý các hạn đã qua, đúng thứ tự dòng thời gian.
4. `now` lùi (đồng hồ hệ thống) thì máy dời hạn giữ nguyên thời gian còn lại và phát `arm-timer` mới.
5. `timeout` đến sớm thì hẹn lại phần còn lại, không thu sớm.

Hệ quả có chủ đích: chuột đứng yên trong island quá 45 s mà không có sự kiện nào thì island thu lại; chỉ cần nhúc nhích (`pointer-move`) là tự bung lại sau trễ vào.

### Cấu hình (`IslandConfig`, truyền mỗi lần gọi `transition`)

`openOnHover=true, enterDelayMs=120 (xuyên chuột nên 400), leaveDelayMs=600, noticeMs=6000 (nối với settings.collapseSec*1000), watchdogMs=45000, focusIdleMs=300000, transientTtlMs=30000`.
Giá trị mặc định lấy từ `App.tsx` hiện tại (120/400 ms vào, 600 ms ra).

## 2. Scheduler

```ts
new Scheduler(clock: Clock, opts?: { coalesceMs=250, ecoFactor=3, maxSleepMs=300000, maxBackoffFactor=16, random, onError })
every(id, fn, { intervalMs, minIntervalMs?, jitter?, group?, runWhen?: 'always'|'visible'|'expanded'|'ac-power', catchUp?=true, ecoFactor?, coalesce?=true, initialDelayMs? })
once(id, fn, { delayMs? | at?, group?, runWhen?, catchUp? })
cancel(id), cancelGroup(group), has(id), list(), runNow(id), dispose()
setMode('normal'|'eco'|'paused'), setContext({visible, expanded, onBattery}), onResume({delayMs?}), onTimeChange()
stats() => { wakeups, idleWakeups, resumes, timeChanges, busyMs, uptimeMs, busyMsPerMin, tasks: {id: {runs, errors, skipped, consecutiveErrors, busyMs, lastRunAt, lastError}} }
fn(ctx: { id, now, catchUp, missedMs, signal }) => void | Promise<void>
```

Quyết định thiết kế:
- Chỉ một bộ hẹn thật tại mỗi thời điểm, đặt tại hạn gần nhất; khi thức, mọi tác vụ có hạn trong `+coalesceMs` chạy cùng lần (nhưng không dưới `minIntervalMs` kể từ lần trước; mặc định `intervalMs - coalesceMs`). `coalesce:false` cho tác vụ nhịp ngắn nhạy độ trễ.
- Hạn kế tiếp = hạn cũ + chu kỳ; nếu đã quá hạn thì = bây giờ + chu kỳ (bỏ nhịp lỡ, KHÔNG chạy dồn).
- Lỗi liên tiếp thứ k: chu kỳ ×2^(k-1) (trần `maxBackoffFactor`), thành công thì reset. Một lỗi đơn lẻ không đổi nhịp.
- Tác vụ async đang chạy mà đến hạn: bỏ lượt (`skipped++`), không chạy chồng. Hủy/thay thế lúc đang chạy: `signal` bị abort, kết quả muộn bị bỏ, không đụng tác vụ thay thế.
- `paused`: không còn bộ hẹn nào (0 lần đánh thức). Rời `paused` KHÔNG tự chạy bù; gọi `onResume()`.
- `onResume`: tác vụ lỡ hạn và `catchUp` (mặc định) chạy đúng một lần với `ctx.catchUp=true` (sau `delayMs`); `catchUp:false` chỉ đặt lại pha; `once` quá hạn chạy bù (hoặc bị bỏ nếu `catchUp:false`).
- `onTimeChange`: giờ lùi thì kéo hạn quá xa về gần (không đứng cả giờ); giờ tiến thì tác vụ quá hạn chạy đúng một lần. Nếu không được báo, giờ lùi vẫn được tự phát hiện ở lần thức kế tiếp (tối đa `maxSleepMs`, mặc định 5 phút, nên có tối đa 12 lần thức rỗng/giờ khi chỉ có tác vụ rất thưa).
- Chưa có phân lớp `realtime/active/background/idle` như mục 5.4 của prompt; hiện biểu diễn bằng `runWhen` + `ecoFactor` + `coalesce`. Nếu cần lớp rõ ràng thì thêm sau trên API này.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

Chưa làm gì dưới đây; đây là việc cho PR nối vào app.

### A. Máy trạng thái (`island-state`)

1. **Đặt máy ở tiến trình chính** (file mới, ví dụ `src/main/island-controller.ts`): giữ `IslandState`, nhận sự kiện, gọi `transition`, thực thi effects. Lý do: watchdog phải chạy được cả khi renderer treo. `now` = `performance.now()` (đơn điệu).
2. **Bộ hẹn của máy dùng `setTimeout` thường (map id → handle), KHÔNG dùng `Scheduler`**: gộp nhịp ±250 ms sẽ phá ngân sách hover 120 ms. `arm-timer` → `clearTimeout` + `setTimeout(() => dispatch({type:"timeout", id}), ms)`; `cancel-timer` → `clearTimeout`.
3. **`App.tsx` (~dòng 67-139, 111, 124, 173)**: bỏ `hoverOpen`/`inside` cùng các `setTimeout` vào/ra (120/400/600 ms) và `pinned` tự quản. Renderer chỉ gửi sự kiện thô qua IPC mới (`island:event`): `pointer-enter/leave` (đổi `hit`), `pointer-move` (tiết lưu, ví dụ 1 lần/giây khi đang mở), `click`, `focus/blur`, `heartbeat` (keydown/wheel), `expand-full/shrink-full` (khi `tall`), `pin/unpin` (nút ghim). Nhận `notify-renderer` để vẽ: `mode`, `full`.
4. **`main/index.ts`**:
   - dòng ~518-526 (vòng 120 ms): thay bằng gửi `{type:"pointer-out"}` thẳng vào controller (không qua renderer), chỉ chạy khi `expanded/full/pinned/alert` (xem B.2);
   - `island.webContents.on("before-input-event")` Escape → `esc`; `island.on("blur")` → `blur`;
   - `tray.on("click")` và phím tắt toggle (`registerHotkeys`) → `hotkey-toggle` (thay `safeSend(island,"toggle")`);
   - `fullscreenWatch` (`createFullscreenWatch`) → `fullscreen-on/off`; `screen.on("display-*")` (`reposition`) → `display-change`, và thực thi effect `reposition`;
   - `ipc()`: `island:hit`, `island:pinned`, `island:expanded`, `island:keyboard` trở thành effect của controller (`set-hit-region` → `setIgnoreMouseEvents`/`setShape` trong `window.ts`; `release-keyboard` → `keyboard(false)`); `manualOpen` suy ra từ `mode` expanded/full/pinned;
   - `pushState()`/`snapshot()`: mỗi lần tính `arb`, diff các hoạt động hiện có với lần trước để gửi `activity{key:`${moduleId}:${key}`, priority, persistent, ttlMs: expiresAt-now}` và `activity-clear{key}` cho cái biến mất; hoạt động bị DND lọc không gửi;
   - truyền `IslandConfig` từ settings: `openOnHover`, `enterDelayMs = passThrough ? 400 : 120`, `noticeMs = collapseSec*1000`.
5. **`window.ts`**: nhận `set-hit-region` để thu hẹp vùng nhận chuột (dot/pill/panel/full ↔ prompt 5.2 mục 2); `none` = cho chuột xuyên hoàn toàn. Việc kéo thả (`drag-start/end`) cần nguồn riêng (trạng thái nút chuột, không ghi phím/không đọc nội dung): chưa có nguồn nào trong app; nếu chưa có thì bỏ qua, máy vẫn đúng.
6. Test hiện chưa phủ phần nối: nên thêm test tích hợp với controller dùng bộ hẹn giả.

### B. Scheduler

1. Tạo một `Scheduler(createSystemClock())` ở `main/index.ts` (hoặc module riêng) và thay:
   - `setInterval(periodic, 20_000)` → `every("periodic", periodic, {intervalMs: 20_000, group:"core"})`; bỏ `ecoSkip` thủ công (eco ×3 do scheduler làm); `desktopRunning` mỗi ~60 s: tách `every(..., 60_000)`;
   - `setInterval(dndExpire, 30_000)` → `every("dnd-expire", ..., {intervalMs: 30_000})`; `setInterval(endDeadCodexSessions, 30_000)` → `every("codex-sweep", ...)` (async, an toàn không chạy chồng);
   - `power.ts` `setInterval(refresh, 60_000)` → `every("power-refresh", refresh, {intervalMs: 60_000, ecoFactor: 1})`;
   - `wakeTimer` của `pushState` (`nextWake`) → `once("arbiter-wake", pushState, {at: w})` (`at` tuyệt đối, đúng sau khi đổi giờ). Debounce `sendTimer` 30 ms: giữ `setTimeout` thường (cửa sổ gộp 250 ms quá lớn cho phản hồi UI);
   - vòng dò con trỏ 120 ms: `every("pointer-watch", ..., {intervalMs: 120, coalesce:false, runWhen:"expanded", ecoFactor:1})`.
2. Nối ngữ cảnh: `setContext({visible: island.isVisible() && !fullscreen, expanded: mode in {expanded,full,pinned,alert}, onBattery: powerMonitor.isOnBatteryPower()})` mỗi khi các giá trị này đổi.
3. Nối chế độ: `onPowerSaving(on)` (`src/main/power.ts`) → `setMode(on ? "eco" : "normal")` (khi không `paused`; giữ cờ riêng). `powerMonitor` `suspend`/`lock-screen` → `setMode("paused")`; `resume`/`unlock-screen` → `setMode(isPowerSaving() ? "eco" : "normal"); onResume({delayMs: 2000})` (chờ mạng). Màn hình tắt (nếu có tín hiệu) tương tự `lock-screen`.
4. `WM_TIMECHANGE`: Electron không có sự kiện trực tiếp; nếu có helper native thì gọi `onTimeChange()`. Nếu chưa, scheduler tự phát hiện giờ lùi ở lần thức kế tiếp; riêng giờ tiến lớn thì tác vụ quá hạn tự chạy một lần, cũng an toàn.
5. Báo `stats().busyMsPerMin` vào chỉ số hiệu năng (prompt mục 5.1 / `npm run perf`); `stats().wakeups` là số lần đánh thức do scheduler gây ra, chưa tính các timer khác của app.
6. Thoát app: `scheduler.dispose()`.
7. Không còn dùng `ecoMs()` ở nơi nào đã chuyển sang scheduler (tránh nhân đôi hệ số).
