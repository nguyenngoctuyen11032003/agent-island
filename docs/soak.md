# Soak (kiểm tra độ bền dưới tải kéo dài)

`scripts/soak.mjs` chạy **app thật** (bản `dist/` của chính thư mục này, cô lập hoàn toàn: dữ liệu/hồ sơ/cổng ngẫu nhiên trong thư mục tạm) dưới tải mô phỏng đi qua **máy chủ hook thật**, lấy mẫu cả cây tiến trình theo chu kỳ, rồi so **nửa đầu với nửa cuối** (sau thời gian khởi động ổn định) và kết luận theo ngưỡng **10%**.

## Chạy

```bash
npm run build                         # cần dist/
npm run soak -- --minutes 25          # bản ngắn (đã chạy thật, xem dưới)
npm run soak -- --hours 72            # ⚠️ CẦN NGƯỜI DÙNG CHẠY — agent KHÔNG chạy 72 giờ
```

Tùy chọn: `--warm-min` (khởi động bỏ qua; mặc định min(40% tổng, 30 phút, max(3 phút, 10%))), `--interval 15` (giây/mẫu), `--rate 3` (sự kiện/giây), `--sessions 6`, `--perm-every 20` (giây, hỏi quyền rồi quyết định qua IPC), `--settings-every 4` (phút, mở/đóng cửa sổ Cài đặt), `--hook-every 150` (cứ N sự kiện chạy `hook/hook.js` THẬT), `--churn 40` (số lượt/phiên ảo trước khi thay phiên), `--idle-tail 2` (phút đo rảnh sau tải, không tính vào drift), `--seed`, `--out <json>`, `--no-keepawake`. Mã thoát: 0 đạt, 1 drift/sức khỏe hỏng, 2 lỗi hạ tầng.

Với 72 giờ nên thêm `--out docs/soak-72h.json`; mẫu mỗi 15 s ⇒ ~17 000 mẫu, nhẹ. Máy phải cắm điện (script giữ máy thức bằng `SetThreadExecutionState` trong tiến trình con của chính nó, không đổi cấu hình nguồn).

## Phương pháp

- **Tải**: sự kiện hook theo định dạng thật (`{v:1, agent, ts, claudePid, ppid, env, payload}` + header `x-agent-island-token`) gửi qua `http.request` tới cổng hook của app; 6 phiên ảo chạy vòng prompt → công cụ → hoàn tất (kịch bản `turnScript`, tất định theo `--seed`); yêu cầu quyền định kỳ (quyết định allow/deny qua IPC); 1/150 sự kiện chạy qua tiến trình `hook/hook.js` thật; định kỳ mở/đóng Cài đặt.
- **Mẫu** (`scripts/e2e/lib/sample-tree.ps1`): từng tiến trình của cây (Electron + PowerShell/conhost con): private working set (`WorkingSetPrivate`), private bytes (commit), handle, số tiến trình, CPU (cộng **theo từng PID**: PID mới tính đủ, PID chết mất khoảng cuối, âm → 0).
- **Drift**: bỏ giai đoạn khởi động; chia các mẫu còn lại thành hai nửa; drift = (nửa cuối − nửa đầu)/nửa đầu. **Chỉ báo hỏng khi > 10% VÀ vượt sàn nhiễu tuyệt đối** (RAM riêng 8 MB, commit 8 MB, handle 25, tiến trình 0,5, CPU 0,3 %, trễ 20 ms) để tránh báo bừa ở giá trị nhỏ. Độ trễ gửi sự kiện (p50/p95/p99) so riêng.
- Kiểm tra sức khỏe cuối: app còn sống, IPC trả lời, máy chủ hook trả lời, 0 ngoại lệ JS trong island, thoát êm (CDP `Browser.close`), 0 tiến trình mồ côi, 0 lỗi mạng.
- Phát hiện **khựng** (khoảng giữa hai mẫu > max(4×chu kỳ, 60 s): máy ngủ/treo) → ghi cảnh báo và vào JSON (`gaps`).

## Kết quả đã chạy thật (máy: i5-11400H, 12 lõi, 16 GB, Windows 11 10.0.26300; Electron 45.7.0; hồ sơ mặc định; hạt 20261218)

Cả hai lần: `--minutes 25` (gồm 3 phút khởi động ổn định, bỏ khỏi so sánh) + đoạn rảnh 2 phút; 4 502 sự kiện gửi (4 471 ok, **0 bị từ chối, 0 lỗi mạng**), 31 lần hook.js thật (0 lỗi), 69/69 yêu cầu quyền đã quyết, Cài đặt mở/đóng 6/6, 0 ngoại lệ JS, thoát êm mã 0, 0 tiến trình mồ côi. Độ trễ gửi sự kiện p50 2 ms, p95 6–8 ms, p99 10–33 ms (không drift).

### Lần 1 — 05:19–05:48 UTC (2026-12-18): phần tải **ĐẠT**, kiểm tra cuối hỏng vì máy ngủ

| Chỉ số (nửa đầu → nửa cuối, 43 mẫu mỗi nửa) | đầu | cuối | % | kết luận |
|---|---|---|---|---|
| RAM riêng (private working set, MB) | 222,1 | 181,8 | −18,1 | đạt |
| Commit (private bytes, MB) | 439,8 | 452,9 | +3,0 | đạt |
| Handle | 4 207,8 | 3 891,1 | −7,5 | đạt |
| Số tiến trình | 10,3 | 9,0 | −12,8 | đạt |
| CPU (% một lõi) | 30,3 | 19,4 | −36,0 | đạt |

Đoạn rảnh cuối (3 mẫu): RAM riêng ~136 MB, handle ~3 870, 9 tiến trình, CPU 4,7 % (cuối tải 22 %).
**Vì sao script báo "KHÔNG ĐẠT"**: lúc 12:48:35 (giờ máy) Windows **vào chế độ ngủ** giữa đoạn rảnh cuối (Kernel-Power 42/107; đồng hồ nhảy 05:48:36 → 06:05:27 UTC). Sau khi thức, app chưa kịp trả lời IPC nên "kiểm tra sức khỏe cuối" hỏng. Số liệu phần tải **không** bị ảnh hưởng (kết thúc trước lúc ngủ), nhưng lần chạy này không được tính là một kết luận ĐẠT trọn vẹn. Đã sửa script: giữ máy thức, phát hiện khựng, thử lại IPC 3 lần, và các vòng ngủ dài thức được ngay khi hết giờ (trước đó vòng Cài đặt có thể kéo dài thêm ≤ 4 phút).
Chồng lấn: trong ~10 phút đầu có các lần chạy Electron khác của chính tôi (kịch bản E2E s6/s7/s8) và các tác tử khác trên máy; vẫn trong biên.

### Lần 2 — 06:19–06:47 UTC (26,8 phút thực, 108 mẫu; khởi động bỏ 13; máy yên, giữ thức): **KHÔNG ĐẠT** (2/5 chỉ số drift > 10%)

| Chỉ số | đầu | cuối | chênh % | kết luận |
|---|---|---|---|---|
| RAM riêng (MB) | 347,95 | 320,94 | −7,8 | đạt |
| **Commit (MB)** | 555,51 | 648,71 | **+16,8** | **DRIFT** |
| **Handle** | 4 939,6 | 5 651,9 | **+14,4** | **DRIFT** |
| Số tiến trình | 12,09 | 13,14 | +8,7 | đạt |
| CPU (% một lõi) | 73,9 | 62,1 | −15,9 | đạt |

Rảnh cuối (7 mẫu): RAM riêng 241 MB, handle 6 157, 14 tiến trình, **CPU vẫn 57 % một lõi** khi đã dừng tải (cuối tải 79 %).

**Phân tích (đã đối chiếu số liệu thô `docs/soak-result.json`, không chỉ kết luận máy)**:
- Số tiến trình bước thang 11 → 13 → 14 (kèm commit 529 → 635 → 647 MB và handle 4 731 → 5 473 → 6 169), tương quan handle–tiến trình r = 0,79. Phân rã cuối: `powershell.exe×4` (68 MB) so với `×2` lúc đầu; lần 1 chỉ có `×2` suốt thời gian. Tức drift đi theo **số tiến trình PowerShell phụ** mà app dựng (các script `profile-foreground.ps1`, `media.ps1` và một script khác), không thấy tăng tương ứng ở main/renderer (RAM riêng còn giảm 7,8 %).
- Hai lần chạy cùng tải nhưng lần 1 không có bước thang này ⇒ **chưa kết luận được là rò rỉ**; có thể là phụ trợ khởi động lại không đúng lúc dưới tải nặng. Cần chạy dài hơn (72 giờ) để phân biệt nhịp dao động với tăng đơn điệu. Ghi vào NOTES làm nợ điều tra (vùng sản phẩm, không thuộc vùng qa-e2e).
- CPU trung bình 60–70 % một lõi dưới tải 3 sự kiện/giây là **cao** (ngân sách idle ≤ 0,3 %; rảnh cuối vẫn 57 %). Bộ lấy mẫu (PowerShell + WMI) là tiến trình con của script, **không** thuộc cây app, nên đây là CPU của app cùng các PowerShell phụ của nó. Cần người phụ trách hiệu năng xem.

### Quan sát thêm (lần chạy thử thiết kế)
Một lần chạy thử bỏ giữa chừng (~7 phút) với mỗi phiên ảo bị thay sau 12 lượt cho thấy: **phiên đã kết thúc được giữ 24 giờ** (`HISTORY_MS`) và mỗi phiên chiếm ~7,5 KB trong ảnh chụp `state:get` ⇒ ảnh chụp lớn tuyến tính theo số phiên (lần 2: 14 KB → ~460 KB sau 25 phút với 22 phiên). Với thay phiên liên tục, 72 giờ có thể thành hàng chục MB mỗi lần `state:get`. `--churn 40` giữ mức này vừa phải; ghi nhận để người phụ trách phiên cân nhắc giới hạn số phiên đã kết thúc.

## Cập nhật sau Gói perf-debt (2026-12-18)

- Soak giờ ghi **tên script PowerShell phụ** và đo **CPU theo loại tiến trình**; log mỗi phút có cột "phụ: …".
- `checkHelpers` báo lỗi nếu helper thường trú (`profile-foreground.ps1`, `media.ps1`, `smart-capture-keys.ps1`) sinh đôi hoặc có script lạ.
- Nếu thấy `focus.ps1`, `top.ps1`, `whisper-server.exe`, `tar.exe` (dấu hiệu có người/tiến trình khác chạm vào island giữa lúc đo) soak in "NHIỄU TỪ NGOÀI" và **thoát mã 2** (chạy lại), không kết luận đạt/không đạt. Nên chạy soak lúc không ai dùng máy.
- Kết luận về "2 → 4 PowerShell" của lần 2 ở trên: là helper dựng theo tương tác (`focus.ps1`, `top.ps1`) và tiến trình chạy một lần (`reg.exe`, `Get-Process`), **không phải rò rỉ**. Ba soak 14,8 phút cho 11 tiến trình phẳng, commit +1,4…+3,2 %, handle −0,2…−0,1 %; soak cuối 10,8 phút đạt cả 5 chỉ số.
- Nợ còn lại: chỉ số CPU của soak 10–15 phút dao động > 10 % (morph island + máy dùng chung); cần soak dài hơn hoặc ngưỡng theo trung vị. Chi tiết: `NOTES/perf-debt.md`.

## Việc chưa làm
- ⚠️ **72 giờ**: cần người dùng chạy `npm run soak -- --hours 72 --out docs/soak-72h.json` trên máy cắm điện.
- Chưa có lần chạy ngắn nào kết luận ĐẠT trọn vẹn (lần 1 hỏng do máy ngủ; lần 2 drift commit/handle vì số PowerShell phụ). Không hạ ngưỡng để "xanh".
