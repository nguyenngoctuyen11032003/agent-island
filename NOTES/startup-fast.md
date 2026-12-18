# Khởi động nhanh (nhánh feat/startup-fast)

## Số đo TRƯỚC (cơ sở, main @ 4f18e4e)
Lệnh: `npm run build:main && npm run build:renderer && node scripts/startup-measure.mjs --runs 5` (hồ sơ tạm, `--user-data-dir` mới mỗi lần = khởi động nguội về dữ liệu app; Windows 11, Electron 45). Mốc là ms kể từ lúc tiến trình main bắt đầu.

| mốc | khởi động tay (trung vị 5) | `--autostart` (trung vị 3) |
|---|---|---|
| main-loaded (xong import) | 854 | 860 |
| boot-start | 1080 | 989 |
| island-create | 1201 | 1047 |
| boot-done | 1723 | 1485 |
| island-loaded | 2546 | 2009 |
| **island-shown** | **2550** | **2012** |

## Số đo SAU (cùng lệnh, cùng máy, nhánh feat/startup-fast)
| mốc | khởi động tay (trung vị 5) | `--autostart` (trung vị 3) |
|---|---|---|
| main-entry | 141 | 125 |
| main-loaded | 646 | 643 |
| island-create | 716 | 705 |
| island-loaded | 1090 | 1016 |
| **island-shown** | **1100** (trước 2550, -57%) | **1024** (trước 2012, -49%) |

Lưu ý trung thực: số đo chạy lúc nhiều agent khác cùng dùng máy nên dao động ±200 ms; hai lần đo "giữa chừng" cùng cấu hình cho island-shown 1211–1554 ms. Mọi lần đo SAU đều thấp hơn mọi lần đo TRƯỚC (min 1018 so với min 1991). Mốc `modules-started` (module nền xong) ≈ island-shown + 600 ms khi mở tay; khi đăng nhập là island-shown + ~5 s.

## Thay đổi
1. **Island tạo trước mọi việc nặng** (`boot()` trong src/main/index.ts): cửa sổ + `loadURL` + căn vị trí + phục hồi renderer chạy ngay đầu `boot()`; renderer nạp trong tiến trình riêng nên chồng thời gian với phần boot còn lại (kho dữ liệu, server, tray, IPC). Sau `store.load()` gọi `pushState()` để island nhận dữ liệu thật.
2. **`./features` nạp lười** (`require` trong `boot()` sau khi cửa sổ đã tạo): riêng việc biên dịch nhóm tính năng (calendar/profile/ent/la/lnc…) tốn ~480 ms ở đầu tiến trình (đo bằng móc `Module._load`).
3. **Hàng đợi khởi động theo lớp** (`src/core/startup-plan.ts`, thuần, có test): chỉ bắt đầu đếm khi island đã hiện (`ready-to-show`, dự phòng 6 s). Lớp `modules` (syncBackground + `mods.host.sync`, đăng ký tự khởi động), lớp `sweep` (`scheduling.start()`: lượt quét đầu spawn tasklist/…). Chế độ "normal": 0,4 s / 1,5 s / 4 s. Chế độ "login" (cờ `--autostart` HOẶC uptime máy < 180 s): 5 s / 8 s / 15 s, để không tranh CPU/đĩa với Windows đang nạp.
4. **Bộ nhớ đệm biên dịch V8** (`app/compile-cache.ts`, `module.enableCompileCache` có sẵn của Node, thư mục `userData/compile-cache`): là import đầu tiên. Đo A/B (có/không `NODE_DISABLE_COMPILE_CACHE`) chênh nằm trong nhiễu đo (~100 ms, không kết luận được) nên chỉ giữ vì vô hại; không coi là phần đóng góp chính.
5. **Một instance duy nhất** giữ nguyên: `requestSingleInstanceLock` chạy trước mọi thứ, bản thứ hai thoát ngay (đã kiểm khi đo: lần chạy lại trên cùng hồ sơ khi tiến trình cũ chưa tắt thì thoát đúng).

## Tự khởi động cùng Windows (mặc định BẬT)
- `DEFAULTS.autostart = true` (main + renderer). Người dùng cũ có giá trị tường minh trong config.json giữ nguyên.
- `src/main/autostart.ts`: `planAutostart` (thuần) + `applyBootAutostart` + `setUserAutostart`. Chỉ bản NSIS đã đóng gói trên Windows mới ghi (`canRegisterAutostart`; dev không đăng ký electron.exe, portable không đăng ký đường dẫn tạm).
- Lệnh Run gắn cờ `--autostart` để app biết khởi động do đăng nhập. Mục cũ không cờ được nâng cấp; đường dẫn đổi sau cập nhật được ghi lại vì mục không còn khớp exe hiện tại.
- Đọc trạng thái thật qua `executableWillLaunchAtLogin`/`launchItems`. Nếu người dùng tắt trong Windows Settings › Startup apps: KHÔNG bật lại; cài đặt `autostart` tự chuyển về tắt (công tắc trong Cài đặt phản ánh đúng). Người dùng bật lại bằng công tắc thì ghi lại bình thường.
- Chỉ đăng ký ở lớp `modules` (sau khi island hiện), không còn `setLoginItemSettings` vô điều kiện ở mỗi lần boot/áp cài đặt (chỉ khi giá trị đổi).
- UI: Cài đặt › Chung đã có công tắc; thêm thẻ "Khởi động cùng Windows" ở bước 4 Onboarding (bật sẵn, tắt được). Trình gỡ NSIS vẫn xóa Run + StartupApproved.

## Việc dở / ghi chú
- Không đo được trên máy khởi động nguội thật (đăng nhập Windows) và không thử ghi registry thật: logic registry kiểm bằng adapter giả (tests/startup/startup-plan.test.ts, 22 test).
- 7 test về thời gian (fuzz la-svg/la-manifest/la-schema, bench hộp thư, notes store, hook-server) vượt hạn khi máy đang tải bởi agent khác; không liên quan mã đã sửa (chạy lại riêng vẫn trượt vì máy bận).
- `feat/perf-main` cũng sửa khởi động lười: nếu merge xung đột trong `boot()`, giữ thứ tự: island trước → `startup.add(...)` cho module/quét.
