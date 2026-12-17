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

Không cần token hay mạng. Connector dùng `fs.watch` trên **đúng một thư mục** (không đệ quy, không liệt kê/quét thư mục): chỉ `stat` tên tệp có trong sự kiện, tức chỉ đọc **tên và kích thước**, không đọc nội dung tệp.

## Gỡ

Tắt `downloads` (activity bị gỡ ngay, theo dõi dừng hẳn). Không có bí mật nào để xóa.

## Giới hạn

- Nhận diện tệp đang tải theo đuôi `.crdownload`, `.part`, `.download`, `.opdownload`, `.tmp`; bỏ tệp ẩn, `desktop.ini`, `Thumbs.db`. Tải đã chạy **trước khi bật** chỉ được nhận ở lần ghi kế tiếp (không quét).
- Hiển thị: tiến độ **không xác định** (kèm kích thước hiện tại, ví dụ "12,3 MB"); đổi tên sang tên cuối thì hiện "Đã tải xong". Mọi activity `private` và `low`: tên tệp có thể nhạy cảm.
- Quá 5 tệp đồng thời: hiện 4 tệp cũ nhất và một dòng "và N tệp nữa" (do giới hạn 5 activity/nguồn).
- Thư mục được đọc lúc connector khởi động: đổi `dir` cần tắt rồi bật lại connector.
- Chuỗi hiển thị hiện là tiếng Việt cố định.

Muốn tự theo dõi một tải xuống cụ thể (ví dụ một tệp bạn biết kích thước), xem [custom-scripts.md](custom-scripts.md).
