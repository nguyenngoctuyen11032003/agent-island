# qa-recover — Prompt 15.4 (phần tiến trình): khôi phục khi renderer/helper/main gặp lỗi

Nhánh `feat/qa-recover`. Phạm vi: renderer sập/treo, lỗi chưa bắt ở main, native helper chết. (Ghi file an toàn/sao lưu/Sức khỏe là của qa-store.)
Mọi số đo dưới đây là số đo thật trên máy này (Windows 11, Electron 45, bản build từ chính nhánh này), app cô lập
(`AGENT_ISLAND_HOME` + `--user-data-dir` + `CLAUDE_CONFIG_DIR` + `CODEX_HOME` tạm, cổng hook/CDP ngẫu nhiên, chỉ kill renderer do chính app thử sinh ra theo PID,
thoát bằng CDP `Browser.close`). Máy lúc đo có agent khác chạy song song nên số có biên rộng.

## 1. Kiểm kê MÃ THẬT (trước khi sửa)

| Gạch của 15.4 | Hiện trạng trước khi sửa | Kết luận |
| --- | --- | --- |
| Renderer sập → tạo lại < 2 s | `attachRendererRecovery` đã nối ở `index.ts` (island) và `app/windows.ts` (Cài đặt); trễ 500·2ⁿ ms, 3 lần/60 s rồi **bỏ cuộc vĩnh viễn** (cửa sổ trống mãi, `onGiveUp` không ai truyền); launcher tự `destroy()` rồi tạo lười | Đã có một phần. **Lần thứ 3 = 2 s + nạp trang ≈ 2,3 s (đo: 2325 ms) → vượt 2 s.** |
| Renderer **treo** (`unresponsive`) | **Không có handler nào** (grep toàn `src/`). Đo: Chromium phát `unresponsive` mỗi ~16 s, 5 lần trong 90 s, app không làm gì, không ghi log | **THIẾU hoàn toàn** → đã làm |
| Giữ hàng đợi quyền, hook không treo | `PermissionBroker` ở tiến trình chính giữ kết nối HTTP của hook (590 s); renderer chỉ là màn hình. Renderer mới nạp xong → `did-finish-load` → `pushState` | **Đã có** — đo thật xác nhận (mục 3) |
| Log lỗi đã che bí mật | `RotatingLog` + `sanitizeForLog` (`redact` + home) | Đã có (M10); thêm test với khóa giả sinh lúc chạy |
| `uncaughtException`/`unhandledRejection` | `installProcessHandlers` (log + thông báo 1 lần/phút) gắn ở `features/release.ts`. **Lỗi: bộ xử lý tự ném** khi giá trị bị ném là đối tượng có getter `stack`/`toString` ném lỗi hoặc `Object.create(null)` (`String(err)` ném TypeError) → Node thoát mã 7 giữa chừng. Không có cơ chế flush; một lỗi lặp (timer ném mỗi vài ms) nuốt cả file log | Có nhưng **có lỗi thật** → đã sửa |
| Không mất dữ liệu hộp thư | Hộp thư là SQLite `synchronous=FULL`, mỗi `ingest` là giao dịch riêng nên một lỗi chưa bắt không làm mất tin đã commit; chưa có test nào chứng minh dưới lỗi chưa bắt | Đã đúng về thiết kế; **thiếu bằng chứng** → test tiến trình con thật |
| Helper chết → giám sát + backoff | **audio** (`audio.ts`): có, bảng cố định 500/1500/4000 ms, bỏ cuộc sau 3 lần; **không** có trạng thái "đang khôi phục" (giữ cache cũ như bình thường rồi đột ngột `helper-failed` rỗng). **la/supervisor**: có backoff mũ + trạng thái `retrying` + `disabled` (11 test `tests/la-server/supervisor.test.ts`) — đủ, không sửa. **gamepad + HUD** (`profiles/line-process.ts`): backoff 1→60 s vô hạn, không có trạng thái ra ngoài. **double-ctrl** (`key-tap.ts`): 1·2ⁿ s, tối đa 5 lần/2 phút (13 test). **thông báo Windows** (`modules/notifications.ts`): **không khởi động lại** — chết là chết, module báo ⚠ một lần | audio: sửa. la: đủ. gamepad/key-tap/notifications: ngoài vùng → YÊU CẦU kèm lõi dùng chung |

## 2. Đã làm

**Lõi thuần mới** (không import electron; đồng hồ/timer/rand truyền vào):
- `src/core/recovery-backoff.ts`: `nextBackoff(attempt, {baseMs,factor,maxMs,jitter,rand,delaysMs})` (không bao giờ NaN/âm/tràn; jitter chỉ giảm nên không vượt trần);
  `createRecoveryTracker({backoff,maxAttempts,healthyAfterMs,now})` — `start/launched/ready/died/stop/info`; `died()` trả `{retry,attempt,delayMs}` hoặc `{give-up}`;
  `info()` = `{phase: idle|starting|running|recovering|failed, attempt, maxAttempts, nextRetryAt, retryInMs, lastReason}` cho module phụ thuộc hiện "đang khôi phục".
- `src/core/recovery-supervisor.ts`: `createHelperSupervisor({start(hooks), backoff, onState, setTimer, now})` — giám sát chung (một lượt sống, callback lượt cũ bị bỏ, `retry()` thủ công) để gamepad/key-tap/thông báo Windows dùng.
- `src/core/recovery-errors.ts`: `describeError(any)` (không bao giờ ném: getter ném, `toString` ném, null-prototype, vòng tham chiếu, Proxy, Symbol, BigInt, chuỗi `cause`); `createLogLimiter` (5 dòng/khóa/10 s, bộ nhớ chặn 200 khóa, báo "đã lược N lần lặp").
- `src/core/recovery-renderer.ts`: `planRendererCrash` + `DEFAULT_RENDERER_POLICY` (250→500→1000 ms, 3 lần/60 s, grace treo 500 ms, nghỉ 60 s).

**`src/main/crash-recovery.ts`** (API cũ giữ nguyên, thêm tùy chọn):
- `CrashLoopGuard`: mặc định `baseDelayMs` 250 (trước 500). Khi truyền tường minh 500 vẫn đúng hành vi cũ (test cũ `tests/release/platform.test.ts` vẫn xanh).
- `attachRendererRecovery`: thêm **`unresponsive`** (chờ 500 ms nếu không `responsive` thì `forcefullyCrashRenderer()` + `reload()`), mỗi sự cố tính **một lần** và hẹn **một** lần tải lại (không tải đôi, `render-process-gone` do chính ta ép bị bỏ qua, chết hẳn thì hủy hẹn ép để không giết nhầm renderer mới);
  **không còn cửa sổ trống vĩnh viễn**: bỏ cuộc → `onGiveUp` + nghỉ 60 s rồi thử lại một lần (`cooldownMs`, 0 = hành vi cũ); `onState` (`recovering|recovered{ms}|given-up`); log "đã tạo lại sau N ms (lý do)".
  Index.ts/windows.ts **không cần sửa** để có phần này (hai nơi đã gọi `attachRendererRecovery` với mặc định).
- `installProcessHandlers(proc, log, notify, now, {flush, flushEveryMs, limit})`: không bao giờ ném (dùng `describeError`), giới hạn log lặp, chạy các hàm flush (try/catch riêng, ≤ 1 lần/2 s); `onFatalFlush(fn)` để nơi khác đăng ký flush sau khi bộ xử lý đã cài.

**`src/main/audio/audio.ts`** (chỉ phần giám sát): dùng `createRecoveryTracker` thay `failures/healthySince` (cùng ngữ nghĩa: bảng 500/1500/4000, bỏ cuộc sau 3, sống > 60 s thì đặt lại; `restartDelaysMs` vẫn dùng được). Helper chết → `state()` **giữ dữ liệu cũ + gắn `recovering`** `{phase,attempt,maxAttempts,retryInMs}` (chưa từng có dữ liệu thì `available:false, reason:"recovering"`), phát `onChange` ngay; có dữ liệu mới thì cờ biến mất. API mới `recovery(): RecoveryInfo`. `helper.ts` không đổi (không cần).

## 3. Đã chạy thật

Vitest (`tests/qa/recover`, 6 tệp, **59 test**, QA_SEED cố định 1103–1108 trong test; chạy lại với `QA_SEED=77 QA_RUNS=300` cũng xanh) — ✅ 59/59. Cùng lúc chạy test liên quan để chắc không hồi quy:
`tests/audio` + `tests/release/platform.test.ts` + `tests/redact/log-sanitize.test.ts` ✅ (tổng 153 test xanh, 1 skipped có sẵn). `npm run typecheck` ✅.

| Tệp | Nội dung | Số test |
| --- | --- | --- |
| `backoff.test.ts` | `nextBackoff` (ví dụ + 2 thuộc tính: đơn điệu/trần/jitter), tracker (bảng, healthy, idle, chuỗi sự kiện ngẫu nhiên 300 lần, tổng thời gian chờ) | 14 |
| `errors.test.ts` | `describeError` thù địch, bộ giới hạn log, `installProcessHandlers` (che khóa giả sinh lúc chạy + home, bão 10 000 lỗi, flush, `onFatalFlush`) | 12 |
| `renderer.test.ts` | kế hoạch tải lại, `attachRendererRecovery` (crash, clean-exit, tải đôi, treo→ép, tự hồi, bỏ cuộc + nghỉ 60 s, chuỗi sự kiện ngẫu nhiên 200 lần) | 15 |
| `audio-recover.test.ts` | trạng thái "đang khôi phục" giữ dữ liệu, bảng 500/1500/4000, bỏ cuộc, start lại, launch ném lỗi, stop giữa chừng, chuỗi sự kiện ngẫu nhiên | 9 |
| `supervisor.test.ts` | giám sát chung (+ thuộc tính "tối đa một lượt sống") | 6 |
| `process-inbox.test.ts` | **tiến trình con thật + SQLite thật**: ingest 300/500/200 sự kiện (seed 1/2/3) xen kẽ lỗi chưa bắt (7 kiểu, kể cả thù địch) cứ 5 sự kiện một lần → con sống tới cuối (mã 0), hộp thư có ĐÚNG số tin logic, `verifyInvariants()` rỗng, **chữ ký trùng khớp bản tham chiếu nạp không lỗi**, log không chứa khóa giả/home | 3 (+ child) |

**Đỏ trước, xanh sau** (lỗi thật ở `installProcessHandlers`): chạy `process-inbox.test.ts` với `crash-recovery.ts` bản cũ → 3/3 đỏ (con chết ở sự kiện thứ 20, đúng lúc lỗi thù địch đầu tiên nổ: `ACK 20 … expected 'DONE'`); một lần chạy riêng với bản cũ cho `exit=7`
(Node: "bộ xử lý uncaughtException tự ném"). Bản mới 3/3 xanh.

**Đo trong Electron cô lập** (`node tests/qa/recover/e2e-renderer.mjs --scenario all --rounds 10`; mỗi vòng: gửi 2 yêu cầu quyền (hook giữ kết nối) → làm renderer chết → gửi thêm 1 yêu cầu NGAY khi đang chết → đo → kiểm hàng đợi còn đủ 3 → quyết định từng yêu cầu và xem hook nhận trả lời):

| | Trước (build `main`) | Sau (nhánh này) |
| --- | --- | --- |
| `Page.crash` (reason `crashed`), 10 vòng — đo ngoài từ lệnh kill tới khi UI vẽ lại | 764 / **896** / 966 ms (min/trung vị/max) | 507 / **641** / 760 ms |
| `Page.crash` — trong app (log: `render-process-gone` → `did-finish-load`) | (chưa có log này) | 375 / **396** / 452 ms |
| `process.kill(pid renderer)` (reason `killed`), 10 vòng — đo ngoài | 666 / **764** / 826 ms | 399 / **537** / 690 ms |
| `kill` — trong app | — | 375 / **394** / 408 ms |
| Hàng đợi quyền sau khi renderer chết (3 yêu cầu, 1 trong số đó gửi lúc đang chết) | 3/3 (20/20 vòng) | **3/3** (20/20 vòng) |
| Hook nhận trả lời đúng sau khi quyết định ở renderer mới (≤ 3 s) | 20/20 vòng | **20/20 vòng**, trễ trả lời 13–33 ms |
| DOM renderer mới hiện yêu cầu quyền | có (20/20) | có (20/20) |
| Bão crash: 4 crash liên tiếp trong 60 s — thời gian tạo lại lần 1/2/3 | 826 / 1243 / **2325** ms (lần 3 > 2 s); lần 4 bỏ cuộc, **cửa sổ trống > 90 s** | 733 / 927 / **1401** ms; lần 4 bỏ cuộc (`onGiveUp`), **tự tạo lại sau 60 s nghỉ** (log: "đã tạo lại sau 407 ms (thử lại sau khi nghỉ)") |
| Renderer **treo** — `electron tests/qa/recover/electron-hang-harness.cjs` (treo bằng vòng lặp vô hạn trong cửa sổ của bài đo, chuột giả qua `sendInputEvent` để Chromium tự phát hiện) | **không bao giờ tạo lại**: 5 lần `unresponsive` trong 90 s, không log, không hành động | `unresponsive` tới sau 16,3 / 16,3 / 26,8 s (do Chromium, không phải ta); **từ sự kiện tới trang mới nạp xong: 996 / 1016 / 977 ms** (< 2 s), renderer mới thật sự sống (dấu của renderer cũ biến mất), log redacted |

Chú thích số đo: "đo ngoài" gồm cả độ trễ vòng dò CDP của bài đo (kết nối ws tới đích đang chết); số "trong app" là mốc chính xác của tiến trình chính. Trên máy đang tải (agent khác chạy song song) một lần đo
thô từng cho 2683 ms trong khi số trong app vẫn 524 ms ⇒ độ trễ nằm ở bài đo, nên bài đo ghi cả hai. Trong 20 vòng crash/kill cuối: 0 vòng phải thử lại lệnh crash; ở một lần chạy trước (5 vòng crash + 5 kill, ngay sau build) có 1/10 vòng — vòng crash đầu tiên, khởi động nguội 6 s — lệnh `Page.crash`
không có hiệu lực (log trống) — nghi lỗi của bài đo (đích CDP lúc vừa lên), không phải của sản phẩm; từ đó script tự phát hiện và thử lại một lần, ghi cờ `crashRetried` (0 lần trong lần chạy cuối).

⚠️ Không đo được / giới hạn: (a) bao lâu Chromium mới báo `unresponsive` (16–27 s trong 3 lần đo + 5 sự kiện chu kỳ ~16 s ở bản cũ) — ngoài tầm kiểm soát của app; "tạo lại < 2 s" tính TỪ sự kiện. (b) Trên máy yếu/đĩa chậm thời gian nạp trang có thể dài hơn: số 375–450 ms là máy này.
(c) Cửa sổ Cài đặt và Launcher dùng chung tiến trình renderer với island (`process-per-site`): kill renderer kéo cả ba; island + Cài đặt tạo lại qua `attachRendererRecovery`, Launcher tự `destroy()` và tạo lười khi mở lại (không đo riêng).
(d) Helper audio thật (PowerShell) không bị kill trong bài đo: logic giám sát được kiểm bằng helper giả + đồng hồ giả (đúng giao thức `AudioHelperHandle`); xem YÊU CẦU để người tích hợp tự thử kill `powershell.exe` do app sinh ra nếu muốn.

## 4. Lỗi tìm thấy

1. **(đã sửa)** `installProcessHandlers` ném bên trong bộ xử lý lỗi chưa bắt khi giá trị bị ném là `{ get stack(){throw…} }`, đối tượng có `toString` ném, hoặc `Object.create(null)` (`String(err)` → TypeError) ⇒ Node thoát mã 7, mất mọi dữ liệu đang nằm trong bộ nhớ. Test: `errors.test.ts` + `process-inbox.test.ts` (đỏ trước/xanh sau, mục 3).
2. **(đã sửa)** Renderer treo không bao giờ được tạo lại (không có handler `unresponsive`).
3. **(đã sửa)** Lần crash thứ 3 trong 60 s: tải lại sau 2000 ms + nạp trang = 2325 ms (> 2 s); và sau lần 4 cửa sổ trống mãi mãi (không `onGiveUp`, không nghỉ rồi thử lại).
4. **(đã sửa)** Bão lỗi lặp nuốt file log (xoay vòng 3×1 MB sẽ đẩy mất log trước đó): nay tối đa 5 dòng/khóa/10 s + 1 dòng "đã lược N lần".
5. **(chưa sửa — ngoài vùng)** `modules/notifications.ts` (nguồn thông báo Windows của hộp thư): tiến trình PowerShell chết thì **không bao giờ chạy lại**; hộp thư mất nguồn này tới khi tắt/bật lại module. Giải pháp có sẵn ở YÊU CẦU mục 3.
6. **(chưa sửa — ngoài vùng)** `key-tap.ts` bỏ cuộc vĩnh viễn sau 5 lần chết/2 phút (log, không báo người dùng); gamepad/HUD không phát trạng thái "đang khôi phục".

## 5. API/lệnh xuất ra

- Core: `nextBackoff`, `createRecoveryTracker`, `createHelperSupervisor`, `describeError`, `createLogLimiter`, `planRendererCrash`, `DEFAULT_RENDERER_POLICY` (`src/core/recovery-*.ts`).
- Main: `attachRendererRecovery(wc, {name, log, guard?, before?, onGiveUp?, onState?, unresponsiveGraceMs?, cooldownMs?})`, `installProcessHandlers(proc, log, notify, now?, {flush?, flushEveryMs?, limit?})`, `onFatalFlush(fn)`, `AudioService.recovery()` + `state().recovering`.
- Lệnh: `npx vitest run tests/qa/recover` · `node tests/qa/recover/e2e-renderer.mjs --scenario crash|kill|storm|all --rounds N --out kq.json` (cần `npm run build:main && npm run build:renderer`) · `node_modules/electron/dist/electron.exe tests/qa/recover/electron-hang-harness.cjs` (env `QA_WAIT_MS`, `QA_CRASH_RECOVERY_JS`).
  Hai script đo không phải test Vitest (không vào `npm test`); thêm vào `e2e`/`qa` nếu muốn (qa-e2e quyết định).

## 6. YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Flush dữ liệu khi có lỗi chưa bắt** (`src/main/index.ts`, trong `boot()` sau khi `store`, `chatStore`… sẵn sàng; `release.ts` đã cài bộ xử lý nên dùng `onFatalFlush`, đừng cài thêm):
   ```ts
   import { attachRendererRecovery, onFatalFlush } from "./crash-recovery";
   onFatalFlush(() => store.flush());
   onFatalFlush(() => chatStore.flush());
   onFatalFlush(() => hub.perm?.rules.flush());
   ```
   (Hộp thư SQLite không cần: mỗi ingest là một giao dịch `synchronous=FULL`.)
2. **Renderer — không bắt buộc**, đã hoạt động với mặc định. Nên thêm ở `index.ts` (island) để người dùng biết khi app bỏ cuộc tạm thời:
   ```ts
   attachRendererRecovery(ctx.island.webContents, {
     name: "island", log: releaseLog(),
     before: () => { if (alive(ctx.island)) ctx.island.setIgnoreMouseEvents(true, { forward: true }); },
     onGiveUp: () => { try { new Notification({ title: "Agent Island", body: vi() ? "Giao diện bị sập liên tục; sẽ thử lại sau 1 phút. Chi tiết trong log." : "The UI keeps crashing; retrying in a minute. See the log." }).show(); } catch { /* */ } },
   });
   ```
3. **Thông báo Windows tự chạy lại + trạng thái** (`src/main/modules/notifications.ts`, hàm `startMirror`): thay `proc.on("exit")` kết thúc bằng giám sát chung
   ```ts
   import { createHelperSupervisor } from "../../core/recovery-supervisor";
   // trong Run: r.sup = createHelperSupervisor({
   //   start: (h) => { const p = spawnPs(writeScript("notifications.ps1", WIN_PROBE), (line) => { h.ready(); /* xử lý dòng như cũ */ });
   //                   p.on("exit", (code) => h.died(`mã ${code ?? "?"}`)); r.proc = p; return { stop: () => { try { p.kill(); } catch {} } }; },
   //   backoff: { baseMs: 1000, maxMs: 30000 }, maxAttempts: 8,
   //   onState: (i) => { r.access = i.phase === "running" ? r.accessReal : i.phase === "recovering" ? "starting" : i.phase === "failed" ? "error" : r.access; r.publish(); },
   //   log: (m) => r.ctx.log(m) });
   ```
   và sau khi chạy lại gọi `notifResync()` (đã có) để hộp thư bù toast lỡ trong lúc chết. Tương tự cho `key-tap.ts`/gamepad nếu muốn hiện "đang khôi phục".
4. **Giao diện âm thanh** (`src/renderer/ent/audio-model.ts`, `AudioMixer.tsx`, `i18n/ent.ts`): `state.recovering` (`{phase,attempt,maxAttempts,retryInMs}`) có mặt khi helper đang được khởi động lại, `state.available` vẫn `true` với dữ liệu cũ:
   làm mờ điều khiển + dòng "Đang khôi phục trình âm thanh (lần {attempt}/{maxAttempts})…" (vi) / "Recovering the audio helper (attempt {attempt}/{maxAttempts})…" (en); khi chưa từng có dữ liệu `reason === "recovering"` → thêm vào `UnavailableReason` với cùng câu.
   Kiểu: `AudioStateRecovering` xuất từ `src/main/audio/audio.ts`; cân nhắc thêm `recovering?: RecoveryInfo` vào `AudioState` (`src/core/ent-types.ts`, tệp chung) thay vì kiểu giao.
5. **Script**: nếu muốn chạy trong CI/`npm run qa`: `"e2e:recover": "node tests/qa/recover/e2e-renderer.mjs --scenario crash --rounds 3"` (chỉ khi runner có Electron + màn hình; ghi `continue-on-error` như các bài e2e khác).
6. `docs/qa-matrix.md` (qa-ci): ô "khôi phục renderer" đã tự đo ✅ trên Windows 11 + Electron 45 (số ở mục 3); ô máy yếu/đa màn hình vẫn ⚠️ cần người thử.
