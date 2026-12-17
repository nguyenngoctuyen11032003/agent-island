# Tích hợp mẫu của Live Activity

Agent Island có sáu "connector" nội bộ. Chúng đi qua **đúng đường kiểm schema/giới hạn** như plugin (nguồn hiển thị là `builtin:<id>`), nên chịu cùng giới hạn trong [live-activity-api.md](../live-activity-api.md).

| Connector | Tệp | Làm gì |
| --- | --- | --- |
| `ci` | [ci.md](ci.md) | Tiến độ pipeline GitHub Actions / GitLab qua webhook |
| `downloads` | [downloads.md](downloads.md) | Theo dõi một thư mục tải xuống |
| `obs` | [obs.md](obs.md) | Trạng thái ghi hình/phát trực tiếp của OBS |
| `ha` | [home-assistant.md](home-assistant.md) | Trạng thái một số thực thể Home Assistant |
| `jira` | [jira.md](jira.md) | Công việc Jira sắp đến hạn |
| `linear` | [linear.md](linear.md) | Công việc Linear được giao |
| (script của bạn) | [custom-scripts.md](custom-scripts.md) | Giao hàng, chuyến bay, tải xuống… qua CLI `island` |

Quy tắc chung (đúng cho mọi connector):

- **Mặc định TẮT.** Tắt thì không có timer, poll, kết nối hay cổng nào chạy. Connector chỉ chạy khi *cả hai* bật: cổng Live Activity (`la.enabled`) và connector đó (`la.integrations.<id>.enabled`).
- **Bí mật không nằm trong cài đặt.** Token/mật khẩu nhập ở trang cài đặt của connector được lưu bằng `safeStorage` của hệ điều hành (khóa dạng `la.<connector>.<tên>`); giao diện không hiện lại giá trị đã lưu, chỉ hiện "đã lưu". Chúng không bao giờ vào log hay báo cáo.
- **Supervisor.** Connector lỗi nặng (ví dụ sai token 401) sẽ được khởi động lại tối đa **3 lần** rồi **tắt kèm lý do** hiển thị; không kéo theo island.
- **Chỉ đọc.** Mọi connector chỉ **đọc** dữ liệu và hiển thị; không connector nào ghi/sửa dữ liệu ở dịch vụ bên kia.
- **Quyền token tối thiểu, chỉ đọc.** Hãy tạo riêng một token chỉ đọc cho island (xem từng tệp).
- **Gỡ:** tắt connector (activity của nó bị gỡ ngay) → xóa bí mật đã lưu trong trang cài đặt → thu hồi token ở dịch vụ bên kia.

> **Trạng thái tài liệu:** các tệp này dựa trên hợp đồng (`LaIntegrationsSettings`, kế hoạch M9). Chi tiết hành vi của từng connector (tên bí mật, định dạng hiển thị) **sẽ được cập nhật theo bản phát hành**; chỗ nào chưa xác nhận được đánh dấu như vậy.
