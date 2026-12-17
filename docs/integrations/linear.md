# Tích hợp Linear (`linear`)

Định kỳ hỏi Linear và hiện các issue được giao cho bạn.

## Cấu hình

`la.integrations.linear`:

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `pollMin` | số | `5` | Chu kỳ hỏi, phút (`1..60`). |

**Personal API key** nhập ở trang cài đặt (lưu bằng `safeStorage`, khóa `la.linear.token`, không hiện lại). Island gửi khóa cá nhân trong header `Authorization` **không có** `Bearer` (đúng cách của Linear cho khóa API cá nhân) tới `https://api.linear.app/graphql`.

## Quyền/token

Khi tạo API key ở *Linear › Settings › Security & access*, chọn quyền **Read** (chỉ đọc) và, nếu được, giới hạn theo team. Island chỉ chạy truy vấn đọc; không tạo/sửa issue.

## Gỡ

Tắt `linear`, xóa API key đã lưu, rồi thu hồi (revoke) key trong Linear.

## Giới hạn

- Hỏi định kỳ, tối thiểu 1 phút.
- Sai key/401 → supervisor thử lại tối đa 3 lần rồi tắt kèm lý do.
- Lấy tối đa 20 issue cập nhật gần nhất được giao cho bạn (chưa hoàn thành), không phân trang tiếp.
- Hiển thị giống Jira: `list` "Linear: N việc" và `alert` đến hạn; `private`; văn bản thuần; chuỗi hiển thị là tiếng Việt cố định.
- Gặp 429 thì chờ theo `Retry-After`. **Chưa thử với Linear thật.**
