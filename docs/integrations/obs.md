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

Chỉ mật khẩu obs-websocket (nếu bạn bật xác thực). Hãy đặt mật khẩu **riêng cho island**, không dùng lại mật khẩu khác. Island chỉ **đọc** trạng thái các đầu ra (không điều khiển OBS: không bắt đầu/dừng ghi hình, không đổi cảnh). Khóa bí mật: `la.obs.password`.

## Gỡ

Tắt `obs`, xóa mật khẩu đã lưu, và (nếu muốn) tắt WebSocket Server trong OBS.

## Giới hạn

- Nếu OBS chưa chạy, connector chờ và thử lại có giới hạn; sai mật khẩu (xác thực thất bại) thì supervisor khởi động lại tối đa 3 lần rồi tắt kèm lý do.
- Nếu đặt `host` khác `127.0.0.1`, kết nối đi qua mạng LAN không mã hóa (obs-websocket v5 dùng `ws://`): chỉ làm khi bạn tin mạng đó.
- Hiển thị: ghi hình → "Đang ghi hình" (tone `danger`, phụ đề thời lượng `00:12:34`); tạm dừng → "Tạm dừng ghi hình"; phát trực tiếp → tone `danger` (đang kết nối lại: `warn`); dừng thì gỡ ngay. Làm mới mỗi 5 giây chỉ khi đang ghi/phát.
- Khi OBS chưa chạy, connector thử lại với khoảng lùi dần 5 → 60 giây (đó là hoạt động nền duy nhất khi bật); khi đang kết nối mà không ghi/phát thì không có timer.
- Chỉ `ws://` (không `wss://`), theo giao thức mặc định của obs-websocket.
