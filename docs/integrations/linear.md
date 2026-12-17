# Tích hợp Linear (`linear`)

Định kỳ hỏi Linear và hiện các issue được giao cho bạn.

## Cấu hình

`la.integrations.linear`:

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `pollMin` | số | `5` | Chu kỳ hỏi, phút (`1..60`). |

**Personal API key** nhập ở trang cài đặt (lưu bằng `safeStorage`, không hiện lại).

## Quyền/token

Khi tạo API key ở *Linear › Settings › Security & access*, chọn quyền **Read** (chỉ đọc) và, nếu được, giới hạn theo team. Island chỉ chạy truy vấn đọc; không tạo/sửa issue.

## Gỡ

Tắt `linear`, xóa API key đã lưu, rồi thu hồi (revoke) key trong Linear.

## Giới hạn

- Hỏi định kỳ, tối thiểu 1 phút.
- Sai key/401 → supervisor thử lại tối đa 3 lần rồi tắt kèm lý do.
- Văn bản hiển thị là văn bản thuần theo giới hạn schema; tối đa 5 activity/nguồn.
- *Định dạng hiển thị chính xác: sẽ cập nhật theo bản phát hành.*
