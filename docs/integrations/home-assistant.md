# Tích hợp Home Assistant (`ha`)

Hiện trạng thái một số **thực thể** (cửa, máy giặt, nhiệt độ…) của Home Assistant qua WebSocket API.

## Cấu hình

`la.integrations.ha`:

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `url` | chuỗi | `""` | `ws://host:8123/api/websocket` hoặc `wss://…`, do bạn nhập. Rỗng thì connector không chạy. |
| `entities` | mảng chuỗi | `[]` | Danh sách `entity_id` cần theo dõi (ví dụ `sensor.washer_state`). Chỉ các thực thể này được hiển thị. |

**Long-Lived Access Token** nhập ở trang cài đặt (lưu bằng `safeStorage`, không hiện lại).

## Quyền/token

Token dài hạn của Home Assistant mang **toàn bộ quyền của tài khoản tạo ra nó**. Để giảm rủi ro:

1. Tạo một **người dùng riêng** trong Home Assistant cho island, **không phải quản trị viên**, chỉ thấy các thực thể cần thiết.
2. Tạo token dài hạn bằng người dùng đó.
3. Ưu tiên `wss://` nếu truy cập qua mạng; `ws://` chỉ nên dùng trong mạng LAN tin cậy.

Island chỉ **đọc** (đăng ký nhận trạng thái) các thực thể đã liệt kê; không gọi dịch vụ (không bật/tắt thiết bị).

## Gỡ

Tắt `ha`, xóa token đã lưu, rồi **xóa token dài hạn** trong hồ sơ người dùng Home Assistant.

## Giới hạn

- Sai/hết hạn token (401) → supervisor thử lại tối đa 3 lần rồi tắt kèm lý do.
- Mỗi thực thể hiển thị tối đa như một activity; tổng chịu giới hạn 5 activity/nguồn nên danh sách dài sẽ bị gom.
- *Cách trình bày từng loại thực thể: sẽ cập nhật theo bản phát hành.*
