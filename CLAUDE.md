# Agent Island

## "build lại" nghĩa là gì

Khi chủ dự án bảo build (build lại, đóng gói, ra bộ cài), chạy `npm run dist:all`. Lệnh tạo (hoặc ghi đè) hai tệp trong `release/`, không đụng tệp khác ở đó:

- `Agent-Island.exe`: bộ cài NSIS.
- `Agent-Island.zip`: giải nén là chạy, dùng Electron gốc. Đây là bản gửi cho máy bị Smart App Control chặn.

Giữ đúng hai tên này, không kèm số phiên bản. Không sửa exe trong zip (icon, fuse, thông tin phiên bản): đổi một byte là Windows không còn nhận ra nó. Chi tiết: `scripts/dist-all.mjs`.

Quy trình phát hành trên CI (`release.yml`, tên `Agent-Island-Setup-<phiên bản>.exe`) là việc khác, không đổi.
