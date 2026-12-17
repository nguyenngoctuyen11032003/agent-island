# Chính sách bảo mật

Agent Island là dự án mã nguồn mở do một nhóm rất nhỏ duy trì ở thời gian rảnh. Tài liệu này nói cách báo lỗ hổng một cách riêng tư và những gì bạn có thể trông đợi, ở mức chúng tôi thật sự làm được.

## Báo lỗ hổng (riêng tư)

**Đừng mở issue công khai, đừng đăng lên mạng xã hội** trước khi lỗ hổng được sửa.

Cách báo, theo thứ tự ưu tiên:

1. **GitHub Private Vulnerability Reporting:** vào tab **Security** của kho › **Report a vulnerability**. Chỉ người duy trì thấy báo cáo.
   *(Chủ dự án: tính năng này phải được bật ở Settings › Code security. Nếu nút chưa có, dùng cách 2.)*
2. **Thư điện tử:** gửi tới `<địa-chỉ-email-bảo-mật>` *(chủ dự án điền; để trống thì dùng cách 1)*. Tiêu đề bắt đầu bằng `[Agent Island security]`.

Hãy kèm:

- phiên bản Agent Island (Cài đặt › Giới thiệu, hoặc tên tệp trình cài) và phiên bản Windows;
- các bước tái hiện, hoặc đoạn mã/tệp thử nghiệm (PoC) tối thiểu;
- ảnh hưởng bạn thấy: kẻ tấn công cần quyền gì, làm được gì;
- bạn muốn được ghi công hay muốn ẩn danh.

**Đừng gửi** khóa/token/mật khẩu thật hay dữ liệu cá nhân của ai khác. Nếu cần chứng minh, dùng dữ liệu giả.

## Thời hạn phản hồi

Đây là cam kết cố gắng hết sức, không phải hợp đồng dịch vụ:

| Mốc | Mục tiêu |
|---|---|
| Xác nhận đã nhận báo cáo | trong vòng **7 ngày** |
| Đánh giá ban đầu (có phải lỗ hổng không, mức nghiêm trọng) | trong vòng **14 ngày** |
| Bản vá | tùy độ phức tạp; lỗ hổng nghiêm trọng được ưu tiên. Chúng tôi sẽ báo lại tiến độ, kể cả khi chưa có bản vá |
| Công bố | sau khi có bản vá, hoặc tối đa **90 ngày** kể từ lúc nhận báo cáo, tùy cái nào đến trước, trừ khi hai bên thỏa thuận khác |

Nếu quá 7 ngày chưa có hồi âm, hãy nhắn lại: có thể thư bị sót.

## Phạm vi

**Trong phạm vi:**

- ứng dụng Agent Island cho Windows (mã trong kho này, trình cài phát hành trên GitHub Releases);
- máy chủ cục bộ `127.0.0.1` (hook, API Live Activity), ghép đôi điện thoại qua mạng nội bộ, IPC giữa renderer và main;
- đường cập nhật: `latest.json`, kiểm SHA-256, chữ ký Ed25519;
- quy trình phát hành và chuỗi cung ứng của kho (workflow, phụ thuộc, SBOM).

**Ngoài phạm vi** (xin báo cho bên chịu trách nhiệm):

- lỗ hổng của dịch vụ bên thứ ba (Anthropic, OpenAI, Google, GitHub, LRCLIB…) hoặc của Claude Code / Codex CLI;
- lỗ hổng của Electron/Chromium/Node đã có khuyến cáo công khai: hãy báo thẳng cho dự án đó. Nếu Agent Island dùng bản Electron cũ có lỗ hổng đã biết, **đó là việc trong phạm vi**: cứ báo;
- tấn công cần quyền quản trị viên hoặc đã chạy mã tùy ý trên máy bạn dưới tài khoản của bạn (ví dụ sửa tệp cấu hình của chính bạn);
- từ chối dịch vụ cục bộ (làm app chậm/treo) không kèm ảnh hưởng bảo mật;
- Windows SmartScreen cảnh báo "ứng dụng không xác định" khi bản phát hành chưa ký số: đã biết, xem `docs/releases/PROCESS.md`;
- kỹ nghệ xã hội, tấn công vật lý, báo cáo từ công cụ quét tự động không kèm PoC.

## Phiên bản được hỗ trợ

Chỉ bản phát hành **mới nhất** nhận bản vá bảo mật. Hãy cập nhật.

## Nghiên cứu có thiện chí

Chúng tôi sẽ không kiện hay yêu cầu xử lý hình sự đối với người nghiên cứu hành động thiện chí: chỉ thử trên máy/tài khoản của chính bạn, không truy cập hay lấy dữ liệu của người khác, không làm gián đoạn dịch vụ, và báo cho chúng tôi trước khi công bố.

## Ghi công

Chúng tôi ghi tên người báo trong ghi chú phát hành của bản vá nếu bạn đồng ý. Dự án không có chương trình thưởng (bug bounty).

## Cách tự kiểm bản tải về

Xem mục "Kiểm tra bản tải về" trong [`docs/releases/PROCESS.md`](docs/releases/PROCESS.md): so SHA-256, kiểm chữ ký Ed25519 của `latest.json`, kiểm chữ ký Authenticode khi có.
