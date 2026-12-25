# Kiểm tay trên máy thật (Prompt 15.3, "Việc cần bạn làm")

Những gì test tự động không thay được. Mỗi bài có ID trùng cột **Bài thử** của [`docs/qa-matrix.md`](qa-matrix.md): làm xong thì dán kết quả vào ô của bài, rồi sửa dòng tương ứng trong ma trận (KQ, ngày, phiên bản, tên bạn, bằng chứng). Chưa trọn thì giữ ⚠️ và ghi lý do. **Không đánh ✅ khi chưa tự thấy kết quả đúng.**

## 0. Chuẩn bị chung (làm một lần mỗi máy)

1. **Chọn bản thử.** Một trong hai:
   - Bản cài: tải `Agent-Island-Setup-0.1.0.exe` ở GitHub Releases, so SHA-256 với ghi chú phát hành (cách làm: `docs/releases/PROCESS.md`), cài (SmartScreen có thể cảnh báo vì bản chưa ký: "More info" → "Run anyway").
   - Dựng từ mã nguồn: `npm ci`, `node node_modules/electron/install.js`, `npm run build`.
2. **Dùng hồ sơ riêng để không đụng dữ liệu thật** (khuyến nghị cho mọi bài trừ B/C/D khi bạn muốn thử bằng chính cấu hình của mình). PowerShell, từ thư mục dự án sau khi build:
   ```powershell
   $env:AGENT_ISLAND_HOME = "$env:TEMP\ai-qa-home"
   $env:CLAUDE_CONFIG_DIR = "$env:TEMP\ai-qa-claude"
   $env:CODEX_HOME        = "$env:TEMP\ai-qa-codex"
   npx electron . --user-data-dir="$env:TEMP\ai-qa-userdata"
   ```
   Thoát app bằng menu khay hệ thống › Thoát (đừng kết thúc tiến trình theo tên: có thể trúng bản đã cài của bạn). Xong thì xóa các thư mục `ai-qa-*` trong `%TEMP%`.
3. **Ghi phiên bản** vào ô kết quả: dòng Phiên bản ở Cài đặt › Cập nhật (dạng `0.1.0 · … · Electron 45.7.0 · win32-x64`; trên máy ARM64 phải là `win32-arm64`).
4. **Nhật ký** nằm ở `<thư mục dữ liệu>\logs\main.log` (`%USERPROFILE%\.agent-island\logs\main.log`, hoặc dưới `AGENT_ISLAND_HOME`). Nhật ký đã che khóa/token/đường dẫn thư mục home; vẫn nên đọc lại trước khi gửi cho ai.
5. **Phím tắt mặc định:** `Ctrl+Alt+K` bung/thu island; launcher mặc định `Ctrl+Alt+Space` (trên máy có Claude desktop, phím này có thể bị chiếm: app báo ở Cài đặt › Phím tắt, đổi sang phím khác).
6. **Bơm sự kiện giả khi không có Claude:** `npm run simulate` (app đang chạy). Dùng để tạo "phiên Claude đang chạy" và thẻ xin quyền.
7. **Khi thấy lỗi:** chụp ảnh (Win+Shift+S), ghi lại bước, copy dòng liên quan trong `main.log`. Không dán token/khóa thật vào ô kết quả.

Mẫu ô kết quả dùng ở mọi bài:

```
Kết quả: ✅ / ⚠️ / ❌   (giữ một)
Ngày: ____    Phiên bản: ____    Người thử: ____
Máy / Windows (winver) / màn hình: ____
Số đo, ảnh, ghi chú, dòng nhật ký: ____
```

---

## A. Hệ điều hành

Cho mọi bài A: sau khi mở app, làm đủ **kịch bản chuẩn** dưới đây, rồi ghi nơi nào lệch.

**Kịch bản chuẩn (K):**
1. Mở app. Island hiện ở giữa mép trên màn hình, không che thanh tác vụ, không giành focus (gõ trong Notepad vẫn nhận phím).
2. Rê chuột vào island: bung ra trong chưa tới 1 giây; rời chuột: thu lại.
3. `npm run simulate` (hoặc phiên Claude thật): island hiện đếm phiên, thẻ xin quyền; bấm **Cho phép** / **Từ chối**; lệnh nguy hiểm hiện nút **Giữ để cho phép**.
4. Mở Cài đặt (menu khay › Cài đặt): duyệt hết các trang, đổi ngôn ngữ Việt/Anh, đổi giao diện sáng/tối; không có chữ bị cắt, không lỗi.
5. `Ctrl+Alt+K` bung/thu; launcher mở bằng phím tắt, gõ `10 km to mi` ra kết quả.
6. Thoát từ khay: tiến trình `Agent Island`/`electron` biến mất khỏi Trình quản lý tác vụ (Details).

### A1. Windows 10 22H2 (OS-1)
Máy hoặc máy ảo Windows 10 22H2 x64 (bản cài `0.1.0`). Chạy **K**. Chú ý thêm trên Windows 10: (a) kính mờ/độ trong suốt khác Windows 11; (b) đọc Wi-Fi/Bluetooth/âm lượng ở Điều khiển; (c) thông báo Windows chép được ở Cài đặt › Thông báo (bật module và đồng ý); (d) font hiển thị (Segoe UI, không phải Segoe UI Variable).
```
(dán kết quả A1)
```

### A2. Windows 11 23H2 (OS-2)
Chạy **K** trên máy 23H2 (`winver` ghi 23H2).
```
(dán kết quả A2)
```

### A3. Windows 11 24H2 hoặc 25H2 bản phát hành (OS-3)
Chạy **K**. Máy dev của chủ dự án là build `26300` nên cần một máy cài bản phát hành chính thức.
```
(dán kết quả A3)
```

### A4. Bản cài NSIS trên Windows 11 (OS-4, FX-15)
1. Cài bằng `Agent-Island-Setup-0.1.0.exe` (có thể cài lại bản cùng appId lên bản đang dùng: sao lưu nếu lo mất dữ liệu).
2. Chạy **K**. Kiểm tự khởi động cùng Windows (Cài đặt › Chung): đăng xuất/đăng nhập, island tự hiện, chỉ **một** bản chạy (mở lần hai đưa island lên).
3. Gỡ cài đặt từ Cài đặt › Ứng dụng: hộp thoại hỏi **gỡ hook** và **xóa dữ liệu** hiện đúng; chọn không xóa thì `~/.agent-island` còn; chọn gỡ hook thì mục `agent-island` biến khỏi `~/.claude/settings.json` và `~/.codex/hooks.json` (mục của hook khác còn nguyên).
```
(dán kết quả A4)
```

### A5. Windows ARM64 (OS-5)
Hiện chưa có bản dựng ARM64 (xem lý do và kế hoạch ở ma trận). Khi đã có: cài trên máy Snapdragon X, chạy **K**; riêng kiểm hộp thư (`node:sqlite`), giọng nói (whisper.cpp), helper âm thanh native chạy được hay báo lỗi rõ ràng.
```
(dán kết quả A5, hoặc ghi "chưa có bản ARM64")
```

---

## B. Màn hình

### B1. Một màn hình (DP-1)
Chạy **K** (xem A). Đã có kết quả của máy dev; làm lại nếu bạn dùng laptop khác.
```
(dán kết quả B1)
```

### B2. Hai màn hình khác DPI; đổi DPI khi đang chạy (DP-2, DP-12)
Cần laptop + một màn ngoài, đặt Cài đặt › Hệ thống › Màn hình › Tỷ lệ khác nhau (ví dụ 125% và 150%, hoặc 100% và 200%).
1. Cài đặt app › trang "Vị trí island": chọn màn chính, rồi màn ngoài; island chuyển đúng màn, đúng giữa mép trên.
2. Với island đang hiện trên màn A: kéo cửa sổ khác qua lại giữa hai màn; island không nhòe, chữ sắc nét, cỡ vật lý hợp lý ở cả hai màn.
3. Đổi Tỷ lệ của màn đang hiển thị island (ví dụ 125% → 150% → 100%) khi app đang chạy: island vẫn ở giữa mép trên, cỡ đúng, không lệch ra ngoài màn.
4. Mở Cài đặt rồi kéo qua màn kia: cửa sổ không vỡ bố cục.
```
(dán kết quả B2; ghi tỷ lệ từng màn)
```

### B3. Cắm/rút màn hình nóng (DP-3)
1. Island đang ở màn ngoài (đã chọn màn đó): **rút cáp**. Island phải về màn còn lại trong khoảng 1–2 giây, không nằm ngoài màn hình, không mất.
2. **Cắm lại**: nếu chọn "màn ngoài" trong cài đặt, island quay về màn đó.
3. Đổi độ phân giải màn đang dùng (Cài đặt Windows) khi app chạy: island đặt lại giữa mép trên.
4. Lặp lại 3 lần nhanh liên tiếp (cắm/rút/cắm): không treo, không nhân đôi cửa sổ island (đếm cửa sổ trong Trình quản lý tác vụ: chỉ 1 cửa sổ `Agent Island` của island).
```
(dán kết quả B3)
```

### B4. Độ phân giải 1366×768 đến 4K (DP-4, DP-5, DP-6)
Với mỗi độ phân giải/tỷ lệ bạn có (ví dụ 1366×768 @100%, 1920×1080 @125%, 2560×1440 @150%, 3840×2160 @150–200%):
1. Island nằm đúng, không bị cắt; bung ra không vượt chiều rộng màn hình.
2. Cài đặt: mở được toàn bộ, cuộn được, không chữ bị cắt (đặc biệt bản Việt, nhãn dài).
3. Chụp ảnh island bung ở mỗi mức và đính kèm.
```
(dán kết quả B4; ghi từng độ phân giải/tỷ lệ đã thử)
```

### B5. Tần số quét 60/120/144 Hz (DP-7, DP-8, DP-9)
1. Đặt tần số quét ở Cài đặt Windows › Màn hình › Hiển thị nâng cao.
2. Chạy đo khung hình có sẵn (cần bản build từ mã nguồn): `node scripts/visual/frames.mjs --cycles 8 --json frames.json`. Ghi **tỷ lệ khung đúng hạn** từng pha (pill → bung, bung → pill) vào ô kết quả. Ngân sách Prompt 3.3: ≥ 99% ở 60 Hz, ≥ 95% ở 120 Hz và hơn.
3. Nhìn bằng mắt: animation mượt, không giật khi rê chuột vào/ra nhanh nhiều lần.
4. Đóng các ứng dụng nặng trước khi đo (số đo dao động mạnh khi máy bận). Lặp 3 lần, ghi cả ba.
```
(dán kết quả B5: tần số, 3 lần đo, ngân sách đạt/không)
```

### B6. HDR bật và tắt (DP-10, DP-11)
Cần màn hỗ trợ HDR. Bật rồi tắt "Sử dụng HDR" (Win+Alt+B hoặc Cài đặt Windows › Màn hình › HDR). Với mỗi trạng thái: island trong suốt không bị ám màu/xám/đen, chữ đọc được, không lóe khi chuyển trạng thái HDR khi app đang chạy.
```
(dán kết quả B6)
```

---

## C. Nguồn điện và trạng thái máy

### C1. Cắm sạc (PW-1)
Chạy **K** khi cắm sạc. Ghi tình trạng pin (%).
```
(dán kết quả C1)
```

### C2. Dùng pin; pin yếu (PW-2, PW-8)
1. Cài đặt › Chung › Pin & hiệu năng: để **Tự động**. Rút sạc: island chuyển sang chế độ tiết kiệm (hoạt ảnh lặp chạy một lần rồi dừng) trong vài giây.
2. Cắm lại: trở về bình thường.
3. (Tùy chọn, mất vài giờ) đo hao pin: mở **nền** (không dùng) 1 giờ khi dùng pin, ghi mức pin đầu/cuối và `powercfg /batteryreport`. Ngân sách Prompt 3.3: ≤ 1% dung lượng mỗi giờ.
4. Khi pin xuống dưới 30%: chế độ tiết kiệm tự bật.
```
(dán kết quả C2: % pin đầu/cuối, thời gian)
```

### C3. Tiết kiệm pin của Windows (PW-3)
Bật Battery Saver (Cài đặt › Hệ thống › Nguồn). Island vẫn chạy, hoạt ảnh nhẹ lại, không mất tính năng chính; tắt Battery Saver thì trở lại.
```
(dán kết quả C3)
```

### C4. Ngủ rồi dậy; Modern Standby (PW-4, PW-5)
1. Có phiên Claude giả (`npm run simulate`) và một sự kiện lịch trong ~10 phút nữa (nếu đã dán link lịch iCal).
2. Cho máy ngủ (Start › Nguồn › Ngủ, hoặc `rundll32.exe powrprof.dll,SetSuspendState 0,1,0`). Chờ ≥ 2 phút (lần khác: ≥ 30 phút qua cuộc họp).
3. Đánh thức máy. Kiểm: (a) island còn đúng chỗ, không nhân đôi, không đen; (b) nếu lỡ cuộc họp trong lúc ngủ: hiện thẻ "Bạn đã bỏ lỡ"; (c) tin/thông báo đến lúc ngủ được bù (nếu bật module Thông báo); (d) hook/quyền vẫn hoạt động (`npm run simulate` lại); (e) mở `main.log` không thấy lỗi lạ sau thời điểm dậy.
4. Ghi loại ngủ: `powercfg /a` ghi "Standby (S3)" hay "Standby (S0 Low Power Idle)" (Modern Standby).
```
(dán kết quả C4: loại ngủ, thời gian ngủ, kết quả a–e)
```

### C5. Đóng nắp (PW-6)
1. Đặt Cài đặt Windows › Nguồn › "Khi đóng nắp": thử lần lượt "Ngủ", rồi "Không làm gì" **có nối màn ngoài**.
2. Với "Không làm gì + màn ngoài": đóng nắp, island phải sang màn ngoài (xem B3), không biến mất; mở nắp, island về đúng chỗ.
3. Với "Ngủ": như C4.
```
(dán kết quả C5)
```

### C6. Khóa máy, chuyển người dùng, Remote Desktop (PW-7)
1. `Win+L` khóa, đợi 30 giây, mở khóa: island còn đúng; nội dung nhạy cảm (thẻ quyền, OTP, tin chờ) không hiện trên màn hình khóa (kiểm bằng ảnh chụp từ máy khác nếu có).
2. Chuyển người dùng (Win+L › chọn người dùng khác) rồi quay lại: island không treo.
3. Từ máy thứ hai, vào máy này bằng Remote Desktop: phiên RDP không bị lỗi/văng do app; island hiển thị đúng trong phiên RDP; rời RDP thì phiên cục bộ bình thường.
```
(dán kết quả C6)
```

---

## D. Ứng dụng

Quy ước chung cho D1–D10: bật module cần dùng (Cài đặt › Tính năng): Thông báo, Lịch, Điều khiển, Peeks; ở Cài đặt › Thông báo bật **chép thông báo Windows** và đồng ý. Dùng tài khoản/ứng dụng của chính bạn, không đưa thông tin tài khoản cho ai. Island chỉ đọc **thông báo của Windows** (không đọc bên trong ứng dụng).

Mỗi ứng dụng có cùng bốn kiểm: (1) nhận thông báo mới của ứng dụng → island hiện đúng tên ứng dụng và người gửi, không lộ OTP/khóa (che); (2) bấm thông báo mở đúng ứng dụng; (3) với ứng dụng họp: trạng thái "đang họp" bật khi mic/camera dùng và tắt sau khi rời; (4) không làm ứng dụng lag/mất focus khi island hiện.

### D1. Microsoft Teams (AP-1)
Nhờ một người nhắn tin vào Teams, đặt lịch họp Teams trong ~5 phút để thử thẻ họp + nút **Tham gia**; vào họp thử 1–2 phút có bật mic.
```
(dán kết quả D1)
```
### D2. Zoom (AP-2)
Họp Zoom với chính bạn (một thiết bị khác) có mic và camera. Island đổi "đang họp" khi bật mic/camera, trở lại khi rời.
```
(dán kết quả D2)
```
### D3. Google Meet (AP-3)
Đặt họp Meet trong lịch iCal đã dán link; thẻ họp đếm ngược, nút **Tham gia** mở Meet trong trình duyệt; vào họp bật mic.
```
(dán kết quả D3)
```
### D4. Slack (AP-4)
Nhờ người khác nhắn vào kênh/DM; kiểm bốn điểm chung. Thử cả tin có từ khóa ưu tiên nếu đã đặt luật.
```
(dán kết quả D4)
```
### D5. Discord (AP-5)
Như D4. Thử thêm: nhắn khi đang chơi game toàn màn hình (island phải im lặng theo hồ sơ game, sau game hiện "N tin chờ").
```
(dán kết quả D5)
```
### D6. Telegram Desktop (AP-6)
Như D4. Telegram có thể tắt thông báo xem trước: ghi lại island hiện gì.
```
(dán kết quả D6)
```
### D7. Zalo (AP-7)
Như D4. Nhớ ràng buộc: không dùng API không chính thức; chỉ thông báo Windows.
```
(dán kết quả D7)
```
### D8. Outlook cổ điển và Outlook mới (AP-8, AP-9)
Gửi mail cho chính bạn; kiểm thông báo, nhãn nguồn, bấm mở đúng Outlook (cổ điển hoặc mới). Thử cả cuộc họp Outlook với link Teams.
```
(dán kết quả D8: ghi rõ Outlook cổ điển hay mới)
```
### D9. Gmail trong Chrome và Edge (AP-10, AP-11)
Bật thông báo web của Gmail trong từng trình duyệt (Cài đặt trang web). Gửi mail cho chính bạn; kiểm bốn điểm; bấm mở đúng trình duyệt và thư. Không đăng nhập Google vào Agent Island.
```
(dán kết quả D9)
```
### D10. Nhạc: Spotify, YouTube Music, VLC, Netflix (AP-12 … AP-15)
Với từng ứng dụng đang phát: (1) island hiện đúng tên bài/nghệ sĩ/ảnh bìa (SMTC); (2) ⏯, ⏭, tua trên island điều khiển đúng ứng dụng; (3) đổi bài thì island đổi trong khoảng 300 ms (cảm nhận); (4) với Netflix/video: island nhường chỗ khi toàn màn hình, không làm hỏng phát video (không đen hình, không báo bản quyền).
```
(dán kết quả D10; mỗi ứng dụng một dòng)
```
### D11. Trình duyệt toàn màn hình (AP-16)
Đã có ✅ trên Electron 38; lặp lại trên bản hiện tại: mở Edge/Chrome, `F11` (hoặc video toàn màn hình): island ẩn trong ~1 giây; thoát toàn màn hình: hiện lại trong ~0,5 giây. Thử thêm PowerPoint trình chiếu và Zoom chia sẻ màn hình.
```
(dán kết quả D11)
```

---

## E. Game

An toàn trước khi thử: **không dùng tài khoản game quan trọng cho lần thử đầu**; bài E3 phải thử bằng tài khoản bạn chấp nhận rủi ro. Agent Island không chèn DLL/hook vào game (đã cố ý): kết quả mong đợi là **không có gì xảy ra với game**.

Chung cho E1–E3: chạy game 15–30 phút khi Agent Island chạy.

### E1. Game borderless (GM-1)
1. Vào game ở chế độ cửa sổ không viền toàn màn hình. Island nhường chỗ (ẩn) hoặc theo hồ sơ game đã đặt; không giành focus (phím/chuột vẫn vào game).
2. Rời game về desktop: island hiện lại.
3. Game không bị giật khung hơn khi tắt Agent Island (cảm nhận; ghi FPS nếu có công cụ).
4. Ghi tên game, API đồ họa (DX11/DX12/Vulkan).
```
(dán kết quả E1)
```
### E2. Exclusive Fullscreen (GM-2)
Vào game ở chế độ Exclusive Fullscreen (DirectX): game không bị thu nhỏ/văng ra desktop khi có thông báo/island; Alt+Tab ra vào bình thường; island không hiện đè lên game (hoặc hiện theo hồ sơ), không làm đen màn hình.
```
(dán kết quả E2)
```
### E3. Game có chống gian lận (GM-3)
Dùng game có Easy Anti-Cheat, BattlEye hoặc Vanguard. Mở Agent Island **trước** rồi vào game, và cả thứ tự ngược lại. Mong đợi: game vào được, không có cảnh báo "phần mềm không tương thích", không bị kick/ban, không báo lỗi tại trình chống gian lận. Ghi tên game + hệ thống chống gian lận + thời gian chơi.
```
(dán kết quả E3)
```
---

## F. Máy yếu (WK-1 … WK-5)

### F1. Đo hiệu năng trên máy yếu
Máy mục tiêu: 8 GB RAM, ổ HDD hoặc CPU cấp thấp.
1. Dựng từ mã nguồn (`npm ci`, `npm run build`) hoặc cài bản cài; mở app ở hồ sơ sạch (xem mục 0, bước 2) và để **rảnh 3 phút**.
2. Chạy đo của dự án (sau `npm run build`): `node scripts/perf-run.mjs --secs 60 --warm 20` (ghi RAM private, CPU, số tiến trình, số lần đánh thức/giây). Ngân sách Prompt 3.3: RAM ≤ 150 MB, CPU ≤ 0,3% một lõi, ≤ 4 tiến trình thường trú.
3. Bật mọi module (Cài đặt › Tính năng) và đo lại: ghi cả hai số.
4. Cảm nhận: hover mở island dưới 0,5 giây? Cài đặt mở dưới 2 giây? Gõ trong launcher có giật không? Thời gian khởi động tới khi island hiện (ngân sách ≤ 1,5 giây có SSD; ghi con số trên HDD).
5. Ghi đúng cấu hình máy: CPU, RAM, ổ, Windows.
```
(dán kết quả F1: cấu hình máy + số đo)
```

---

## G. Các mục ⚠️ cần biến thành ✅ hoặc ❌

### G1. Calls: cuộc gọi/họp thật (FX-1)
1. Bật module Cuộc gọi/họp (Cài đặt › Tính năng).
2. Vào cuộc gọi Zoom/Teams/Meet có mic **và** camera. Island hiện "đang họp"/biểu tượng mic-camera; thông báo tới trong họp bị giữ theo hồ sơ.
3. Tắt camera rồi mic: trạng thái cập nhật. Rời họp: island trở lại bình thường trong vài giây.
4. Mở ứng dụng khác dùng mic (Ghi âm giọng nói của Windows): ghi island có nhầm là "đang họp" không.
```
(dán kết quả G1)
```
### G2. Voice: nhận dạng và đọc (FX-2, FX-3)
1. Cài đặt › Giọng nói: bật; lần đầu app tự tải mô hình (cần mạng, có kiểm SHA-256). Ghi thời gian tải và dung lượng.
2. Nói qua mic: "Hôm nay mấy giờ" rồi một câu dài ~20 giây tiếng Việt. So văn bản nhận được; ghi số từ sai.
3. Bật đọc trả lời bằng Piper: nghe thử một câu trả lời; giọng rõ, không bị cắt giữa chừng; nút dừng hoạt động.
4. Rút mạng (tắt Wi-Fi) rồi nhận dạng lại: vẫn chạy (xử lý trên máy).
```
(dán kết quả G2)
```
### G3. Peeks: thao tác thật (FX-5)
Bật module Peeks. Lần lượt: (a) rút/cắm sạc → peek sạc; (b) cắm/rút tai nghe hoặc đổi thiết bị phát → peek thiết bị âm thanh; (c) bấm Caps Lock/Num Lock → peek; (d) đổi âm lượng bằng phím. Mỗi peek hiện trong dưới 0,5 giây rồi tự ẩn, không giành focus.
```
(dán kết quả G3)
```
### G4. Controls: điều khiển thật (FX-8)
**Cẩn thận:** tắt Wi-Fi/Bluetooth cắt kết nối của chính bạn; chỉ thử khi có đường dự phòng (mạng dây/điện thoại hotspot).
1. Điều khiển: Bluetooth bật/tắt (không dùng chuột/bàn phím Bluetooth lúc thử); Wi-Fi bật/tắt rồi nối lại mạng.
```
(dán kết quả G4)
```
### G5. Updater: cập nhật thật giữa hai bản (FX-11)
Chỉ làm được khi chủ dự án đã phát hành ≥ 2 bản và đặt khóa công khai (`UPDATE_PUBLIC_KEY`). Cài bản cũ, mở Cài đặt › Cập nhật › Kiểm tra ngay: thấy bản mới, **đồng ý** tải: kiểm SHA-256 + chữ ký thành công, cài đè giữ nguyên cài đặt/dữ liệu. Thử thêm: hạ cấp (đổi manifest sang bản thấp hơn) bị từ chối; manifest hết hạn bị từ chối; mất mạng giữa chừng không để lại tệp dở.
```
(dán kết quả G5 hoặc "chưa có bản thứ hai")
```
### G6. Lyrics: lời chạy theo nhạc đang phát (FX-13)
Cài đặt › Peeks, toàn màn hình & lời bài hát: bật lời bài hát và **đồng ý** gọi LRCLIB. Phát một bài có lời trong Spotify/YouTube Music: lời hiện và chạy khớp nhịp (lệch tối đa ~1 giây), ảnh bìa và màu nhấn đúng; bài không có lời: ghi thông báo hiện ra; tạm dừng thì lời đứng.
```
(dán kết quả G6)
```
### G7. Khôi phục khi renderer sập (FX-14)
Chạy bản build từ mã nguồn với cổng gỡ lỗi riêng (hồ sơ sạch, xem mục 0):
```powershell
npx electron . --user-data-dir="$env:TEMP\ai-qa-userdata" --remote-debugging-port=9555
```
1. Tạo một yêu cầu quyền đang chờ: `npm run simulate` (kịch bản có "Claude cần quyền chạy Bash"), đừng bấm gì. Ghi thời điểm.
2. Làm renderer của island sập qua CDP (Node 22+; chỉ nhắm đúng trang island của lần chạy này, không đụng ứng dụng khác):
   ```powershell
   node -e "const t=Date.now();fetch('http://127.0.0.1:9555/json').then(r=>r.json()).then(l=>{const p=l.find(x=>x.type==='page'&&/index\.html/.test(x.url));const ws=new WebSocket(p.webSocketDebuggerUrl);ws.onopen=()=>{ws.send(JSON.stringify({id:1,method:'Page.crash'}));console.log('đã gửi Page.crash');};ws.onclose=()=>{const poll=()=>fetch('http://127.0.0.1:9555/json').then(r=>r.json()).then(l2=>{const q=l2.find(x=>x.type==='page'&&/index\.html/.test(x.url)&&x.id!==p.id);q?console.log('tạo lại sau',Date.now()-t,'ms'):setTimeout(poll,50)}).catch(()=>setTimeout(poll,50));poll();};})"
   ```
   Ghi số "tạo lại sau … ms". Kỳ vọng **< 2000 ms** (Prompt 15.4).
3. Sau khi island hiện lại: yêu cầu quyền ở bước 1 **vẫn còn chờ** (hook không bị treo, không phải gửi lại): bấm **Cho phép** và xem `simulate`/hook nhận quyết định.
4. Làm renderer "không phản hồi": bằng CDP `Runtime.evaluate` với biểu thức `while(true){}` trên trang island; island phải tự tải lại (hoặc báo) sau thời gian chờ, không treo vĩnh viễn.
5. Mở `main.log`: có dòng ghi sự cố đã che bí mật (không có đường dẫn home đầy đủ/khóa).
6. Lặp lại 3 lần liên tiếp nhanh: có cơ chế chống vòng lặp sập (CrashLoopGuard) thay vì tạo lại vô hạn; ghi hành vi.
7. Thoát bằng menu khay (không dùng `taskkill` theo tên).
```
(dán kết quả G7: thời gian tạo lại 3 lần, quyền còn chờ có/không, log)
```

---

### G8. Hiệu ứng Venom (bật công tắc ở Cài đặt › Giao diện)

1. Rê chuột lại gần viên thuốc: sợi mò ở khoảng 150 px, vồ ở khoảng 70, đứt ở khoảng 110, có gai rồi lặn.
2. Khi sợi đang quấn con trỏ, bấm vào ứng dụng nằm dưới: bấm trái, bấm phải, kéo-thả, cuộn đều tới nơi.
3. Rê vào viên thuốc: đảo mở như cũ, sợi rút trước khi đảo đổi hình.
4. Tắt "mở khi rê chuột": chỗ phồng giữ nguyên khi chuột nằm trên thân.
5. Hai bong bóng: sợi mọc từ bong bóng gần chuột.
6. Bóng trợ lý: sợi mọc từ quả cầu đang thấy; ở cạnh dưới thì mọc lên trên.
7. Bóng chat: đưa chuột vào bong bóng hội thoại, sợi không bám.
8. Kéo bóng sang cạnh khác: không có sợi khi kéo; đứng yên thì có lại.
9. Hai màn hình khác tỉ lệ, viên thuốc căn trái và phải: sợi không tràn, không lệch gốc.
10. Giảm chuyển động, tiết kiệm pin, toàn màn hình, trò chơi: không có sợi.
11. Tắt công tắc khi sợi đang bám: sợi biến mất. Mở lại app với công tắc bật: hiệu ứng chạy ngay.
12. Kính mờ bật/tắt, có bìa nhạc: màu sợi khớp nền thân.
13. Bóng nói nhỏ: sợi mọc từ viên; nút mic, ô gõ và thẻ quyền bấm như cũ; sợi không đè lên câu trả lời.

```
(dán kết quả G8: từng mục 1–13 đạt/không đạt, độ phóng đại màn hình, % CPU khi sợi đang động)
```

## H. Cập nhật ma trận

Sau mỗi bài xong, mở [`docs/qa-matrix.md`](qa-matrix.md), tìm dòng có ID tương ứng (cột **Bài thử**) và sửa: **KQ**, **Ngày**, **Phiên bản**, **Người thử** (tên bạn), **Bằng chứng** (tên tệp ảnh trong `docs/audit-shots/`, số đo, đoạn log đã che). Bài chưa trọn: giữ ⚠️ và ghi phần còn lại. Bài ❌: ghi lỗi, mức độ (P1/P2/P3) và mở issue riêng, kèm cách tái hiện.
