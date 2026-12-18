# UX-B · ux-ctl — Trang "Điều khiển nhanh" kiểu Control Center

Nhánh `feat/ux-ctl`. Môi trường đo: Windows 11 build 10.0.26300 (laptop), Snipping Tool `Microsoft.ScreenSketch 11.2610.23.0`, Electron 45.

Ảnh: trước `img/ux-ctl-before.png`, sau (vi 100%) `img/ux-ctl-after-vi.png`, sau (en, chữ 200%) `img/ux-ctl-after-en-200.png`. Cả ba chụp bằng adapter GIẢ (mock) trong môi trường cô lập, không chứa dữ liệu thật.

## 1. Đã làm

Trang chia 3 nhóm (`<section class="ctl-group">`):

| Nhóm | Ô | Phím tắt |
|---|---|---|
| Kết nối | Wi-Fi, Bluetooth, **Điểm phát sóng (Mobile Hotspot)**, **Chế độ máy bay** | W, B, **H**, **A** |
| Chụp & quay | **Chụp màn hình**, **Quay màn hình** | **S**, **R** |
| Màn hình & âm thanh | **Độ sáng** (cùng thẻ với âm lượng), âm lượng, **Micro tắt/bật**, ứng dụng | **C** (micro), M, ↑↓ |

Từng ô:
- **Hotspot**: WinRT `NetworkOperatorTetheringManager` chạy trong PowerShell thường trú. Đọc trạng thái thật (tắt/bật/đang chuyển, số máy đang kết nối, tối đa). Không có Internet để chia sẻ → ô xám kèm lý do "Cần có kết nối Internet để chia sẻ"; chính sách chặn/máy không hỗ trợ → xám/ẩn theo `tileMode`. Bật/tắt có timeout 30 s.
- **Máy bay**: = tất cả WinRT Radio tắt. Worker nhớ radio nào đang bật để bật lại; mất bộ nhớ (worker khởi động lại) thì khôi phục Wi-Fi/Bluetooth/Mobile Broadband.
- **Độ sáng**: WMI `root/wmi` (`WmiMonitorBrightness` / `WmiSetBrightness`), chỉ màn hình trong của laptop; máy bàn → ẩn.
- **Micro**: Core Audio endpoint ghi âm mặc định, tắt/bật tiếng; không có micro → ẩn.
- **Chụp màn hình / Quay màn hình**: mở lớp phủ Snipping Tool bằng URI `ms-screenclip:`, rồi dùng UI Automation (`CaptureModeToggleSwitch`) đặt đúng chế độ (chụp/quay) vì lớp phủ nhớ chế độ lần trước.
  - **Island không lọt vào ảnh/video**: kênh mới `controls:capture(mode)` gọi `CaptureGuard` (`controls-win/capture-guard.ts`, hàm thuần, test bằng đồng hồ giả). Trước khi mở Snipping Tool, guard bật `setContentProtection(true)` (Electron đặt `WDA_EXCLUDEFROMCAPTURE`), thăm dò `captureActive` mỗi 700 ms, kết thúc sau khi thấy lớp phủ rồi 3 lần vắng, hoặc 12 s không thấy lớp phủ, hoặc trần 10 phút (chụp)/4 giờ (quay); rồi trả `setContentProtection` về đúng cài đặt `hideFromCapture` của người dùng. Island tự thu gọn khi chụp/quay bắt đầu.
  - **Phát hiện năng lực**: chụp = có khóa registry `HKCR\ms-screenclip`; quay = quét `SnippingTool.exe` của gói `Microsoft.ScreenSketch` tìm chuỗi UTF-16 `RecordingAreaIndicatorWindow`. Máy không hỗ trợ → ô bị ẩn (`no-capture`/`unsupported`).
- Mỗi ô: trạng thái đọc lại từ hệ thống (Wi-Fi/BT/radio/hotspot/máy bay/màn hình mỗi 5 s, âm thanh + micro mỗi 1 s, chỉ khi tab đang mở — lease `controls:watch`); bật/tắt lạc quan (`optimistic.ts`) có hoàn lại khi lỗi + thông báo `role=alert` ngắn; ô không dùng được thì ẩn (không có thiết bị) hoặc xám kèm lý do (có thể khắc phục: không Internet, chính sách, bận); đang chờ thì `aria-busy`; skeleton khi chưa đọc xong. `PENDING_MAX_MS` nâng 20 s → 40 s cho hotspot.
- Icon mới tự vẽ trong `controls/icons.tsx`: Hotspot, Airplane, Sun, Mic, MicOff, Screenshot, Record. CSS chỉ dùng token `var(--ai-*)`, tiền tố `ctl-`, chỉ animate transform/opacity.
- i18n vi + en đầy đủ trong `i18n/controls.ts`.
- Biến môi trường test/UI: `AGENT_ISLAND_MOCK_CONTROLS_OPTS` (JSON `MockOptions`: giả lập máy không có độ sáng/quay/micro, hotspot xám…) — chỉ dùng với `AGENT_ISLAND_MOCK_CONTROLS=1`.

Tệp chính: `src/main/modules/controls.ts`, `src/main/modules/controls-win/{script,types,extras,reason,audio,mock,capture-guard}.ts`, `src/platform/windows-controls.ts`, `src/main/features/controls.ts` (`startCapture`, `makeCaptureGuard`, `captureGuardActive`), `src/renderer/ControlsTab.tsx`, `src/renderer/controls/{Tile,tiles,Sound,icons,keys,useControls}.ts(x)`, `src/renderer/styles/controls.css`, `src/renderer/i18n/controls.ts`, `src/renderer/types/controls.d.ts`.

## 2. Đã chạy thật

Kiểm tra tĩnh / tự động:
- ✅ `npm run typecheck` (main + renderer), `npx vite build`.
- ✅ `npx vitest run tests/controls`: **117 test, 11 tệp** đều qua (mới: `extras.test.ts` — bộ phân tích + `reasonOf` + `tileMode` + kiểm tĩnh script không có dấu backtick/`${`; `guard.test.ts` — 11 test đồng hồ giả; cập nhật `feature/service/adapter/renderer-logic`).
- ✅ `tests/design-gates tests/a11y tests/integrate tests/rails tests/design`: 24 tệp, 339 test qua (không tăng baseline).
- ✅ `node scripts/check-ownership.mjs controls HEAD`: mọi tệp trong vùng.

Adapter THẬT trên máy này (đọc, rồi thử đổi và hoàn lại ngay):
| Ô | Kết quả |
|---|---|
| Khả năng chụp/quay | ✅ `{shot:true, record:true}` (1117 ms lần đầu, gồm biên dịch C#) |
| Hotspot đọc | ✅ tắt, tối đa 8 máy, năng lực `Enabled`, 93 ms |
| Hotspot tắt khi đang tắt | ✅ trả ok, không gọi Stop, trạng thái không đổi |
| Máy bay đọc | ✅ on=false, 2 radio, 51 ms |
| Máy bay (chỉ Bluetooth, tham số `kinds`) | ✅ BT bật → máy bay BẬT → BT tắt → máy bay TẮT → BT bật lại → hoàn về BT tắt như ban đầu. Wi-Fi không bị chạm |
| Độ sáng | ✅ đọc 100 (101 mức, 378 ms lần đầu, ~22 ms sau) → đặt 99 → đọc 99 → hoàn 100 |
| Micro | ✅ không tắt → tắt → đọc lại tắt → hoàn bật như cũ |
| Chụp | ✅ ok sau 2395 ms (lạnh); `captureActive` = true; lớp phủ ở chế độ chụp |
| Quay | ✅ ok sau 3069 ms; công tắc chuyển sang quay; lần chụp kế đặt lại chế độ chụp (2408 ms) |
| Luồng quay thủ công | ✅ vùng nhỏ → hiện `RecordingAreaIndicatorWindow` + "Recording toolbar" → Hủy; hộp thoại xin quyền micro lần đầu đã trả lời "Không"; không lưu tệp |

E2E app cô lập (`AGENT_ISLAND_HOME` + `--user-data-dir` + CDP riêng, adapter thật, thoát bằng `Browser.close`):
- ✅ `hideFromCapture=false` (mặc định): `GetWindowDisplayAffinity` **0x0 → 0x11 trong phiên chụp → 0x0 khoảng 2,0 s sau khi lớp phủ đóng**; ảnh GDI chụp giữa phiên không có island; `controls:capture` trả `{ok:true}` ~1,7 s; island tự thu gọn.
- ✅ `hideFromCapture=true`: giữ 0x11 trước/trong/sau (được khôi phục đúng cài đặt người dùng).
- ✅ Mặc định `hideFromCapture` = false (affinity 0x0 trên hồ sơ mới).
- ✅ UI với mock: thứ tự nhóm, hotspot "Đang chuyển…" + `aria-busy` + đọc lại, máy bay đổi Wi-Fi/BT, phím H/C, chụp khóa cả hai ô rồi island thu gọn, aria-label đủ, không lỗi console.
- ✅ Đường lỗi: hotspot hoàn lại + thông báo "Không thực hiện được: Cần có kết nối Internet để chia sẻ"; chụp lỗi thì island KHÔNG thu gọn; micro hoàn lại.
- ✅ Ảnh chụp đã xem: vi 100%, en chữ 200%, vi DPR 2 với ô vắng (không có độ sáng/quay/micro, hotspot xám) và adapter thật — bố cục vừa, ô lẻ cuối chiếm cả hàng, cuộn trong island.

⚠️ **Chưa thử thật** (có chủ đích):
- **Bật/tắt hotspot thật**: máy chỉ có Wi-Fi, bật hotspot có thể làm mất kết nối của người dùng. Mới kiểm đọc trạng thái + năng lực + đường "tắt khi đang tắt" + đường lỗi bằng mock.
- **Máy bay với Wi-Fi**: đường mã giống hệt (chỉ khác loại radio), đã thử qua Bluetooth.
- **Quay đến khi kết thúc và lưu tệp**: chỉ mới bắt đầu rồi Hủy.
- Nhiều màn hình / DPI khác nhau của lớp phủ chụp; Windows 10 (không có máy).
- Hiển thị island trong video quay thật (chỉ kiểm chụp ảnh GDI + `GetWindowDisplayAffinity`; cơ chế như nhau nhưng chưa xem video).

## 3. Không làm (và vì sao)

- **Tiết kiệm pin**: không có API công khai để bật/tắt (mẹo ngưỡng `ESBATTTHRESHOLD` là hack, vô nghĩa khi cắm điện).
- **Không làm phiền / Focus assist**: không có API công khai, phải ghi HKCU (cấm khi kiểm thử).
- **Night light**: blob nhị phân registry không tài liệu, dễ hỏng giữa các bản Windows.
- **Khóa xoay màn hình**: máy bàn/không lật được, không thể kiểm.
- **Độ sáng màn hình ngoài (DDC/CI)**: ngoài phạm vi, chưa có API ổn định.
- **Game Bar (Win+Alt+R)**: không dùng — Snipping Tool + UIA chạy được và không cần SendInput.
- URI mới `ms-screenclip://capture/image|video?...` không dùng: ShellExecute chỉ mở cửa sổ chính (cần danh tính gói/redirect-uri). Dùng URI cũ `ms-screenclip:`.

## 4. Giới hạn / giả định (có thể sai)

- Năng lực quay dựa vào chuỗi trong tệp exe, không dựa số phiên bản; coi bản Snipping Tool nào có cửa sổ `RecordingAreaIndicatorWindow` là quay được (chỉ kiểm ở 11.2610; chưa đối chiếu số phiên bản tối thiểu có quay video).
- Dựa vào AutomationId `CaptureModeToggleSwitch` của Snipping Tool; nếu bản sau đổi tên, chụp vẫn mở lớp phủ nhưng quay báo `unsupported` (và ô quay sẽ xám). URI `ms-screenclip:` cũ chỉ kiểm ở 11.2610.
- Snipping Tool không thoát khi lớp phủ đóng nên phát hiện phiên dựa vào lớp cửa sổ (`SnipOverlayRootWindow`, `RecordingAreaIndicatorWindow`), không dựa tiến trình. Sau phiên, cửa sổ chính "Snipping Tool" bật lên (hành vi của ứng dụng đó).
- Bộ nhớ khôi phục radio của "máy bay" nằm trong RAM; worker khởi động lại thì dùng mặc định Wi-Fi/Bluetooth/Mobile Broadband. Cờ máy bay hệ thống (`HKLM…SystemRadioState`) chỉ đọc nên ô = "mọi radio tắt".
- Quyền bảo vệ chụp chỉ áp dụng cho phiên bắt đầu từ tab này; Print Screen / Win+Shift+S / OBS do `hideFromCapture` (mặc định tắt) hoặc ux-smart-core lo.
- Ngoài thời gian một phiên, island hiện trong ảnh chụp nếu `hideFromCapture` tắt — đúng thiết kế.

## 5. YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Từ khóa tìm kiếm** (`src/core/settings-export.ts`, ngoài vùng của tôi): thêm cho trang điều khiển: hotspot / điểm phát sóng, máy bay / airplane, chụp màn hình / screenshot, quay màn hình / record, độ sáng / brightness, micro / microphone.
2. **ux-smart-core**: khi tự bật/tắt `setContentProtection` theo luật riêng, phải OR với `captureGuardActive()` (xuất từ `src/main/features/controls.ts`), nếu không hai bên giành nhau và island có thể hiện lại giữa phiên chụp.
3. Preload `NAMESPACES` đã có `controls`, không cần sửa; kênh mới là `controls:capture` (gọi qua `window.island.controls.invoke("capture", mode)`; `invoke` thô không cho phép kênh này).
4. Ảnh nền thị giác: module điều khiển tắt trong baseline nên baseline không đổi; nếu muốn thêm cảnh trực quan cho tab này, dùng `AGENT_ISLAND_MOCK_CONTROLS=1` (+ `AGENT_ISLAND_TAB=controls`).
5. Quyền/riêng tư: `requiredPermissions` của module đã cập nhật (hotspot, máy bay, độ sáng, micro, chụp/quay). Nếu có trang "quyền & dữ liệu" tổng hợp, nên lấy từ đó.
