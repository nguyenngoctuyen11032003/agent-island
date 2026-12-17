# Baseline hiệu năng (trước M0)

Đo ngày 2026-12-17, commit `4804723` (main), bản build `npm run build` chạy bằng `electron .` (không phải bản cài).
Script đo: `scripts/measure-process-tree.ps1` (lấy mẫu cây tiến trình của app mỗi 2 s trong 60 s, sau 20 s khởi động).

## Máy đo

| Mục | Giá trị |
|---|---|
| Máy | Acer Nitro AN515-57, RAM 16 GB, Windows 11 Pro for Workstations 10.0.26300 |
| GPU | Intel UHD (iGPU, 144 Hz) + NVIDIA RTX 3050 Laptop (dGPU) |
| Pin | Có (đang 97%; **không đo lúc rút sạc**) |
| Node | 24.19.0 (Electron 38 dùng Node riêng) |

## Kết quả đo được

Cấu hình **B = hồ sơ thật của người dùng** (`~/.agent-island/config.json`): **tất cả module bật**, `doubleCtrl: true`, `powerSaver: auto`. Đây KHÔNG phải cấu hình mặc định (mặc định tắt calendar, controls, peeks, notifications, lyrics, updater, codex, clipboard, doubleCtrl).

| Chỉ số | Mục tiêu (Prompt mục 3.3) | Đo được (B) | Đạt? |
|---|---|---|---|
| Tổng working set cây tiến trình (trung bình / đỉnh trong 60 s) | ≤ 150 MB | **818 MB / 830 MB** | ❌ |
| Số tiến trình | ≤ 4 thường trú, không PowerShell | **14** (4 Electron + 5 PowerShell + 5 conhost) | ❌ |
| CPU, % của MỘT lõi, trung bình 60 s | ≤ 0,3% | **8,56%** | ❌ |


Cấu hình **A = mặc định sạch** (`AGENT_ISLAND_HOME` + `--user-data-dir` riêng, nên không đụng dữ liệu thật; chạy trên bản đã tách `index.ts`, hành vi không đổi so với main):

| Chỉ số | Mục tiêu | Đo được (A) | Đạt? |
|---|---|---|---|
| Working set cây tiến trình (trung bình / đỉnh 60 s) | ≤ 150 MB | **696 MB / 699 MB** | ❌ |
| Số tiến trình | ≤ 4 thường trú | **11** (5 Electron + 3 PowerShell + 3 conhost) | ❌ |
| CPU, % của MỘT lõi | ≤ 0,3% | **3,66%** | ❌ |

Phân rã (A): main 120,1 MB · gpu 93,1 · utility 49,7 · renderer ×2 176,4 · **PowerShell ×3 238,4** · conhost ×3 21,6.
Lưu ý: A có **2 renderer** vì lần chạy đầu của hồ sơ mới tự mở cửa sổ hướng dẫn làm quen (Cài đặt), nên con số cao hơn trạng thái dùng thường ngày; bản chạy trong lúc bản cài của người dùng cũng đang chạy (cùng máy, tranh CPU). Ngay cả khi mặc định, 3 PowerShell thường trú (hệ thống, media, focus/pin) đã ≈ 260 MB.

Phân rã RAM (B, mẫu cuối):

| Loại | Số | MB |
|---|---|---|
| main | 1 | 121,6 |
| renderer | 1 | 159,9 |
| gpu-process | 1 | 79,6 |
| utility (network) | 1 | 49,8 |
| **powershell.exe** | **5** | **381,1** |
| conhost.exe | 5 | 36,0 |

**Kết luận đã có bằng chứng:** hơn một nửa RAM (417 / 818 MB) là 5 PowerShell thường trú cùng conhost của chúng. Nhận định trong Prompt mục 1.1 ("PowerShell thường trú là nguyên nhân chính") **đúng** với cấu hình bật hết module.

Một lần chạy ngắn hơn (6 s, cùng cấu hình B) cho 782 MB, 14 tiến trình, 2,17% CPU: khớp bậc độ lớn, không dùng làm số chính.

## Giới hạn của phép đo (phải đọc)

1. **Working set, không phải private working set.** `WorkingSetSize` của từng tiến trình Electron tính cả trang chia sẻ (DLL, mã Chromium), nên tổng **đếm trùng** và cao hơn RAM thật. Con số tuyệt đối bị thổi phồng; xu hướng trước/sau vẫn so sánh được nếu cùng một phương pháp. Mục tiêu 150 MB của Prompt định nghĩa bằng private working set: **chưa đo đúng định nghĩa đó**. Việc của PR hạ tầng perf: dùng `app.getAppMetrics()` (`memory.privateBytes`) bên trong app.
2. **Cấu hình mặc định sạch (A) đã đo sau khi thêm `AGENT_ISLAND_HOME`** (mục trên). Cách thử ban đầu bằng `USERPROFILE` làm Electron thoát im lặng, không rõ nguyên nhân, đã bỏ.
3. "Idle" ở đây là nền thật của người dùng (đang mở các app khác), không phải môi trường cô lập: CPU 8,56% gồm cả công việc thật của các module (Peeks đọc 150 ms/lần, thông báo 1,5 s/lần, hệ thống, key-tap).
4. **Không đo được trên máy này (cần việc thủ công hoặc hạ tầng chưa có):**
   - số lần đánh thức CPU mỗi giây (cần Windows Performance Recorder hoặc ETW);
   - khung hình đúng hạn 60/120/144 Hz và độ trễ hover (cần đo trong renderer, thuộc PR perf);
   - thời gian khởi động tới khi island hiện: script có đo nhưng không bắt được tín hiệu (`readySeconds = null`), nên **chưa đo**;
   - mức hao pin mỗi giờ (cần rút sạc nhiều giờ và `powercfg /batteryreport`);
   - soak 72 giờ;
   - đa màn hình / DPI khác nhau (máy chỉ có một màn hình tích hợp).
5. Dung lượng bộ cài: `release/Agent-Island-Setup-0.1.0.exe` = **99,8 MB** (Prompt ghi "khoảng 104 MB"; mục tiêu ≤ 85 MB ❌). Đây là bản dựng cũ có sẵn trong `release/`, chưa dựng lại ở commit hiện tại.

## Kiểm tra chất lượng nền

| Lệnh | Kết quả |
|---|---|
| `npm run typecheck` | ✅ sạch |
| `npx vitest run` (từ `D:\...`) | ✅ 110 file, 1228 test pass, 3 skipped |
| `npm run build` | ✅ |

## Việc cần làm lại sau M0

Chạy lại cùng script trên cùng máy, cùng cấu hình B, rồi điền cột "Sau" trong `NOTES/report-M0.md`. So sánh chỉ có giá trị khi dùng cùng phương pháp (working set) hoặc khi đã chuyển cả hai sang private bytes.
