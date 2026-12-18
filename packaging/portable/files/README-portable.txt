AGENT ISLAND - BẢN PORTABLE (không cần cài, không cần quyền quản trị)
=====================================================================
Dùng: giải nén cả thư mục vào nơi bạn muốn (ví dụ D:\Tools\Agent Island), rồi chạy "Agent Island.exe".
Gỡ: thoát Agent Island (menu khay hệ thống), xóa thư mục này. Dữ liệu (nếu muốn xóa) nằm ở
  %APPDATA%\Agent Island  và  %USERPROFILE%\.agent-island

Khác với bản cài:
- Dữ liệu và cấu hình nằm ở CÙNG chỗ với bản cài (không nằm trong thư mục này), nên hook của Claude Code/Codex
  vẫn tìm thấy island. Hook trỏ tới tệp trong thư mục này: đừng di chuyển/xóa thư mục khi hook đang bật;
  nếu đổi chỗ, mở Cài đặt > Agent và cài lại hook.
- Không có trình gỡ cài và không tự dọn hook khi bạn xóa thư mục: tắt hook trong Cài đặt > Agent TRƯỚC khi xóa.
  (Nếu quên, hook vẫn không chặn agent: nó thoát êm khi không thấy island.)
- Lệnh "island" (CLI) không được thêm vào PATH; gọi bằng đường dẫn đầy đủ tới resources\app.asar.unpacked\dist\main\cli\island.js
  bằng Node hệ thống.
- Cập nhật: bản portable KHÔNG tải hay chạy bộ cài. Khi có bản mới, Cài đặt > Cập nhật hiện nút "Mở trang tải": tải zip
  portable mới ở đó (so SHA-256 với tệp SHA256SUMS), thoát Agent Island, giải nén đè lên thư mục cũ.
- Tệp portable.marker cạnh .exe là dấu để app biết đây là bản portable: đừng xóa.
- Chưa ký số: Windows SmartScreen có thể cảnh báo lần đầu (Thông tin thêm > Vẫn chạy).

---------------------------------------------------------------------
AGENT ISLAND - PORTABLE BUILD (no installer, no admin rights)
Unzip the whole folder anywhere and run "Agent Island.exe". To remove: quit from the tray menu and delete the folder
(data lives in %APPDATA%\Agent Island and %USERPROFILE%\.agent-island, same as the installed build, so agent hooks keep working).
Differences from the installer: no uninstaller (turn hooks off in Settings > Agent before deleting the folder), the
`island` CLI is not on PATH, and the app never downloads or runs the installer: Settings > Updates offers "Open download page"; update by unzipping a newer portable zip over the folder (keep portable.marker next to the .exe).
Unsigned: SmartScreen may warn on first run (More info > Run anyway).
