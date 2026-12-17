# Plugin mẫu: build-status

Plugin **dữ liệu thuần**: `manifest.json` chỉ khai tên và quyền; island **không chạy** mã trong thư mục này. `simulate.mjs` là script của bạn, chạy ngoài island, gửi tiến độ build giả qua API.

Quyền tối thiểu: `liveActivity.write` (không có mạng, không nút bấm, không ưu tiên cao).

## Dùng

1. Bật cổng: **Cài đặt › Live Activity**.
2. **Nhập manifest** (chọn `manifest.json`), xem trước quyền, duyệt. Island tạo plugin `build-status` và hiện token **một lần**.
3. Đặt token (đừng ghi vào tệp trong repo):
   - PowerShell: `$env:ISLAND_TOKEN = "<token>"`
   - bash: `export ISLAND_TOKEN='<token>'`
4. Chạy (Node ≥ 22): `node simulate.mjs`

Biến tùy chọn: `ISLAND_PORT` (mặc định `47841`), `ISLAND_STEPS` (số bước, mặc định 10), `ISLAND_STEP_MS` (mili giây mỗi bước, mặc định 1000; giữ ≥ 500 để không vượt 2 lần/giây).

Script gửi 10 cập nhật `progress` cho cùng `id` (`build-status-demo`), rồi một `status` "Build xong"; mỗi activity có `expiresIn` ngắn nên tự biến mất nếu script dừng giữa chừng.

Gỡ: thu hồi plugin trong Cài đặt (token và activity biến mất ngay).
