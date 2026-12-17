# Tích hợp Jira (`jira`)

Định kỳ hỏi **Jira Cloud** (endpoint `/rest/api/3/search/jql`; Jira Data Center/Server không được hỗ trợ) và hiện công việc của bạn cùng cảnh báo đến hạn.

## Cấu hình

`la.integrations.jira`:

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `baseUrl` | chuỗi | `""` | Địa chỉ site, ví dụ `https://ten-cua-ban.atlassian.net`. **Chỉ https**; địa chỉ có `user:pass@` hoặc không phải https bị từ chối. |
| `email` | chuỗi | `""` | Email tài khoản Atlassian (cặp với API token). |
| `jql` | chuỗi | `assignee = currentUser() AND resolution = Unresolved ORDER BY duedate ASC` | Truy vấn JQL chọn công việc. |
| `pollMin` | số | `5` | Chu kỳ hỏi, phút (`1..60`). |

**API token** nhập ở trang cài đặt (lưu bằng `safeStorage`, khóa `la.jira.token`, không hiện lại). Xác thực Basic `email:token`.

## Quyền/token

- API token Atlassian kế thừa quyền của tài khoản. Hãy dùng **tài khoản riêng, chỉ có quyền đọc (Browse Projects)** trên các dự án cần theo dõi; thu hẹp phạm vi bằng `jql`.
- Island chỉ gọi các endpoint **đọc** (tìm kiếm); không tạo/sửa/chuyển trạng thái issue.
- Không dùng tài khoản quản trị.

## Gỡ

Tắt `jira`, xóa API token đã lưu, rồi thu hồi API token ở trang quản lý token của Atlassian.

## Giới hạn

- Hỏi định kỳ (không phải thời gian thực); tối thiểu 1 phút giữa hai lần.
- Sai token/401 → supervisor thử lại tối đa 3 lần rồi tắt kèm lý do.
- Chỉ lấy tối đa 20 việc mỗi lần (trang đầu).
- Hiển thị: activity `list` "Jira: N việc" (≤ 8 dòng "KEY tiêu đề" + hạn: hôm nay / ngày mai / DD/MM / quá hạn n ngày) và, khi cần, một `alert` "N việc đến hạn hôm nay / quá hạn". Mọi activity `private`. Văn bản là **văn bản thuần**, bị cắt theo giới hạn schema. Activity tự hết hạn sau 2 chu kỳ nếu connector không làm mới, nên island không hiện dữ liệu cũ.
- Lỗi mạng/5xx: lùi dần 15 giây → 5 phút; 429: theo `Retry-After`. Không đi theo chuyển hướng (3xx).
- Mỗi lần poll đọc lại cấu hình; chuỗi hiển thị là tiếng Việt cố định.
- **Chưa thử với Jira thật.** Token Atlassian có phạm vi (scoped) có thể cần gọi qua `https://api.atlassian.com/ex/jira/<cloudId>`; chưa thử.
