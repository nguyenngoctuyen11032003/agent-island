# Ma trận kiểm trên máy thật (Prompt 15.3)

Mỗi dòng là một điều kiện thật mà test tự động không thay được. Cột **KQ**: ✅ đã chạy thật và đạt (có bằng chứng) · ⚠️ chưa thử trên máy thật (nêu lý do, kèm bài thử ở [`docs/qa-manual.md`](qa-manual.md)) · ❌ không đạt hoặc chưa làm (nêu lý do và kế hoạch/lý do chấp nhận).
**Quy tắc:** chỉ ghi ✅ khi đã chạy thật và thấy kết quả đúng; không có ô trống; ⚠️ luôn có lý do; thử xong thì sửa dòng và dán kết quả vào bài thử tương ứng.

Cập nhật lần cuối: 2026-12-18 · bản `0.1.0` (Electron 45.7.0), nhánh `feat/qa-ci` trên main `6229b91`.

## Máy duy nhất đã thử (máy dev của chủ dự án)

Số liệu đo ngày 2026-12-18 bằng các lệnh chỉ đọc (`Get-CimInstance`, `powercfg /a`, `System.Windows.Forms.Screen`):

| Mục | Giá trị đo được |
| --- | --- |
| Máy | Acer Nitro AN515-57, RAM 15,8 GB, CPU Intel Core i5-11400H (12 luồng), ổ NVMe SSD (không phải HDD) |
| Hệ điều hành | Windows 11 Pro for Workstations, `10.0.26300` (64-bit x64). Số build này mới hơn 24H2 (`26100`) và 25H2 (`26200`): bản thử/Insider, không phải bản phát hành chính thức. |
| Màn hình | MỘT màn hình: 1920×1080 vật lý, 1536×864 điểm logic (DPI 125%), iGPU Intel UHD 144 Hz (card NVIDIA RTX 3050 Laptop có trong máy, không nối màn hình) |
| Nguồn | Có pin, lúc đo đang cắm sạc (100%) |
| Trạng thái ngủ | Chỉ có Standby (S3); **không có Modern Standby (S0)**, ngủ đông chưa bật. |
| Phần mềm | Electron 45.7.0, Node 24.19.0, Claude Code 2.1.348, codex-cli 0.166.0 (E2E 2026-12-16) |

Hệ quả: mọi dòng cần **máy/màn hình/phần mềm khác** máy này đều ⚠️ cho tới khi có người thử.

**Người thử** dùng trong bảng: `AI` = Claude chạy trên máy dev ở trên (không phải người dùng cuối); `chưa có` = chưa ai thử, cần người có đúng điều kiện đó.

## 1. Hệ điều hành

| ID | Điều kiện | KQ | Ngày | Phiên bản | Người thử | Bằng chứng hoặc lý do | Bài thử |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OS-1 | Windows 10 22H2 | ⚠️ | chưa thử | 0.1.0 | chưa có | Không có máy/VM Windows 10. README nói "Windows 10/11 (đã kiểm chứng trên Windows 11)": phần Windows 10 là mục tiêu, **chưa kiểm chứng**. Rủi ro riêng của Win10: không có Mica/Acrylic như Win11, API Wi-Fi/Bluetooth/thông báo, tên font Segoe UI Variable. | A1 |
| OS-2 | Windows 11 23H2 | ⚠️ | chưa thử | 0.1.0 | chưa có | Không có máy hay máy ảo Windows 11 23H2 để thử; chưa có bản ghi thử trên bản này. Rủi ro riêng: ít (cùng họ với 24H2), nhưng không thể coi là đã kiểm chứng. | A2 |
| OS-3 | Windows 11 24H2/25H2 bản phát hành | ⚠️ | chưa thử | 0.1.0 | chưa có | Máy dev chạy build `26300` (mới hơn, bản thử), cùng họ nhưng không thay thế bản phát hành chính thức. | A3 |
| OS-4 | Windows 11 build `10.0.26300` (máy dev) | ✅ | 2026-12-18 | 0.1.0 · Electron 45.7.0 | AI | `NOTES/electron-45.md`: typecheck + build sạch; E2E cô lập thật M10 27/27, M9 46/46, M8 43/43; hồi quy hình ảnh 124/124 đạt; bản đóng gói `electron-builder --dir` fuse đúng, bộ thử cô lập 9/10 (mục còn lại trả 403 thay vì 401, vẫn là từ chối đúng thiết kế). `NOTES/audit-e2e.md`: duyệt luồng người dùng chính (trên Electron 38.8.6, cùng máy). Lưu ý: **chưa** thử bản cài NSIS với Electron 45 (`NOTES/electron-45.md`, "Việc còn tồn" 2). | A4 |
| OS-5 | Windows trên ARM64 (Snapdragon X) | ❌ | chưa thử | 0.1.0 | chưa có | Hai lý do: (1) không có máy ARM64; (2) **chưa có bản dựng ARM64**: `electron-builder.yml` chỉ khai `win: target: nsis` nên ra x64 theo máy dựng. Prompt 3.1 mục 9 muốn x64 và ARM64. Kế hoạch: thêm `arch: [x64, arm64]` cho NSIS (cần đổi `electron-builder.yml` và CI, việc của người tích hợp), thử trên máy/VM ARM64; `node:sqlite` và helper native cũng phải kiểm trên ARM64 (`NOTES/inbox-design.md`). Chưa chấp nhận bỏ: mục tiêu ghi trong Prompt. | A5 |

## 2. Màn hình

| ID | Điều kiện | KQ | Ngày | Phiên bản | Người thử | Bằng chứng hoặc lý do | Bài thử |
| --- | --- | --- | --- | --- | --- | --- | --- |
| DP-1 | Một màn hình | ✅ | 2026-12-18 | 0.1.0 · Electron 45.7.0 | AI | Mọi E2E/hồi quy hình ảnh ở trên chạy trên đúng một màn (1536×864 logic). `NOTES/audit-e2e.md` mục 2: hover mở/đóng, chuyển tab, phím tắt, ghim. Lưu ý đã ghi ở đó: ⚠️ mở island lần đầu sau khi khởi động không ổn định hai lần đầu (không tái hiện sau đó). | B1 |
| DP-2 | Hai màn hình khác DPI (125% và 150%/200%) | ⚠️ | chưa thử | 0.1.0 | chưa có | Máy dev chỉ có một màn. `NOTES/placement.md`: logic chọn màn/đặt lại vị trí có 300 bố cục ngẫu nhiên + màn giả, nhưng "chưa đo trên máy 2 màn khác DPI thật; hành vi Windows co giãn khi kéo qua màn khác tỷ lệ chỉ mô phỏng". | B2 |
| DP-3 | Cắm/rút màn hình nóng, đổi độ phân giải khi đang chạy | ⚠️ | chưa thử | 0.1.0 | chưa có | `display-added/removed/metrics-changed` có controller và test với `screen` giả (`NOTES/placement.md`); chưa cắm/rút thật. | B3 |
| DP-4 | Độ phân giải 1366×768 | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có màn/độ phân giải này. Mô phỏng một phần: ảnh hồi quy chụp ở DPR 1 và 2 bằng CDP (không phải đổi độ phân giải hệ điều hành). | B4 |
| DP-5 | 1920×1080 ở DPI 125% (màn của máy dev) | ✅ | 2026-12-18 | 0.1.0 · Electron 45.7.0 | AI | Màn dev đúng cấu hình này (đo bằng `Screen.AllScreens`: 1536×864 logic). 124/124 ảnh hồi quy đạt (`NOTES/electron-45.md`); đã xem bằng mắt island bung ra và Cài đặt. | B4 |
| DP-6 | 4K (3840×2160) | ⚠️ | chưa thử | 0.1.0 | chưa có | Không có màn 4K. Ảnh chuẩn DPR 2 (mô phỏng bằng CDP) cho thấy bố cục không vỡ ở mật độ gấp đôi, nhưng không phải 4K thật. | B4 |
| DP-7 | Tần số quét 60 Hz | ⚠️ | chưa thử | 0.1.0 | chưa có | `NOTES/visual-regression.md` mục 3: "chưa đo trên màn 60 Hz". Prompt 3.3 yêu cầu ≥ 99% khung đúng hạn ở 60 Hz. | B5 |
| DP-8 | Tần số quét 120 Hz | ⚠️ | chưa thử | 0.1.0 | chưa có | Không có màn 120 Hz để đo; ngân sách Prompt 3.3 là ≥ 95% khung đúng hạn ở 120 Hz, chưa có số đo nào ở tần số này. | B5 |
| DP-9 | Tần số quét 144 Hz (màn của máy dev) | ⚠️ | ≤ 2026-12-18 (báo cáo không ghi ngày đo) | 0.1.0 · Electron 38 | AI | **Đã đo nhưng chưa đạt ngân sách**: `scripts/visual/frames.mjs` trên màn ~145 Hz: khung đúng hạn pha pill→bung dao động 88,6% đến 97,3% giữa các lần (ngân sách ≥ 95% ở ≥ 120 Hz), có lần không đạt; đo trên đường vẽ phần mềm của app cô lập (tắt tăng tốc phần cứng) nên chưa kết luận được về GPU thật (`NOTES/visual-regression.md` mục 3, `NOTES/report-polish.md`). Chưa đo lại trên Electron 45. Ghi ⚠️ chứ không ✅. | B5 |
| DP-10 | HDR tắt | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa ghi nhận trạng thái HDR của máy dev; nhìn bằng mắt chưa có. | B6 |
| DP-11 | HDR bật | ⚠️ | chưa thử | 0.1.0 | chưa có | Cần màn HDR bật trong Windows; nguy cơ: viên thuốc trong suốt bị ám màu/đen. | B6 |
| DP-12 | Đổi DPI hệ điều hành khi app đang chạy (100% ↔ 125% ↔ 150%) | ⚠️ | chưa thử | 0.1.0 | chưa có | `NOTES/placement.md` ghi "chưa thử đổi DPI khi đang chạy"; logic co giãn lại chỉ có test với màn giả, nên chưa biết cửa sổ có lệch sau khi Windows đổi tỷ lệ hay không. | B2 |

## 3. Nguồn điện và trạng thái máy

| ID | Điều kiện | KQ | Ngày | Phiên bản | Người thử | Bằng chứng hoặc lý do | Bài thử |
| --- | --- | --- | --- | --- | --- | --- | --- |
| PW-1 | Cắm sạc | ✅ | 2026-12-16 | 0.1.0 · Electron 38 | AI | `NOTES/e2e.md`: toàn bộ E2E thủ công chạy khi laptop cắm sạc (pin 100%); đo RAM khi bật mọi module cũng ở trạng thái này. Hôm nay máy vẫn ở trạng thái cắm sạc (đo `Win32_Battery`: Status=2, 100%). | C1 |
| PW-2 | Dùng pin (rút sạc) | ⚠️ | chưa thử | 0.1.0 | chưa có | Tiết kiệm pin Tự động (bật khi rút sạc hoặc pin < 30%) có code và test (#44) nhưng `NOTES/perf-baseline.md` ghi "không đo lúc rút sạc"; hao pin %/giờ chưa đo (Prompt 3.3: ≤ 1%/giờ nền). | C2 |
| PW-3 | Tiết kiệm pin của Windows (Battery Saver) | ⚠️ | chưa thử | 0.1.0 | chưa có | App phản ứng theo trạng thái nguồn/pin dưới 30%; phản ứng với cờ Battery Saver của Windows chưa kiểm. | C3 |
| PW-4 | Ngủ (S3) rồi dậy | ⚠️ | chưa thử | 0.1.0 | chưa có | Máy dev hỗ trợ S3 (xem bảng máy). `NOTES/calendar-core.md`: mô phỏng ngủ 5 phút đến 10 giờ cho lõi lịch ✅ nhưng "thử trên Windows thật với máy ngủ thật ❌ chưa làm", và chưa kiểm timer Node có chạy tiếp lúc ngủ không. Chưa kiểm tạo lại cửa sổ đúng vị trí, nối lại nguồn, bù tin sau khi dậy. | C4 |
| PW-5 | Modern Standby (S0) | ⚠️ | chưa thử | 0.1.0 | chưa có | Máy dev **không có** Modern Standby (`powercfg /a` chỉ liệt kê Standby S3). Cần máy khác (nhiều laptop mới). | C4 |
| PW-6 | Đóng nắp (lid) | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa thử; phụ thuộc cài đặt "khi đóng nắp" của Windows (ngủ hay không làm gì, nhất là khi nối màn ngoài). | C5 |
| PW-7 | Khóa máy / chuyển người dùng / Remote Desktop | ⚠️ | chưa thử | 0.1.0 | chưa có | Prompt 3.2: nội dung nhạy cảm ẩn khi khóa, không vẽ khi phiên không hoạt động, không làm hỏng phiên RDP. Chưa thử thật. | C6 |
| PW-8 | Pin yếu (< 30%) và chuyển trạng thái nguồn trong lúc chạy | ⚠️ | chưa thử | 0.1.0 | chưa có | Test với trạng thái nguồn giả (#44); chưa thử pin thật xuống dưới 30%. | C2 |

## 4. Ứng dụng

Hiện chưa có bằng chứng theo từng ứng dụng nào dưới đây (báo cáo cũ chỉ nêu chung "chép được thông báo thật của các app" ở README, không ghi ứng dụng nào, và `NOTES/audit-e2e.md` mục 5 thấy nguồn `windows-toast` ở trạng thái `degraded` trong môi trường cô lập). Vì vậy tất cả ⚠️ cho tới khi có người thử theo bài D.
Nhắc lại giới hạn thiết kế: chỉ đọc **thông báo của Windows** hoặc API chính thức; không đọc nội dung bên trong ứng dụng (Prompt 3.1 mục 4, 5).

| ID | Ứng dụng | KQ | Ngày | Phiên bản | Người thử | Bằng chứng hoặc lý do | Bài thử |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AP-1 | Microsoft Teams (thông báo + trạng thái họp) | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có thông báo thật từ Teams; cần đăng nhập Teams của bạn. | D1 |
| AP-2 | Zoom (cuộc họp: mic/camera đang dùng) | ⚠️ | chưa thử | 0.1.0 | chưa có | "Cuộc gọi/họp" chỉ có test bộ phân tích (README); chưa thử họp thật. | D2 |
| AP-3 | Google Meet (trình duyệt) | ⚠️ | chưa thử | 0.1.0 | chưa có | Nút "Tham gia" Meet từ lịch đã chạy thật với server lịch cục bộ (`NOTES/e2e.md` bước 6, mở link bị chặn có chủ ý); họp Meet thật chưa. | D3 |
| AP-4 | Slack | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có thông báo/phiên thật của Slack nào được ghi nhận khi chạy Agent Island; cần cài Slack và tài khoản của bạn để thử. | D4 |
| AP-5 | Discord | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa thử. Cũng là ứng dụng hay chạy cùng game: xem E-dòng game. | D5 |
| AP-6 | Telegram Desktop | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có thông báo/phiên thật của Telegram Desktop nào được ghi nhận khi chạy Agent Island; cần cài Telegram Desktop và tài khoản của bạn để thử. | D6 |
| AP-7 | Zalo | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa thử. Không dùng API không chính thức; chỉ thông báo Windows. | D7 |
| AP-8 | Outlook cổ điển | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có thông báo/phiên thật của Outlook cổ điển nào được ghi nhận khi chạy Agent Island; cần cài Outlook cổ điển và tài khoản của bạn để thử. | D8 |
| AP-9 | Outlook mới | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có thông báo/phiên thật của Outlook mới nào được ghi nhận khi chạy Agent Island; cần cài Outlook mới và tài khoản của bạn để thử. | D8 |
| AP-10 | Gmail trong Chrome | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa thử: Gmail trên Chrome đi qua thông báo web của Chrome (rồi qua thông báo Windows), chưa ghi nhận lần nào đến được island; cần bật thông báo trang web trong Chrome. | D9 |
| AP-11 | Gmail trong Edge | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa thử. Edge toàn màn hình (không phải Gmail) đã thử thật ở AP-16. | D9 |
| AP-12 | Spotify | ⚠️ | chưa thử | 0.1.0 | chưa có | `NOTES/e2e.md` bước 9: ảnh bìa và lời chạy theo nhạc chưa thử "vì máy không có bài nào đang phát". Điều khiển SMTC phát/tạm dừng/chuyển bài có ✅ trong README nhưng không ghi ứng dụng nào. | D10 |
| AP-13 | YouTube Music | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có thông báo/phiên thật của YouTube Music nào được ghi nhận khi chạy Agent Island; cần cài YouTube Music và tài khoản của bạn để thử. | D10 |
| AP-14 | VLC | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có thông báo/phiên thật của VLC nào được ghi nhận khi chạy Agent Island; cần cài VLC và tài khoản của bạn để thử. | D10 |
| AP-15 | Netflix (trình duyệt hoặc ứng dụng Store) | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa thử Netflix nào: cần kiểm SMTC/tiêu đề phiên phát và nhường chỗ khi xem toàn màn hình, có thể kèm DRM làm một số cách chụp/đọc trạng thái không dùng được. | D10 |
| AP-16 | Trình duyệt Edge ở chế độ toàn màn hình (island nhường chỗ) | ✅ | 2026-12-16 | 0.1.0 · Electron 38 | AI | `NOTES/e2e.md` bước 10: `--start-fullscreen`: island ẩn sau khoảng 1 s, đóng Edge thì hiện lại sau 0,5 s. Chưa lặp lại trên Electron 45. | D11 |

## 5. Game

Chưa thử game nào. Điều đã thử thật: thăm dò tay cầm XInput chạy được khi không có tay cầm (`NOTES/ent-game.md`), và nhường chỗ cho Edge toàn màn hình (AP-16).
Ràng buộc: **không chèn DLL, không hook DirectX/bộ nhớ game** (Prompt 3.1 mục 5), nên chống gian lận không được phép bị kích hoạt: cần thử đúng ở game có chống gian lận.

| ID | Điều kiện | KQ | Ngày | Phiên bản | Người thử | Bằng chứng hoặc lý do | Bài thử |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GM-1 | Game borderless (cửa sổ không viền) | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có game nào được thử với Agent Island chạy; chưa biết island nhường chỗ ra sao với cửa sổ borderless thật (khác Edge toàn màn hình ở AP-16). | E1 |
| GM-2 | Game Exclusive Fullscreen | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa thử. Edge toàn màn hình khác Exclusive Fullscreen của game DirectX. | E2 |
| GM-3 | Game có chống gian lận (Easy Anti-Cheat, BattlEye, Vanguard…) | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa thử. Quan trọng nhất: kiểm anti-cheat không báo, game không bị đá. | E3 |
| GM-4 | Tay cầm XInput thật | ⚠️ | chưa thử | 0.1.0 | chưa có | `NOTES/ent-game.md`: "KHÔNG có tay cầm trên máy thử nên chưa thử nút thật". | E4 |
| GM-5 | HUD GPU/CPU (`typeperf`, `nvidia-smi`) trong game thật | ⚠️ | chưa thử | 0.1.0 | chưa có | Bộ phân tích dòng đo có test; chưa thử trong game; chưa thử trên Windows tiếng Việt (tên bộ đếm) hoặc GPU AMD/Intel (`NOTES/ent-game.md`). | E1 |

## 6. Máy yếu

| ID | Điều kiện | KQ | Ngày | Phiên bản | Người thử | Bằng chứng hoặc lý do | Bài thử |
| --- | --- | --- | --- | --- | --- | --- | --- |
| WK-1 | Máy 8 GB RAM | ⚠️ | chưa thử | 0.1.0 | chưa có | Máy dev có 15,8 GB; giới hạn RAM giả lập (VM/ép bộ nhớ) không tái hiện được áp lực bộ nhớ thật nên không nhận làm bằng chứng cho máy 8 GB. | F1 |
| WK-2 | Ổ HDD | ⚠️ | chưa thử | 0.1.0 | chưa có | Máy dev dùng NVMe. Rủi ro: độ trễ `fsync` của hộp thư SQLite (`NOTES/inbox-bench.md`: "HDD / laptop cũ" chưa đo). | F1 |
| WK-3 | CPU cấp thấp (Celeron/Pentium/Atom) | ⚠️ | chưa thử | 0.1.0 | chưa có | Máy dev là Core i5-11400H (12 luồng), không phải CPU cấp thấp; cần máy Celeron/Pentium/Atom hoặc CPU thế hệ cũ để đo hover, khởi động và CPU nền. | F1 |
| WK-4 | Ngân sách RAM khi nhàn rỗi ≤ 150 MB (Prompt 3.3) trên máy dev | ❌ | 2026-12-18 | 0.1.0 · Electron 38.8.6 | AI | **Vượt ngân sách**: `perf-run` 45 s: 4 tiến trình Electron, **177,8 MB** private (> 150), CPU 0,07%, 0 lần đánh thức/giây; cây đầy đủ mặc định còn 4 PowerShell thường trú, tổng 304 MB private (`NOTES/audit-e2e.md` mục 7, lỗi E2E-01 P2). Chưa đo lại trên Electron 45. Đo lại gói perf-ram (Electron 45, `scripts/ram-ab.mjs`, 3 vòng xen kẽ, trung vị): Electron 171–177 MB private (Browser ~99, Tab ~42, GPU ~19, Utility ~12), cả cây 428–431 MB (3 PowerShell thường trú ~250 MB); cờ `--js-flags=--lite-mode` chỉ giảm RAM khi nằm trên DÒNG LỆNH của exe (Browser 100→85 MB); đặt từ mã (`v8.setFlagsFromString`/`appendSwitch`) đo gói h-ram KHÔNG giảm (Elec. 171,6–176,6 so nền 174,8) và tắt hẳn Launcher chỉ −5,6 MB, nên KHÔNG áp dụng (`NOTES/h-ram.md`, `NOTES/perf-ram.md`). Đây là nợ đã ghi (RAM > 150 MB), không chấp nhận bỏ; kế hoạch: thay PowerShell thường trú bằng helper native (Prompt 5.3). | F1 |
| WK-5 | CPU khi nhàn rỗi ≤ 0,3% một lõi (60 s) trên máy dev | ✅ | 2026-12-18 | 0.1.0 · Electron 38.8.6 | AI | `perf-run` hồ sơ sạch 45 s (ngắn hơn 60 s của Prompt): 0,07% CPU, 0 lần đánh thức/giây (`NOTES/audit-e2e.md` mục 7). Chưa đo lại trên Electron 45 và chưa đo máy yếu. | F1 |

## 7. Các mục ⚠️ cần biến thành ✅ hoặc ❌ (Prompt 15.3)

| ID | Điều kiện | KQ | Ngày | Phiên bản | Người thử | Bằng chứng hoặc lý do | Bài thử |
| --- | --- | --- | --- | --- | --- | --- | --- |
| FX-1 | **Calls** (mic/camera đang dùng → "đang họp") | ⚠️ | chưa thử | 0.1.0 | chưa có | README: "bộ phân tích đã có test; chưa thử trong cuộc gọi thật". Cần Zoom/Teams/Meet thật để thấy island đổi trạng thái và hết cuộc gọi thì trả lại. | G1 |
| FX-2 | **Voice** — chuyển giọng nói thành chữ qua mic thật | ⚠️ | chưa thử | 0.1.0 | chưa có | Đã đo bằng câu TTS làm méo: bản Chính xác + GPU đúng 5/5, và whisper.cpp chuyển chữ đúng với WAV tổng hợp (`NOTES/report-M8.md`). **Chưa thử** giọng thật qua mic, và tự tải mô hình lần đầu trên máy sạch. | G2 |
| FX-3 | **Voice** — đọc trả lời bằng Piper | ⚠️ | chưa thử | 0.1.0 | chưa có | Có trong README ⚠️ ("đọc trả lời bằng Piper"); chưa ghi một lần nghe thật. | G2 |
| FX-4 | **Peeks** — peek âm lượng khi đổi âm lượng thật | ✅ | 2026-12-16 | 0.1.0 · Electron 38 | AI | `NOTES/e2e.md` bước 8: đổi âm lượng thật của hệ thống, island hiện "Âm lượng & tắt tiếng 94%" sau 263 ms. | G3 |
| FX-5 | **Peeks** — sạc (rút/cắm), tai nghe, Caps/Num Lock bằng thao tác thật | ⚠️ | chưa thử | 0.1.0 | chưa có | `NOTES/e2e.md` bước 8: "Cần rút/cắm sạc bằng tay" (⬜). Trạng thái máy đọc đúng, thao tác thật chưa. | G3 |
| FX-6 | **Controls** — đọc âm lượng tổng và đổi 100 → 90 → 100 | ✅ | 2026-12-16 | 0.1.0 · Electron 38 | AI | `NOTES/e2e.md` bước 7: đổi thật, đọc lại đúng sau 0,5 s, trả về 100. | G4 |
| FX-7 | **Controls** — đọc Wi-Fi, Bluetooth, thiết bị phát | ✅ | 2026-12-16 | 0.1.0 · Electron 38 | AI | `NOTES/e2e.md` bước 7: đọc đúng mạng đang nối, danh sách mạng, thiết bị Bluetooth đã ghép. | G4 |
| FX-8 | **Controls** — BẬT/TẮT Wi-Fi/Bluetooth, kéo thanh âm lượng từng app | ⚠️ | chưa thử | 0.1.0 | chưa có | Cố ý không thử: tắt radio làm mất mạng của máy đang chạy (`NOTES/e2e.md`). Cần thử trên máy không phụ thuộc mạng đó. | G4 |
| FX-9 | **Controls** — gương webcam | ⚠️ | chưa thử | 0.1.0 | chưa có | README ghi ✅ (mở 640 px, lật gương, tắt camera khi rời tab) nhưng không có bản ghi E2E kèm ngày/phiên bản trong `NOTES/e2e.md`, `audit-e2e.md` hay `report-M*.md` nên ma trận này không nhận. Cần thử lại có ghi ngày. | G4 |
| FX-10 | **Updater** — kiểm tra cập nhật khi chưa có bản phát hành | ✅ | 2026-12-16 | 0.1.0 · Electron 38 | AI | `NOTES/e2e.md` bước 11: `update:check` trả `no-release`, không báo lỗi mạng. | G5 |
| FX-11 | **Updater** — tải, kiểm SHA-256 + chữ ký Ed25519, cài đè giữa hai bản thật | ⚠️ | chưa thử | 0.1.0 | chưa có | Chưa có bản phát hành thứ hai; khóa công khai `UPDATE_PUBLIC_KEY` vẫn rỗng (AI không tạo khóa thay chủ dự án). Có 152 test chữ ký/chống phát lại/hạ cấp với khóa tạm (`NOTES/report-M10.md`); cài đè và hoàn tác bằng NSIS thật chưa chạy. | G5 |
| FX-12 | **Lyrics** — LRCLIB trả lời và ghi cache khi đã đồng ý | ✅ | 2026-12-16 | 0.1.0 · Electron 38 | AI | `NOTES/e2e.md` bước 9: chưa đồng ý thì không gọi mạng (`consent`); đồng ý rồi LRCLIB thật trả 93 dòng có thời gian trong 1,6 s, ghi cache. | G6 |
| FX-13 | **Lyrics** — lời chạy theo nhạc đang phát, ảnh bìa album | ⚠️ | chưa thử | 0.1.0 | chưa có | `NOTES/e2e.md`: "máy không có bài nào đang phát". Cần phát nhạc thật (Spotify/trình duyệt). | G6 |
| FX-14 | **Khôi phục khi renderer sập** (`render-process-gone`, `unresponsive`) | ✅ | 2026-12-18 | 0.1.0 · Electron 45.7.0 | AI (E2E cô lập) | Đo thật trên app cô lập (`tests/qa/recover/e2e-renderer.mjs`, `NOTES/qa-recover.md`): `Page.crash` 10 vòng trung vị 641 ms đo ngoài (396 ms trong app); `process.kill` renderer 537 ms; bão crash lần tạo lại thứ 3 = 1401 ms (< 2 s); hàng đợi quyền giữ nguyên 20/20 vòng và hook nhận đúng trả lời; renderer treo (`unresponsive`) tạo lại sau ~1 s kể từ sự kiện (Chromium báo sự kiện này chậm 16–27 s, ngoài tầm kiểm soát). Chưa đo riêng launcher/Cài đặt (dùng chung tiến trình renderer). | G7 |
| FX-15 | Bản cài NSIS (cài/gỡ thật) | ⚠️ | 2026-12-16 | 0.1.0 · Electron 38 | AI | Đã build, cài im lặng, chạy, gỡ im lặng thật (`NOTES/release.md`); hai hộp thoại hỏi khi gỡ có giao diện chưa thử; bản Electron 45 chưa cài thử; phát hành đầu tiên chưa có. | A4 |

## 8. Cổng tự động (không phải máy thật, để đối chiếu)

| ID | Cổng | KQ | Ngày | Phiên bản | Người thử | Bằng chứng hoặc lý do | Bài thử |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AU-1 | `npm run typecheck` | ✅ | 2026-12-18 | 0.1.0 | AI | Chạy thật ở nhánh `feat/qa-ci`: thoát 0 (khoảng 31 giây), cả `tsconfig.main.json` lẫn `tsconfig.renderer.json`. | không cần |
| AU-2 | `npm run test:win` — toàn bộ bộ test | ✅ | 2026-12-18 | 0.1.0 · Electron 45.7.0 | AI | Chạy thật nhánh tích hợp M11: 559 file đạt/2 bỏ qua, 9501 test đạt/14 bỏ qua, 0 lỗi; typecheck và build sạch; `npm run e2e` 6/7 kịch bản đạt trọn, s7 (quét trợ năng DOM thật) đạt 206/206 sau khi sửa chip hiển thị (nợ `clickable-not-focusable` 123 → 7); s8 bỏ qua (cần bản đóng gói). | không cần |
| AU-3 | `npm run gate:core` (mỗi `src/core/*.ts` có test nhập nó) | ✅ | 2026-12-18 | 0.1.0 | AI | 151 module: 139 có test, 1 chỉ kiểu, 11 chưa test (đã chốt trong `scripts/core-test-baseline.json`, chỉ được giảm). **Không phải độ phủ dòng ≥ 90%** của Prompt 15.5: xem mục lệch Prompt bên dưới. | không cần |
| AU-4 | `npm run scan:secrets` | ✅ | 2026-12-18 | 0.1.0 | AI | hơn 2000 tệp được git theo dõi (2025 lúc ghi); 0 phát hiện chưa được cho phép; 74 giá trị giả có chủ đích được cho phép kèm lý do (`NOTES/qa-ci.md`). Không quét lịch sử git. | không cần |
| AU-5 | CI trên runner GitHub | ⚠️ | chưa thử | 0.1.0 | chưa có | Workflow đã sửa và kiểm bằng test văn bản + chạy từng script cục bộ; **chưa chạy trên runner thật** cho tới khi PR được mở. | không cần |
| AU-6 | `npm run e2e` / `npm run perf:check` / soak trong CI | ⚠️ | 2026-12-18 (đo cục bộ) | 0.1.0 | chưa có | Cố ý chưa nối vào CI (lý do ở cuối `ci.yml` và `NOTES/qa-ci.md`): chưa chạy thử trên runner; so sánh baseline trên runner dùng chung dễ đỏ/xanh ngẫu nhiên. Đo cục bộ (Electron 45, máy dev): `npm run e2e` 401/401 kiểm tra đạt ở nhánh qa-e2e; `perf:check` baseline từ 1 lần đo, dao động giữa các lần cùng máy lớn (RAM 177–251 MB, CPU 2,3–5,6%) nên không đưa vào cổng chặn; soak 26,8 phút lần 2 KHÔNG ĐẠT (commit +16,8%, handle +14,4%, kèm số tiến trình PowerShell phụ 2 → 4); sau Gói perf-debt đã làm rõ đó là helper theo yêu cầu, không phải rò rỉ (3 soak 14,8 phút phẳng 11 tiến trình; soak 10,8 phút đạt 5/5; CPU soak ngắn vẫn dao động > 10%, xem `NOTES/perf-debt.md`), lần 1 (29 phút) đạt phần tải nhưng máy ngủ ở đoạn cuối (`docs/soak.md`). Soak 72 giờ: ⚠️ cần người dùng chạy (`docs/soak.md` của nhánh `qa-e2e`). | không cần |

## Chỗ lệch với Prompt 15 (ghi rõ, đừng đọc là "đã đạt")

| Prompt yêu cầu | Thực tế | Lý do |
| --- | --- | --- |
| Độ phủ dòng của `core/*` ≥ 90%, không giảm | Cổng "mỗi module có ≥ 1 test nhập nó" + bảng chốt chỉ giảm + PR sửa core phải kèm test | Chưa được duyệt thêm `@vitest/coverage-v8` (MIT). Khi duyệt: thêm ngưỡng độ phủ vào `gate:core` hoặc một bước CI riêng. |
| `fast-check` | `tests/qa/_pbt` tự viết | Chưa duyệt thêm phụ thuộc. |
| Playwright `_electron` và `toHaveScreenshot` | Electron + CDP; hồi quy hình ảnh bằng `scripts/visual` | Cùng lý do. |
| `axe-core` | Quét tĩnh + quét DOM thật qua CDP | Cùng lý do. |
| Quét bí mật bằng gitleaks | `scripts/secret-scan.mjs` tự viết (quét tệp được theo dõi, không quét lịch sử git) | Không thêm action bên thứ ba; gitleaks quét cả lịch sử: nếu cần, chạy `gitleaks` tay một lần trên máy bạn. |
| `lint` | Không có (không có ESLint trong repo); `typecheck` strict thay thế | Thêm linter là thêm phụ thuộc, chưa duyệt. |
| CI chạy `npm run perf`, Playwright | Chưa nối | Xem AU-6. |
| "Mỗi PR đạt đủ mới được gộp" | Job `ci-ok` gom ba job; **chủ repo phải đặt `CI đạt` làm check bắt buộc** ở Settings › Branches | Quy tắc nhánh là cấu hình GitHub, không nằm trong mã. |

## Việc cần bạn làm

Danh sách đầy đủ, từng bước đánh số, có ô dán kết quả: [`docs/qa-manual.md`](qa-manual.md). Thứ tự gợi ý (giá trị cao nhất trước):
1. **G7 + FX-14** (renderer sập): 5 phút, không cần thiết bị.
2. **GM-3** (game có chống gian lận) và **GM-2** (Exclusive Fullscreen): rủi ro lớn nhất với người dùng game.
3. **PW-4/PW-6/PW-7** (ngủ, đóng nắp, khóa máy): lỗi sau khi dậy là lỗi người dùng gặp mỗi ngày.
4. **DP-2/DP-3** (hai màn khác DPI, cắm rút nóng).
5. **AP-1…AP-15**: nhờ bạn bè có sẵn ứng dụng.
6. **OS-1** (Windows 10) và **OS-5** (ARM64).
Sau mỗi bài: sửa dòng tương ứng ở đây (KQ, ngày, phiên bản, tên bạn, bằng chứng/ảnh) và để lại ⚠️ nếu chưa trọn.
