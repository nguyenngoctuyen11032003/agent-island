# Tích hợp Jira (`jira`)

Định kỳ hỏi Jira Cloud và hiện các công việc sắp đến hạn của bạn (đếm ngược tới `duedate`).

## Cấu hình

`la.integrations.jira`:

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `baseUrl` | chuỗi | `""` | Địa chỉ site, ví dụ `https://ten-cua-ban.atlassian.net`. Nên dùng HTTPS. |
| `email` | chuỗi | `""` | Email tài khoản Atlassian (cặp với API token). |
| `jql` | chuỗi | `assignee = currentUser() AND resolution = Unresolved ORDER BY duedate ASC` | Truy vấn JQL chọn công việc. |
| `pollMin` | số | `5` | Chu kỳ hỏi, phút (`1..60`). |

**API token** nhập ở trang cài đặt (lưu bằng `safeStorage`, không hiện lại).

## Quyền/token

- API token Atlassian kế thừa quyền của tài khoản. Hãy dùng **tài khoản riêng, chỉ có quyền đọc (Browse Projects)** trên các dự án cần theo dõi; thu hẹp phạm vi bằng `jql`.
- Island chỉ gọi các endpoint **đọc** (tìm kiếm); không tạo/sửa/chuyển trạng thái issue.
- Không dùng tài khoản quản trị.

## Gỡ

Tắt `jira`, xóa API token đã lưu, rồi thu hồi API token ở trang quản lý token của Atlassian.

## Giới hạn

- Hỏi định kỳ (không phải thời gian thực); tối thiểu 1 phút giữa hai lần.
- Sai token/401 → supervisor thử lại tối đa 3 lần rồi tắt kèm lý do.
- Chỉ hiện một số ít công việc (giới hạn 5 activity/nguồn).
- Văn bản (tiêu đề issue…) hiển thị dưới dạng **văn bản thuần**, bị cắt theo giới hạn của schema.
- *Định dạng hiển thị chính xác: sẽ cập nhật theo bản phát hành.*
