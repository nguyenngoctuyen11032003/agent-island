# Tích hợp OBS Studio (`obs`)

Hiện trạng thái **đang ghi hình / đang phát trực tiếp** của OBS trên island, qua obs-websocket v5 (có sẵn trong OBS 28+).

## Cấu hình

Trong OBS: *Tools › WebSocket Server Settings* → bật máy chủ, đặt mật khẩu.

`la.integrations.obs`:

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `host` | chuỗi | `127.0.0.1` | Máy chạy OBS. Nên giữ `127.0.0.1`. |
| `port` | số | `4455` | Cổng obs-websocket. |

**Mật khẩu OBS** nhập ở trang cài đặt (lưu bằng `safeStorage`, không hiện lại).

## Quyền/token

Chỉ mật khẩu obs-websocket (nếu bạn bật xác thực). Hãy đặt mật khẩu **riêng cho island**, không dùng lại mật khẩu khác. Island chỉ **đọc** trạng thái (không điều khiển OBS: không bắt đầu/dừng ghi hình, không đổi cảnh).

## Gỡ

Tắt `obs`, xóa mật khẩu đã lưu, và (nếu muốn) tắt WebSocket Server trong OBS.

## Giới hạn

- Nếu OBS chưa chạy, connector chờ và thử lại có giới hạn; sai mật khẩu (xác thực thất bại) thì supervisor khởi động lại tối đa 3 lần rồi tắt kèm lý do.
- Nếu đặt `host` khác `127.0.0.1`, kết nối đi qua mạng LAN không mã hóa (obs-websocket v5 dùng `ws://`): chỉ làm khi bạn tin mạng đó.
- *Những sự kiện/chi tiết hiển thị (thời lượng ghi, số khung rớt…): sẽ cập nhật theo bản phát hành.*
