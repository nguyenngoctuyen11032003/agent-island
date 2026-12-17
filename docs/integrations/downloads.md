# Tích hợp tải xuống (`downloads`)

Theo dõi **một thư mục** tải xuống và hiện tiến độ tệp đang tải lên island.

## Cấu hình

`la.integrations.downloads`:

| Trường | Kiểu | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| `enabled` | bool | `false` | Bật connector. |
| `dir` | chuỗi | `""` | Thư mục theo dõi. Rỗng = thư mục Downloads của người dùng, **chỉ khi connector bật**. |

Đặt `dir` rõ ràng nếu bạn không muốn theo dõi thư mục Downloads mặc định.

## Quyền/token

Không cần token hay mạng. Connector chỉ **đọc tên và kích thước tệp** trong đúng thư mục đã chọn (không quét ổ đĩa, không đệ quy ra ngoài, không đọc nội dung tệp).

## Gỡ

Tắt `downloads` (activity bị gỡ ngay, theo dõi dừng hẳn). Không có bí mật nào để xóa.

## Giới hạn

- Chỉ nhìn thấy những gì có trong thư mục đó; tải xuống của trình duyệt chỉ hiện nếu trình duyệt ghi tệp tạm vào chính thư mục này.
- Tiến độ của tệp mà trình duyệt không cho biết tổng kích thước sẽ là *không xác định*.
- *Cách nhận diện tệp đang tải (đuôi tệp tạm, chu kỳ quét) và định dạng hiển thị: sẽ cập nhật theo bản phát hành.*

Muốn tự theo dõi một tải xuống cụ thể (ví dụ một tệp bạn biết kích thước), xem [custom-scripts.md](custom-scripts.md).
