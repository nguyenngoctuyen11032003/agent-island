# Kịch bản E2E thủ công (Prompt I, mục 4)

## Lần chạy 2026-12-16 trên main

- **Máy:** Windows 11, laptop đang cắm sạc (pin 100%). Claude Code 2.1.348, codex-cli 0.166.0.
- **Commit:**
  - bước 1–9 và 11 chạy trên `737e79e`;
  - bước 10 và phép đo RAM chạy trên `8443bf2` (đã có #44 tiết kiệm pin, #46).
- **Bản chạy:** bản build từ mã nguồn (`npm run build`, chạy bằng Electron). Không phải bản cài NSIS.
- **Dữ liệu cô lập:**
  - `USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA` trỏ vào thư mục tạm; cổng 47720;
  - bật mọi module: calendar, controls, peeks, notifications, lyrics, updater, codex.
  - Không đụng `~/.agent-island`, `~/.claude/settings.json`, `~/.codex` thật.
- **Cách lái:** Playwright `_electron` gọi đúng API mà giao diện dùng (`window.island.<ns>.invoke`), bấm nút thật trên island, chụp màn hình.
- **Hook Claude:**
  - Cài bằng `install-hooks --permissions` vào HOME tạm.
  - Phiên Claude thật nạp hook qua `claude --settings <file tạm>`. File này trỏ tới một wrapper đặt `USERPROFILE` tạm rồi `require` đúng `hook.js` đã cài.
- **Trợ lý:** để CLI dùng đăng nhập thật mà không chép tệp xác thực, app được chạy với `CLAUDE_CONFIG_DIR` và `CODEX_HOME` trỏ vào thư mục thật (chỉ đọc).

Ký hiệu: ✅ đã chạy thật và đạt · ⚠️ chạy một phần · ⬜ chưa chạy.

| # | Bước | Kết quả | Chi tiết |
|---|---|---|---|
| 1 | Cài hook Claude và Codex | ✅ | `install-hooks --permissions` ghi 13 sự kiện vào `settings.json` tạm. `install-codex --permissions` ghi `hooks.json` vào `CODEX_HOME` tạm. Chưa chạy `/hooks` trong Codex thật ở lần này. |
| 2 | Mở phiên, island theo dõi | ✅ Claude · ⬜ Codex | Claude thật (Haiku): app nhận đủ SessionStart, UserPromptSubmit, PreToolUse/PostToolUse, Notification, Stop, SubagentStop, SessionEnd; timeline và tiêu đề đúng; nhãn CLI đúng khi chạy từ console. Phiên Codex qua hook không chạy lại lần này: cần `CODEX_HOME` thật, mà ở đó không có hook thử. |
| 3a | Duyệt quyền: Cho phép | ✅ | Phiên tương tác `--permission-mode manual`, WebFetch `https://example.com`: island hiện yêu cầu sau 9,4 s (Cho phép, Luôn cho phép, Từ chối, Để terminal). Bấm **Cho phép** thì Claude lấy được trang và trả "Example Domain". |
| 3b | Duyệt quyền: Từ chối | ✅ | WebFetch `https://example.org`: bấm **Từ chối** thì Claude trả "DENIED". |
| 3c | Lệnh nguy hiểm | ✅ | `rm -rf ../junk2`: island hiện "⚠ Lệnh nguy hiểm"; nút Cho phép đổi thành **Giữ để cho phép**, không có "Luôn cho phép". Bấm Từ chối thì Claude trả "DENIED", thư mục vẫn còn. Chưa thử giữ nút cho phép. |
| 4 | Trợ lý: Claude rồi đổi sang Codex trong cùng hội thoại | ✅ | Claude Haiku: "42", chữ đầu sau 2,3 s, xong sau 2,7 s. Đổi sang Codex trong cùng hội thoại: "8 nhân 9 bằng 72.", xong sau 13,9 s. Khi chạy với HOME chưa đăng nhập: thẻ lỗi "Claude Code chưa đăng nhập." / "Codex chưa đăng nhập." kèm lệnh `codex login`, không tự đổi provider. |
| 5 | Dừng giữa stream | ✅ | Câu dài với Claude: bấm dừng sau khoảng 1 s chữ chạy. Có `done` với `stopped: true` sau 179–194 ms, giữ lại 629–644 ký tự. Trước khi dừng có `claude.exe` con, 2 s sau thì cây tiến trình của app không còn `claude`, `codex`, `node` hay `cmd` nào. |
| 6 | Lịch: nhắc họp và Tham gia | ✅ | Server HTTPS 127.0.0.1, lịch `webcal://` có cuộc họp Meet sau 3 phút. Island tự hiện "Họp đồng bộ dự án · Bắt đầu 21:53 · Google Meet", đếm ngược 2:48, nút **Tham gia** ngay trên island. Bấm thì `shell.openExternal('https://meet.google.com/abc-defg-hij')`; hàm này được chặn nên trình duyệt không mở thật. Tab Lịch đúng. `calendars.json` không chứa link bản rõ. Chưa thử phần vượt Không làm phiền từ T-2. |
| 7 | Điều khiển: Wi-Fi, Bluetooth, âm lượng | ✅ âm lượng · ⚠️ Wi-Fi/BT | Âm lượng tổng thật 100 → 90: đọc lại đúng sau 0,5 s, rồi trả về 100. Wi-Fi (mạng đang nối, danh sách mạng) và Bluetooth (thiết bị đã ghép) đọc đúng. Không bật/tắt radio, vì sẽ làm mất mạng của máy đang chạy. |
| 8 | Peek sạc | ⬜ · ✅ peek âm lượng | Cần rút/cắm sạc bằng tay. Thay bằng peek âm lượng với một thay đổi âm lượng thật của hệ thống: island hiện "Âm lượng & tắt tiếng 94%" sau 263 ms. |
| 9 | Nhạc có lời và ảnh bìa | ⚠️ | Lời bài hát: chưa đồng ý thì `media:lyrics` trả `consent` và không gọi mạng. Đồng ý rồi thì LRCLIB thật trả 93 dòng có thời gian trong 1,6 s và ghi cache. Ảnh bìa và bảng lời chạy theo nhạc chưa thử, vì máy không có bài nào đang phát. |
| 10 | App toàn màn hình | ✅ | Edge (profile tạm) `--start-fullscreen`: island ẩn sau khoảng 1 s; đóng Edge thì island hiện lại sau 0,5 s. |
| 11 | Kiểm tra cập nhật | ✅ | `update:check` trả `no-release` (repo chưa có bản phát hành), không báo lỗi mạng. Chưa có bản phát hành thật để thử tải và kiểm chữ ký. |
| 12 | Gỡ cài đặt | ⬜ | Đã dựng `Agent-Island-Setup-0.1.0.exe` (99,6 MB, chưa ký số) trên `8443bf2`. Không cài/gỡ thử, vì máy đã có bản Agent Island 0.1.0 cài cho người dùng cùng appId: cài thử sẽ ghi đè, gỡ thử sẽ gỡ luôn bản đó. Kết quả cài/gỡ im lặng gần nhất: `NOTES/release.md`. |

### Đo

- **RAM khi bật mọi module** (`8443bf2`, cắm sạc, 30 s sau khi mở, chưa mở tab nào): tổng 432 MB private.
  - Electron ×4: 181 MB.
  - PowerShell ×4: 246 MB.
  - conhost ×4: 5 MB.

### Phát hiện

1. **Phải bật "Allow / Deny ngay trên island"** (Cài đặt › Claude & Trợ lý, cấu hình `approveFromIsland`, mặc định tắt) thì island mới nhận yêu cầu quyền. Khi tắt, `hook.js` để terminal tự hỏi. README đã ghi thêm điều này.
2. **Island chỉ thấy yêu cầu quyền khi Claude thật sự hỏi.**
   - `claude -p` không phát PermissionRequest.
   - Ở chế độ quyền "auto" hay bypass, hoặc khi Claude tự cho phép (ghi tệp trong thư mục làm việc), sẽ không có gì để duyệt.
   - Lần thử dùng `--permission-mode manual`.
3. Chạy app từ một terminal trong VS Code làm phiên Claude bị gắn nhãn "VS Code". Lý do: biến `CLAUDE_CODE_ENTRYPOINT` và `VSCODE_PID` được kế thừa. Đây là đúng theo dữ liệu, không phải lỗi.

### Còn phải làm tay

- **Codex:** mở phiên thật với hook đã tin cậy qua `/hooks`, rồi duyệt quyền Codex trên island.
- **Peek sạc:** rút/cắm sạc.
- **Nhạc:** phát nhạc thật (Spotify hoặc trình duyệt) để xem ảnh bìa và lời chạy theo nhạc.
- **Wi-Fi và Bluetooth:** bật/tắt thật.
- **Nhắc họp vượt Không làm phiền** từ T-2.
- **Cài và gỡ trên máy sạch**, Windows Sandbox hoặc VM.
