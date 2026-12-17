# Báo cáo M0 (Nền)

Toàn bộ M0 đã vào `main` qua PR #75–#83. CI trên GitHub không chạy được từ #81 (lỗi thanh toán của tài khoản, không phải lỗi mã); kiểm tra dựa trên chạy local (typecheck sạch, 125 file, 1810 test pass).
Máy đo: Acer Nitro AN515-57, Windows 11, một màn hình, có pin (không đo lúc rút sạc). Chi tiết số đo gốc: `NOTES/perf-baseline.md`.

## Đã làm (≤ 8 gạch)

1. Đo baseline và viết kế hoạch (`perf-baseline.md`, `improvement-plan.md`); kiểm các giả định của Prompt mục 1.3 bằng mã.
2. Tách `src/main/index.ts` từ 800 xuống 209 dòng, 13 file mới ở `src/main/app/`, không đổi hành vi (`NOTES/split-index.md`).
3. Máy trạng thái hiển thị thuần `src/core/island-state.ts` (57 test, kiểm bất biến). **Chưa nối vào app.**
4. Bộ lập lịch thuần `src/core/scheduler.ts` (gộp đánh thức, eco, paused/resume, đổi giờ; 40 test).
5. Hạ tầng đo: `AGENT_ISLAND_HOME`, `npm run perf` (private bytes qua `app.getAppMetrics()`, so với ngân sách, `--enforce`), `src/core/perf-summary.ts`.
6. Nối Scheduler vào app: quét phiên 20 s, hết hạn DND 30 s, quét Codex 30 s chạy trên một bộ lập lịch; máy ngủ thì dừng, dậy thì chạy bù một lần; tiết kiệm pin thì quét thưa (`app/schedule.ts`).
7. Thay vòng `setInterval` 120 ms dò con trỏ bằng dò theo nhu cầu: chỉ chạy khi chuột trên island hoặc island đang bung (`app/pointer-watch.ts`, kênh mới `island:inside`).
8. `OWNERSHIP.md` cập nhật ở nhánh riêng `docs/ownership-m0-m1`: ai giữ file nào trong lượt này.

## Số đo trước và sau

Cùng máy, cùng `npm run perf` (hồ sơ sạch, chỉ tiến trình Electron, **private bytes**, khởi động 30 s rồi lấy mẫu). "Trước" = commit `aa56641` dựng trong worktree riêng, "Sau" = `e0c1f6e`. Mỗi bên đo ba lần.

| Chỉ số | Ngân sách | Trước (3 lần) | Sau (3 lần) | Nhận xét |
|---|---|---|---|---|
| RAM private, Electron | ≤ 150 MB | 169,2 / 173,3 / 171,2 | 164,2 / 167,6 / 169,4 | Chênh nhỏ, cùng bậc. **Không đạt.** |
| CPU một lõi, trung bình | ≤ 0,3 % | 0,31 / 0,39 / 0,50 | 0,43 / 0,37 / 0,30 | **Không phân biệt được** với nhiễu đo (khoảng 0,3–0,5 cả hai bên). |
| Tiến trình Electron | ≤ 4 | 4 | 4 | Đạt (chưa tính PowerShell, đo riêng). |
| Đánh thức/giây | ≤ 2 | 0,00 | 0,00 | **Không dùng làm bằng chứng**: Windows có thể không cung cấp số này cho `getAppMetrics`. |

**Nói thẳng:** các thay đổi ở M0-5 không cho thấy cải thiện đo được ở trạng thái nhàn rỗi trên hồ sơ sạch. Lý do hợp lý nhưng chưa chứng minh: lúc đó chuột không ở trên island nên vòng 120 ms cũ vốn rẻ. Lợi ích kỳ vọng (không còn 8 lần đánh thức/giây khi nhàn rỗi, và máy ngủ không chạy bù ồ ạt) cần Windows Performance Recorder hoặc đo pin nhiều giờ mới xác nhận được.

Đo cũ bằng working set (cây tiến trình, gồm PowerShell), cấu hình thật của người dùng: 818 MB, 14 tiến trình, CPU 8,56 %. **Chưa đo lại** cấu hình này sau M0, vì lần đo cần thoát bản cài của người dùng (xem "Việc cần bạn làm").

## Bảng trạng thái

| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| Tách `index.ts`, không đổi hành vi | ✅ | typecheck sạch; 110 file/1228 test như trước tách; số kênh IPC trước/sau giống nhau; app chạy cô lập, danh sách file sinh ra giống `main` |
| Máy trạng thái island (thuần) | ✅ phần thuần | 57 test, kiểm bất biến |
| Máy trạng thái island nối vào `App.tsx` | ⚠️ chưa nối | cần thử chuột thật (hover, rời nhanh, đa màn hình). Hover hiện vẫn là logic cũ trong `App.tsx` |
| Scheduler (thuần) | ✅ | 40 test với `FakeClock` |
| Scheduler nối vào main (PR #83) | ✅ chạy thử | 8 test `app-schedule` (đồng hồ giả, `powerMonitor` giả) + app khởi động thật trong `npm run perf`. Suspend/resume thật trên máy ⚠️ chưa thử |
| Dò con trỏ theo nhu cầu (PR #83) | ✅ đường nối, ⚠️ chuột thật | 8 test `pointer-watch`. Trên app thật (cô lập, đọc renderer qua CDP): IPC `island:inside`/`island:expanded` bật/tắt đúng timer, mỗi nhịp đọc đúng con trỏ và khung cửa sổ; nhàn rỗi gửi 0 lần `pointer-out` (bản cũ gửi 3). **Chưa chứng minh bằng chuột giả lập** vì chuột thật của bạn đang hoạt động trên máy gây nhiễu (số `mousemove` nhảy 4 → 288) |
| `AGENT_ISLAND_HOME`, `npm run perf` | ✅ | chạy thật nhiều lần, ghi JSON, so ngân sách |
| Toàn bộ kiểm tra tại đầu nhánh | ✅ | typecheck sạch; **125 file, 1810 test pass, 3 skipped**; `npm run build` xong |
| RAM ≤ 150 MB | ❌ | Electron riêng đã ~165–170 MB; cộng 3–5 PowerShell thường trú thì cả cây 700–820 MB (working set, bị đếm trùng) |
| ≤ 4 tiến trình, không PowerShell thường trú | ❌ | 5 PowerShell ≈ 380 MB ở cấu hình bật hết module. Cần helper native (Rust/C#), ngoài phạm vi lượt này |
| CPU nền ≤ 0,3 % | ❌ | 0,30–0,50 % trên hồ sơ sạch; 8,56 % ở cấu hình thật (gồm việc của các module) |
| Khung hình 60/120/144 Hz, độ trễ hover | ❌ chưa đo | cần đo trong renderer |
| Thời gian khởi động | ❌ chưa đo | `readySeconds = null` |
| Hao pin, soak 72 giờ | ❌ chưa đo | cần rút sạc nhiều giờ |
| Đa màn hình, DPI | ⚠️ | máy chỉ có một màn hình |
| CI: job perf không chặn | ❌ chưa thêm | CI hiện có typecheck/test/build |
| CI ma trận Node 22/24 | ⚠️ chờ bạn quyết | xem `inbox-design.md` (bỏ Node 20) |
| Bộ cài ≤ 85 MB | ❌ chưa dựng lại | bản cũ có sẵn: 99,8 MB |
| Trang "Sức khỏe và hiệu năng" | ❌ chưa làm | chỉ có phần dữ liệu (`npm run perf`) |

## Giới hạn nền tảng

- Windows không đưa số đánh thức CPU thật vào `getAppMetrics`: đo 0,00 không có nghĩa là không có.
- Working set đếm trùng trang chia sẻ; chỉ dùng để so xu hướng. Số có nghĩa cho ngân sách là private bytes (`npm run perf`), nhưng nó chỉ gồm tiến trình Electron, không gồm PowerShell.
- `app.disableHardwareAcceleration()` đang bật, nên mọi hoạt ảnh trong suốt vẽ bằng CPU; đây là lựa chọn đánh đổi sẵn có, lượt này không đổi.

## Rủi ro

1. Nối `pointer-watch`: nếu renderer không báo `island:inside` hoặc `island:expanded` (ví dụ lỗi renderer), island có thể kẹt ở trạng thái bung như lỗi cũ mà vòng 120 ms từng che. Máy trạng thái có watchdog nhưng chưa nối. Cần thử tay trước khi phát hành.
2. Mục tiêu RAM ≤ 150 MB không thể đạt khi chưa bỏ PowerShell thường trú. Đã nói từ kế hoạch.
3. Chưa kiểm thử trên máy thật Windows 10 (chỉ Windows 11).

## Việc cần bạn làm

1. Thoát bản Agent Island đã cài, chạy bản build từ nhánh này với cấu hình thật, rồi: rê chuột vào island, bung, rời chuột thật nhanh (cả khi cửa sổ khác đang focus). Island phải thu lại. Báo tôi nếu kẹt bung.
2. Cho máy ngủ rồi dậy khi app đang chạy, xem island có bình thường và danh sách phiên được làm mới sau vài giây.
3. Chạy `powershell -File scripts/measure-process-tree.ps1` (khi bản cài đã thoát) để có số "Sau" cho cấu hình thật, cùng phương pháp với "Trước" (818 MB / 8,56 %).
4. Nếu có màn hình thứ hai hoặc DPI khác: kéo island sang đó, rê chuột và rời.
5. Quyết định ma trận CI (Node 22 và 24, bỏ 20) và có thêm job `npm run perf` không chặn hay không.
6. Quyết định có làm helper native thay PowerShell (đề xuất "M0b") để giảm RAM thật hay không.

## Gói tiếp theo

Sau khi bạn chạy prompt rà soát (mục 21): nối máy trạng thái island vào `App.tsx` (cần bạn thử chuột thật), rồi M0b helper native nếu bạn đồng ý. M2 (hộp thư) chỉ bắt đầu sau rà soát; thiết kế sẵn ở `NOTES/inbox-design.md`.
