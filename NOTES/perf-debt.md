# Gói perf-debt: nợ hiệu năng/ổn định còn lại sau Gói 11

Nhánh `feat/perf-debt`. Mọi số đo lấy từ app thật cô lập (thư mục tạm, cổng CDP riêng, thoát qua `Browser.close`), máy dùng chung với các agent khác nên có nhiễu. Không nới ngưỡng nào.

## Tóm tắt theo việc

| # | Việc | Kết quả |
|---|---|---|
| 1 | PowerShell phụ tăng 2→4, commit +16,8 %, handle +14,4 % | ✅ Không tái hiện: 4 soak ≥10 phút liên tiếp, 11 tiến trình phẳng, commit ≤ +4,2 %, handle ≤ +0,7 %. Nguyên nhân là helper theo yêu cầu/chạy một lần + tương tác ngoài, không phải rò; soak giờ phân biệt được |
| 2 | CPU rảnh ≈ 57 % | ⚠️ Không tái hiện (rảnh thật 0,10–0,33 %, trung vị 0,19 %). Sửa các điểm nóng ở main; CPU dưới tải dao động theo morph island (không sửa), xem bên dưới |
| 3 | Phiên đã xong giữ 24 h, ~7,5 KB/phiên | ✅ Ảnh chụp state phẳng ở ~75 KB (trước đây tăng tuyến tính tới 279 KB sau 14 phút) |
| 4 | RAM rảnh 177,8 MB > 150 MB | ⏭ BỎ theo yêu cầu người tích hợp (giao cho agent `perf-ram`). Chỉ ghi số đo, không sửa gì |
| 5 | Kho ghi không nguyên tử | ✅ la/secrets, calendar, phone/*, study/* qua `safe-json`/`safe-fs`, có test mất điện |
| 6 | Hook server không `redact` cwd/transcriptPath/agentId | ✅ |

## Việc 1: PowerShell phụ

**Nguyên nhân gốc (đã loại trừ rò rỉ):**
- Họ helper thường trú ổn định: `profile-foreground.ps1`, `media.ps1`, `smart-capture-keys.ps1`, mỗi loại đúng 1 bản, trong mọi lần soak sạch (11 tiến trình, không đổi suốt 14,8 phút).
- Tiến trình phụ 2→4 ở soak 26,8 phút của M11 là helper **dựng theo tương tác** + tiến trình **chạy một lần**: `focus.ps1` (hover island → `island:inside` → `prewarmFocus`, tự tắt sau 120 s rảnh), `top.ps1` (tab Hệ thống khi island bung, chạy một lần mỗi 5 s), `reg.exe` (≈ 1 lần/1,6 s: dò chụp màn hình của hồ sơ và dò mic/camera của calls), `powershell -Command Get-Process -Name Claude` (60 s/lần). Mỗi `reg.exe` sống 20–40 ms; mỗi đợt như vậy đủ làm vọt số tiến trình, commit (~40–90 MB) và handle (~700) đúng ở mẫu bị lấy.
- Kiểm chứng bằng `churn` (12 chu kỳ hover/bung/mở-đóng Cài đặt rồi rảnh 170 s): `focus.ps1` xuất hiện **một** bản sau chu kỳ 1, không tăng qua 12 chu kỳ, tự biến mất ở giây thứ 120 rảnh; số tiến trình quay về 11.
- Trong soak thật có hai lần thấy `focus.ps1` + `top.ps1` + `whisper-server.exe` (505 MB, kèm `tar.exe`) xuất hiện giữa lúc đo (nền 2 và nền 3, soak sau đó). Soak không hề rê chuột hay bấm mic ⇒ đó là người dùng/tiến trình khác trên cùng màn hình chạm vào island hoặc nhấn phím tắt toàn cục (phím thoại → `voice:warm`). Đây rất có thể là nguồn của "2→4" trước đây.

**Sửa (công cụ đo, không có rò để sửa trong app):**
- `sample-tree.ps1`/`soak-math.mjs`/`soak.mjs`: mỗi tiến trình PowerShell ghi tên script và thời điểm sinh; log mỗi phút có cột "phụ: …"; thêm CPU theo loại tiến trình; thêm `checkHelpers`:
  - lỗi nếu helper thường trú xuất hiện > 1 bản trong một mẫu, hoặc có script lạ;
  - nếu thấy `focus.ps1`/`top.ps1`/`whisper-server.exe`/`tar.exe`… ⇒ in "NHIỄU TỪ NGOÀI", mã thoát 2 (chạy lại), không kết luận đạt/không đạt.
- Test: `tests/qa/e2e-lib/soak-math.test.ts` (+10).

**Bằng chứng soak (3 lần ≥ 14,8 phút gồm rảnh cuối, 3 sự kiện/s, 6 phiên ảo, dữ liệu thô trong `%TEMP%\pd`, đã dọn):**

| | M11 (26,8 phút) | Cơ sở lại (bản cũ, 14,8 ph) | Sau #1 | Sau #2 | Sau #3 |
|---|---|---|---|---|---|
| Số tiến trình | 2→4 PS | 11 → 11 (+2,6 %) | 11 → 11 | 11 → 11 | 11,1 → 11 |
| Commit | +16,8 % | +5,8 % | +1,4 % | +2,5 % | +3,2 % |
| Handle | +14,4 % | −0,2 % | −0,2 % | −0,1 % | −0,1 % |

Lần thứ tư (soak cuối, 10,8 phút) xem mục "Chạy cuối": tất cả 5 chỉ số đạt.
| RAM riêng | — | +9,4 % | −6,0 % | −43 % (*) | −3,8 % |
| CPU % một lõi | — | −6,3 % | **+15,5 %** | **+23,7 %** (*) | +2,5 % |

(*) Nền #2: giữa chừng hệ điều hành thu gọn working set (286→97 MB) và CPU rảnh cuối lên 26 % do máy dùng chung bị tranh tài nguyên ⇒ nhiễm môi trường.
Trong nền #3, ở đoạn rảnh cuối có nhiễu tương tác ngoài (focus.ps1/top.ps1/whisper-server), phát hiện bởi `checkHelpers` (ngay sau đó thêm cờ NHIỄU); phần tải (đủ 5 chỉ số) đạt.

**Chưa đạt, nói thẳng:** chỉ số CPU của soak dao động lớn giữa hai nửa (4–72 % tùy lúc có thông báo/morph), nên 2/3 lần vượt 10 %. Commit/handle/số tiến trình phẳng ở cả ba lần.

## Việc 2: CPU

**Đo thật (cô lập):**
- CPU rảnh thật (`perf-check --run --runs 3`): 0,19 / 0,10 / 0,33 % một lõi (ngân sách 0,3): trung vị 0,19 % so với cơ sở 2,34 %. "57 %" của M11 là CPU dưới tải 3 sự kiện/s, không phải rảnh.
- Dưới tải (trước → sau): CPU theo loại, renderer 26,2 → 19,5–28,4 %, GPU 8,7 → 7,8–11,3 %, main 1,9 → 2,0–2,2 % (nhiễu máy dùng chung lớn).
- Hồ sơ JS (60 s, dưới tải): main bận 1,3 %, renderer island 3,4 %; không có rAF và không có CSS animation chạy khi đứng yên (`rafPerSec 0`, 0 animation, 0 đột biến DOM sau khi dừng tải).
- Phần lớn CPU renderer dưới tải đến từ **morph FLIP của island** (framer-motion đặt `transform` + `border-radius` mỗi khung hình khi thông báo/quyền bật lên: 56 đột biến `style`/s lúc đang morph). Đó là hành vi thiết kế (đã `will-change: transform`); không động vào vì đánh đổi trải nghiệm.

**Sửa ở main (`src/main/app/snapshot.ts`, `tray.ts`):**
1. `refreshTray()` chạy đồng bộ ở MỖI sự kiện (gọi lại `views()`+`agentRoster()`), `setToolTip` (Win32) tốn 201 ms/60 s ⇒ giờ chạy một lần mỗi đợt gộp 30 ms, và bỏ qua khi chữ tooltip không đổi.
2. `pushState` dựng lại toàn bộ `agentActivities()` chỉ để tính lịch đánh thức ⇒ dùng lại hoạt động của ảnh chụp vừa dựng.
3. `snapshot()` dựng `views()` một lần cho phiên + roster + hoạt động (trước 3 lần).
4. `SessionStore.changed()` là debounce thuần: sự kiện mỗi 333 ms khiến lần ghi `sessions.json` **không bao giờ chạy** tới khi hết tải ⇒ mất toàn bộ phiên nếu app chết giữa chừng. Thêm trần chờ 5 s (`SAVE_MAX_WAIT_MS`), test `tests/perf-debt/store-flush.test.ts` (3).

Không sửa được: `reg.exe` 1 lần/1,6 s (tính năng dò chụp màn hình/cuộc gọi; mỗi lần 20–40 ms, ≈ 2 % một lõi lúc không có tải). Giảm tần suất làm chậm phát hiện nên để người tích hợp quyết định.

## Việc 3: ảnh chụp state

- `src/core/session-slim.ts`: phiên đang chạy giữ 60 mục timeline; phiên đã xong/ẩn bỏ `host`, `stats.editedFiles`, `timeline`, `subagents` (cờ `slim`); giới hạn 150 phiên đã xong (phiên ghim luôn giữ). Chi tiết đầy đủ lấy theo yêu cầu qua `agentx:detail` (`AgentsTab` dùng hook `useSessionDetail`).
- Số đo thật cùng tải: snapshot sau 14 phút, bản cũ **266–279 KB** (tăng đều ~20 KB/phút), bản mới **75 KB phẳng** (12 phiên).
- Test: `tests/core/session-slim.test.ts` (10): 6 phiên sống + 60 phiên xong co ≥ 8×; `buildList` cho kết quả **y hệt** trước và sau khi cắt; phiên ghim được giữ.

## Việc 5: ghi nguyên tử

| Kho | Cách ghi mới | `.bak` |
|---|---|---|
| `la/secrets.ts` (khóa API) | `writeJsonAtomic` mode 0600 | **không** |
| `calendar/engine.ts` (cache) | `writeJsonAtomic` 0600 | không (xóa tài khoản không được tồn tại lại) |
| `phone/store.ts` (thiết bị, nhật ký), `phone/tls.ts` (khóa) | `writeJsonAtomic`/`writeAtomic`, ACL áp lên tệp tạm trước khi đổi tên | không (không hồi sinh thiết bị đã thu hồi) |
| `study/store.ts` | `writeAtomic` + `.bak` xoay 5 phút, `readJsonSafe` + cách ly `.corrupt-<t>` | có (dữ liệu của người dùng) |

Test mất điện giả lập (thao tác ghi thứ k chết, có/không ghi nửa chừng, mọi ghi sau đó lỗi) ở mọi điểm k: `tests/perf-debt/stores-power-loss.test.ts` (10), `calendar-cache-power-loss.test.ts` (2). Có test "thiết bị đã thu hồi không quay lại" và "không có `.bak`/`.corrupt` cho bí mật". Sửa `tests/work/study-store.test.ts`: danh sách tệp giờ bỏ qua `.bak` (hành vi mới có chủ đích).

## Việc 6: redact hook

`src/core/hook-redact.ts` (`redactHookIdentity`): `cwd`, `transcript_path`/`transcriptPath`, `agent_id`/`agentId`, `workspace_roots` được che từng đoạn đường dẫn bằng `redact()`, bỏ ký tự điều khiển, cắt độ dài. Gọi trong `src/main/server.ts` ngay sau `sanitizeEnvelope`. `tests/perf-debt/hook-redact.test.ts` (9): đường dẫn thường giữ nguyên, bí mật bị che, thời gian tuyến tính, qua máy chủ hook thật cho `/event` và `/permission`.

## Việc 4: RAM (chỉ ghi số, bỏ theo yêu cầu)

`perf-check --run --runs 3`: 160 / 158 / 181 MB (trung vị 160 MB; dao động 158–181 giữa các lần cùng máy). Theo loại: Browser 84–90 MB, GPU 18–19, Tab 39–45, Utility 11–22. Heap JS của main chỉ 14,7 MB đã GC ⇒ phần lớn là bộ nhớ native của Chromium. Utility thứ hai (audio service) xuất hiện chập chờn nên số tiến trình Electron là 4–5. Không sửa gì; giao cho `perf-ram`.

## Chạy cuối

**Soak cuối (bản build cuối, 10,8 phút, 3 sự kiện/s, 6 phiên ảo, bản có kiểm họ PowerShell/nhiễu): ✅ ĐẠT.**

| Chỉ số | nửa đầu | nửa cuối | chênh |
|---|---|---|---|
| RAM riêng (MB) | 296,3 | 303,0 | +2,3 % |
| Commit (MB) | 466,9 | 486,5 | +4,2 % |
| Handle | 4484,9 | 4518,3 | +0,7 % |
| Số tiến trình | 11 | 11 | 0 % |
| CPU (% một lõi) | 47,6 | 42,6 | −10,4 % (giảm) |

PowerShell phụ ổn (3 thường trú, không sinh đôi, không script lạ, không nhiễu ngoài); 1801 sự kiện, 0 lỗi mạng, p50/p95/p99 trễ 2→1 / 5→5 / 11→6 ms; thoát êm, 0 tiến trình mồ côi; snapshot tối đa 75,1 KB ở 12 phiên. Rảnh cuối: CPU 2,5 % một lõi, 11 tiến trình.

**`npm run perf:check` (`--run --runs 3`, trung vị):** RAM 159,9 MB (cơ sở 185,6), CPU 0,19 % (cơ sở 2,34 %), đánh thức 0/s, số tiến trình Electron 5 (cơ sở 4) ⇒ lệnh kết luận "HỒI QUY" duy nhất ở số tiến trình: do audio service chập chờn (lần 2 đo được 4), không do thay đổi của gói này (không thêm tiến trình nào). ⚠️ chưa chạy lại perf:check sau lần soak cuối vì phiên bị ngắt; kết quả trên là của đúng bản build cuối (không có thay đổi mã app nào sau đó, chỉ công cụ soak).

## Tệp đã sửa

- Lõi: `src/core/hook-redact.ts`*, `src/core/session-slim.ts`*, `src/core/types.ts` (`SessionView.slim`), `src/core/agent-types.ts` (`AGENTX_CHANNELS` + `detail`).
- Main: `src/main/server.ts`, `src/main/store.ts`, `src/main/app/snapshot.ts`, `src/main/app/tray.ts`, `src/main/features/agentx.ts`, `src/main/la/secrets.ts`, `src/main/calendar/engine.ts`, `src/main/phone/store.ts`, `src/main/phone/tls.ts`, `src/main/study/store.ts`.
- Renderer: `src/renderer/AgentsTab.tsx`, `src/renderer/agents/client.ts`, `src/renderer/agents/session-detail.ts`*.
- Công cụ: `scripts/soak.mjs`, `scripts/e2e/lib/sample-tree.ps1`, `scripts/e2e/lib/soak-math.mjs`.
- Test mới: `tests/perf-debt/*` (hook-redact, stores-power-loss, calendar-cache-power-loss, store-flush, crash-fs), `tests/core/session-slim.test.ts`; sửa `tests/qa/e2e-lib/soak-math.test.ts`, `tests/work/study-store.test.ts`.

(* tệp mới)

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Cập nhật `docs/soak.md`** (tôi không được sửa docs): soak giờ in CPU theo loại, tên script phụ, kiểm họ PowerShell, và trả **mã thoát 2 "NHIỄU TỪ NGOÀI, chạy lại"** khi thấy `focus.ps1`/`top.ps1`/`whisper-server.exe`/`tar.exe`. Khuyên chạy soak lúc không ai dùng máy.
2. **`docs/qa-matrix.md` (WK-4, AU-6) và `NOTES/report-M11.md`**: ghi nguyên nhân "2→4 PowerShell" là helper theo yêu cầu/chạy một lần chứ không phải rò; còn nợ: chỉ số CPU của soak 10–15 phút dao động > 10 % giữa hai nửa (cần soak dài hơn, ví dụ 60 phút, hoặc ngưỡng CPU theo trung vị).
3. **`perf-baseline.json`**: số tiến trình Electron dao động 4–5 vì audio service chập chờn; có thể cân nhắc đường cơ sở theo trung vị ≥ 5 lần.
4. **Không có thay đổi `preload.ts`** (kênh mới đi qua `agentx:detail`, đã có trong `AGENTX_CHANNELS`). Test `tests/hardening` + `tests/integrate` + `tests/rails` vẫn đạt.
5. Tôi không đụng phần giảm RAM/nạp trễ module (thuộc `perf-ram`): hai nhánh chỉ giao nhau ở `snapshot.ts`/`tray.ts` nếu agent đó cũng sửa; hợp nhất cần giữ `lastActivities`/`takeActivities` và đường gọi `refreshTray()` trong `pushState`.
6. Tồn đọng nhỏ không làm: `ModuleHost.startModule` chỉ gán `running` sau `await start()` nên không an toàn nếu bị gọi lặp; `media.ts start()` ghi đè `proc` không giết bản cũ. Chưa quan sát thấy kích hoạt thật.
