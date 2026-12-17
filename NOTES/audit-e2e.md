# Kiểm thử E2E thật (audit) — nhánh `chore/polish-audit`

Chạy 2026-12-18 trên bản build từ mã nguồn (`npm run build`, Electron 38.8.6, Windows 11, màn 1536x864 DPR 1,25). Không sửa mã nguồn.

- **Cô lập:** `AGENT_ISLAND_HOME`, `--user-data-dir`, `USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` đều trỏ vào thư mục tạm; CDP cổng 9333; thoát bằng CDP `Browser.close` (không kill cứng). Không đụng bản đã cài, `~/.claude`, `~/.codex`, `~/.agent-island` (chỉ một lần `simulate` đọc token ở `~/.agent-island` do quên đặt `AGENT_ISLAND_HOME`; sự kiện bị từ chối vì sai token, không ghi gì).
- **Cách lái:** CDP (Runtime/Input) vào các trang `index.html`, `settings.html`, `launcher.html`; chuột thật qua `SetCursorPos` + `mouse_event` để rê/bấm island; phím tắt toàn cục bằng `SendKeys`; `npm run simulate`, `/event` và `/permission` qua HTTP kèm token.
- Ảnh: `docs/audit-shots/`.

Ký hiệu: ✅ đạt · ❌ lỗi · ⚠️ không thử hết / không kết luận được.

| # | Luồng | Mong đợi | Thực tế | KQ | Bằng chứng |
|---|---|---|---|---|---|
| 1a | Khởi động lần đầu | Hiện Làm quen 5 bước | Cửa sổ `settings.html#welcome` + island; 5 bước (Chào, Bạn làm gì, Kết nối, Vị trí và độ nhạy, Thử trực tiếp) đi hết bằng Tiếp tục; không lỗi console | ✅ | `01-onboarding-b2/b4/b5.png` |
| 1b | Thử trực tiếp (họp giả, tin giả) | Island phản ứng | Họp giả: island hiện đồng hồ đếm "0:07"; tin giả hiện đồng hồ "0:05"; bộ đếm "Đã thử" tăng | ✅ | `02-island-fake-meeting.png` |
| 1c | Bắt đầu dùng → island | `onboarded=true` ghi ra đĩa | `config.json` có `"onboarded": true`, `language: vi` | ✅ | config.json |
| 1d | Khởi động lại | Không hiện onboarding, cài đặt giữ | Mở lại cùng thư mục: chỉ có `index.html` và `launcher.html`, không có trang welcome; `launcherHotkey`, `modules.notifications`, `language` được giữ | ✅ | `15-restart-island.png` |
| 1e | Ngôn ngữ đoán theo Windows | Áp dụng đoán | Bước 1 ghi "Đã đoán theo Windows: English" nhưng UI vẫn mở bằng tiếng Việt (chỉ đổi khi người dùng chọn). Đúng thiết kế nhưng dễ gây hiểu nhầm | ⚠️ | văn bản trang bước 1 |
| 2a | Hover mở/đóng island | Rê vào bung, rời thì thu | Mở ~0,83 s, thu ~0,47 s (đo gồm ~0,7 s khởi động PowerShell nên thực tế nhanh hơn). Hai lần thử đầu ngay sau khi khởi động không mở (không tái hiện được ở các lần sau) | ⚠️ | `12-island-vi-home.png` |
| 2b | Chuyển các tab | Mỗi tab hiện đúng, không lỗi | 5 tab mặc định (Hỏi, Tập trung, Ghi chú nhanh, Hệ thống, Hộp thư) + Agent khi có phiên + Thông báo khi bật module; không lỗi console | ✅ | `04-tab-*.png`, `07-tab-agents.png` |
| 2c | Phím tắt toàn cục Ctrl+Alt+K | Bung/thu island | Bấm hai lần: mở rồi thu | ✅ | log thử |
| 2d | Ghim mềm thu khi bấm ra ngoài | Thu lại | Bấm island mở; bấm CDP ngoài khung island thu sau ~0,4 s; rời chuột cũng thu. Ghim cứng (nút Ghim) giữ mở khi rời chuột. Bấm "ngoài" là sự kiện CDP giả, không phải bấm lên cửa sổ khác (không dám bấm ngẫu nhiên lên máy người dùng) | ✅ (⚠️ cách bấm) | log thử |
| 2e | Esc thu island | Thu | Esc qua CDP/SendKeys không thu: island không có focus bàn phím khi không ghim nên phím không tới. Không kết luận được | ⚠️ | — |
| 3a | `npm run simulate` | Chip/thông báo/đồng hồ | Chuỗi sự kiện: pill hiện "1", thông báo "Claude cần quyền chạy Bash" đếm 3 s→8 s, rồi về pill, thông báo "Sửa lỗi đăng nhập…" khi xong | ✅ | `05-sim-2.png`, `07-pill-running.png` |
| 3b | Thẻ duyệt quyền, Cho phép | Hook nhận allow | Bật `approveFromIsland`; thẻ hiện 4 nút (Cho phép, Luôn cho phép…, Từ chối, Để terminal) sau ~1 s; bấm Cho phép: HTTP 200 `behavior:allow` | ✅ | `06-perm-card-allow.png` |
| 3c | Từ chối | Hook nhận deny | HTTP 200 `behavior:deny`, thông điệp "Người dùng đã từ chối từ Agent Island." | ✅ | log |
| 3d | Lệnh nguy hiểm (`rm -rf`) | Cảnh báo, nút "Giữ để cho phép", không có "Luôn cho phép" | Đúng: "Lệnh nguy hiểm · Xóa hàng loạt · Ghi hoặc xóa ngoài thư mục dự án"; Từ chối trả deny | ✅ | `06-perm-card-danger.png` |
| 3e | Trạng thái phiên sau khi quyết định | Về chạy/xong | Sau Allow/Deny mà không có sự kiện tiếp theo, phiên vẫn `state: waiting` với "Xin quyền: Bash", thông báo island còn hiện >25 s (tới khi quá hạn). Có thể là do kịch bản giả không gửi PostToolUse/Stop (Claude thật sẽ gửi) | ⚠️ (P3) | `t8` log |
| 4a | 22 công tắc module | Mỗi công tắc đổi đúng một khóa trong `config.json`, bật lại thì khôi phục | 22/22 công tắc khớp 22 khóa `modules` (gồm module mới `inbox`, `profile`, `audio`, `game`, `chips`, `study`, `liveactivity`); đổi đúng một khóa; trả lại khớp từng byte | ✅ | log |
| 4b | Xuất cấu hình | Ghi tệp JSON | Nút mở hộp thoại lưu của Windows; không lái được hộp thoại (xem mục Chưa thử được). Nội dung xuất chưa kiểm | ⚠️ | `08-settings-backup-page.png` |
| 4c | Nhập cấu hình | Chỉ áp phần hợp lệ | Qua IPC `cfg:import {text}`: nhận `collapseSec`, `accent`; bỏ `bogus` (unknown), `port` và `apiKey` (forbidden); áp bản vá xong `config.json` đúng (11, #00aa00), `port` giữ nguyên | ✅ | log |
| 4d | Đặt lại | Về mặc định, giữ `onboarded`/`port` | `cfg:resetAll(true)` trả bản vá `collapseSec 6, accent #4aa3ff, approveFromIsland false`; sau áp: đúng, `onboarded`, `port`, `language` giữ | ✅ | log |
| 4e | Ngôn ngữ vi/en | Đổi áp ngay | Chọn English: nav và island đổi sang tiếng Anh (Ask, Focus, Quick note…); đổi lại vi được. Trang Cài đặt cập nhật sau ~1,5 s | ✅ | `10-settings-general-en.png`, `10-island-home-en.png` |
| 4f | Chủ đề sáng/tối | Trang Cài đặt đổi | Giao diện sáng hoạt động đẹp; nhưng bản vá `features.ui.scheme` chỉ tới cửa sổ Cài đặt sau 1,3–5 s; trang Giao diện không có lựa chọn sáng/tối (chỉ có ở Làm quen bước 4) | ❌ P3 | `14-settings-light-features.png` |
| 5 | Hộp thư, thông báo, độ trễ toast | Tự kiểm `latencyMs` | Bật module thông báo: nguồn `windows-toast` ở `starting` rồi `degraded` (reason `unknown`, "gặp lỗi, đang thử lại"); `inbox:selfTest` trả `{ok:false,"Nguồn chưa sẵn sàng"}` trong 1 ms. Không có đường bơm tin giả khác. Không rõ do môi trường cô lập (USERPROFILE/LOCALAPPDATA tạm) hay lỗi thật | ⚠️ | `12-island-en-05.png` (tab Hộp thư trống) |
| 6 | Launcher bằng phím tắt | Mở nhanh, ô nhập có focus | Mặc định Ctrl+Alt+Space bị Claude desktop chiếm: app báo đúng "bị ứng dụng khác chiếm" trong Phím tắt. Đổi sang Ctrl+Alt+J: mở sau 36–48 ms (5 lần), `document.activeElement` là INPUT; Esc đóng | ✅ | log |
| 7 | Cây tiến trình | ≤4 Electron, ít PowerShell | `perf-run` (45 s, hồ sơ sạch): 4 tiến trình Electron, RAM 177,8 MB private (**vượt ngân sách 150**), CPU 0,07 %, 0 đánh thức/s. Cây đầy đủ mặc định: 12 tiến trình, **4 PowerShell thường trú** (`fullscreen.ps1`, `media.ps1`, `profile-foreground.ps1`, `focus.ps1`) + 4 conhost; tổng private 304 MB | ❌ P2 (RAM) | `perf1.json`, `tree.ps1` |
| 8 | Console renderer | Không lỗi đỏ | `index.html`, `settings.html` (22 trang, vi và en), `launcher.html`: 0 lỗi, 0 cảnh báo, kể cả bắt lúc tải lại | ✅ | log |
| 9 | Chuỗi tràn/cắt chữ vi và en | Không cắt | Dò tự động + xem ảnh: trang Cài đặt và các tab island không cắt chữ. Ngoại lệ: nhãn menu bên "Peeks, toàn màn hình & lời bài hát" bị cắt bằng dấu ba chấm ở bản vi (197>146 px) | ❌ P3 | `11-settings-vi-06.png`, `12-island-*` |

## Lỗi và quan sát

| Mã | Mức | Mô tả | Cách tái hiện |
|---|---|---|---|
| E2E-01 | P2 | RAM Electron 177,8 MB > ngân sách 150 MB; mặc định có 4 PowerShell thường trú (tổng cây 304 MB private) | `node scripts/perf-run.mjs --secs 45 --warm 20`; đo cây bằng PowerShell |
| E2E-02 | P3 | Cửa sổ Cài đặt đổi sáng/tối trễ 1,3–5 s sau `settings:set`; không có điều khiển sáng/tối trong Cài đặt › Giao diện | `settings:set {features:{ui:{scheme:'light'}}}`, đọc `html[data-scheme]` |
| E2E-03 | P3 | Nhãn menu "Peeks, toàn màn hình & lời bài hát" bị cắt (ellipsis) ở tiếng Việt | Cài đặt, ngôn ngữ vi |
| E2E-04 | P3 | `<html lang>` của island không đổi khi đổi ngôn ngữ (vẫn `vi` khi UI là English) | Đổi sang English, đọc `document.documentElement.lang` ở `index.html` |
| E2E-05 | P3 | Nhãn nguồn hộp thư lấy từ tiến trình chính ("Thông báo Windows", "Lịch") vẫn tiếng Việt khi giao diện English | `inbox:health` khi `language: en` |
| E2E-06 | P3 (kèm ⚠️) | Phiên ở `waiting` sau khi duyệt quyền nếu không có sự kiện tiếp theo; thông báo island còn hơn 25 s | `/permission` + bấm Cho phép/Từ chối, không gửi PostToolUse |
| E2E-07 | ⚠️ cần xác nhận | Nguồn `windows-toast` ở `degraded/unknown` trong môi trường cô lập, `selfTest` không chạy được | Bật module Thông báo trong hồ sơ tạm |
| E2E-08 | thông tin | Launcher mặc định Ctrl+Alt+Space trùng Claude desktop trên máy này; app báo đúng | Phím tắt |

## Chưa thử được

- Xuất cấu hình ra tệp: hộp thoại lưu gốc của Windows. Lần đầu gõ đường dẫn sai (gấp đôi dấu gạch chéo) nên Windows báo tên không hợp lệ; các lần gõ sau bị chặn tự động nên không tiếp tục. Thoát app bằng `Browser.close` vẫn đóng được hộp thoại.
- Esc thu island, độ trễ toast thật, nhạc/cuộc gọi/mic (cần thiết bị thật), cài/gỡ bản đóng gói.
