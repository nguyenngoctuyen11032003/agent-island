# Tích hợp Home Assistant (`ha`)

Hiện trạng thái một số **thực thể** (cửa, máy giặt, nhiệt độ…) của Home Assistant qua WebSocket API.

## Cấu hình

`la.integrations.ha`:

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `url` | chuỗi | `""` | `ws://host:8123/api/websocket` hoặc `wss://…`, do bạn nhập. Rỗng thì connector không chạy. |
| `entities` | mảng chuỗi | `[]` | Danh sách `entity_id` cần theo dõi (mỗi dòng một `domain.object_id`, ví dụ `sensor.washer_state`; tối đa 32). Chỉ các thực thể này được hiển thị. **Danh sách rỗng = không kết nối.** |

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
- Hiển thị: một activity `list` (≤ 8 dòng "tên thân thiện: trạng thái [đơn vị]") cộng tối đa 4 cảnh báo `alert` cho báo động `alarm_control_panel` ở `triggered` và cảm biến `binary_sensor` loại khói/gas/rò nước/an toàn đang `on`. Mọi activity `private`. Cảnh báo đề nghị `priority: high`, nhưng bị hạ về `normal` nếu connector nội bộ không được cấp quyền `priority.high`.
- Thay đổi được gộp (debounce 0,5 giây) để không vượt 2 cập nhật/giây. Mất kết nối thì gỡ activity và thử lại với khoảng lùi dần.
- Khóa bí mật: `la.ha.token`. Island tải trạng thái toàn bộ thực thể của nhà (Home Assistant không cho lọc) rồi chỉ giữ phần bạn liệt kê.
- Chưa phát hiện kết nối "nửa mở" (mạng rớt không đóng socket).
