# Mô hình đe dọa: duyệt quyền từ điện thoại (ghép đôi)

Tài liệu này mô tả ĐÚNG những gì tính năng "duyệt quyền từ điện thoại" của Agent Island bảo vệ, và những gì nó **không** bảo vệ. Nó không hứa "bảo mật tuyệt đối": không có hệ thống nào đạt được điều đó, và một quyết định "cho phép chạy lệnh" là quyền thực thi trên máy của bạn nên đây là cổng nhạy cảm nhất của sản phẩm.

Phạm vi mã: `src/core/pairing.ts` (lõi), `src/main/phone/**` (máy chủ HTTPS, TLS, mạng, kho tệp), `src/renderer/phone/**` (giao diện trên island). Bằng chứng thử: `NOTES/sec-pair.md` (bảng điều kiện → mã → test).

## 1. Tính năng này TẮT theo mặc định

- `pairing.enabled = false` khi cài mới. Khi tắt: không có cổng nào được mở, không tạo chứng chỉ, không chạy lệnh nhận diện mạng, không có timer nào.
- Dù đã bật, máy tính **chỉ nghe** khi đồng thời: (1) đã bật, (2) dựng được TLS, (3) đã chọn một giao diện mạng cụ thể (không có chuyện "nghe mọi nơi"), (4) đang mở phiên ghép đôi **hoặc** đã có ít nhất một thiết bị được ghép. Thu hồi thiết bị cuối cùng thì cổng đóng.
- Không dựng được TLS thì tính năng giữ TẮT. Không bao giờ có chế độ HTTP trần.
- Cho phép lệnh nguy hiểm từ điện thoại (`pairing.allowDanger`) cũng TẮT theo mặc định và chỉ người dùng bật bằng tay, sau một bước xác nhận trên island.

## 2. Tài sản và ranh giới tin cậy

Tài sản cần giữ: khả năng bấm "Cho phép" để một agent chạy lệnh/ghi tệp trên máy tính của bạn.

Được tin: bản thân máy tính chạy Agent Island (và tài khoản Windows của bạn), điện thoại đã ghép khi nó còn nằm trong tay bạn, và bạn (người so dấu vân tay lúc ghép).

Không được tin: mọi thiết bị khác trên cùng Wi-Fi/LAN, mọi trang web mở trên điện thoại/máy tính, mọi thứ gửi tới cổng.

## 3. Kẻ tấn công và kết quả

| Kẻ tấn công | Làm được gì (nếu không có biện pháp) | Biện pháp thực tế | Kết luận |
| --- | --- | --- | --- |
| Người cùng mạng, đoán mã ghép | Ghép thiết bị của mình vào máy bạn | Mã 6 chữ số từ CSPRNG, dùng MỘT lần, sống 2 phút, chỉ một mã hoạt động; sai 5 lần thì khóa nguồn 5 phút; tổng 10 lần đoán sai (mọi nguồn cộng lại) thì mã bị hủy | Xác suất đoán trúng một mã ≤ 10/1.000.000 mỗi phiên ghép (ước lượng ở cuối mục 5) |
| Người cùng mạng, nhiều máy phối hợp | Né khóa theo từng nguồn | Giới hạn "10 lần sai trên mỗi mã" tính chung mọi nguồn | Bị chặn |
| Người cùng mạng, nghe lén | Đọc mã/bí mật/lệnh | TLS ≥ 1.2, bí mật chỉ đi trong thân yêu cầu đã mã hóa, không bao giờ nằm trong URL | Chặn được, **với điều kiện** bạn đã so dấu vân tay lúc ghép (mục 4) |
| Người cùng mạng, bắt gói rồi phát lại | Duyệt lại một yêu cầu cũ | Mỗi quyết định cần `nonce` dùng một lần gắn (thiết bị, yêu cầu), sống 30 giây theo đồng hồ MÁY CHỦ; nonce mới thay nonce cũ; đồng hồ máy bị chỉnh lùi thì nonce coi như hết hạn | Chặn được |
| Thiết bị lạ chưa ghép | Gọi thẳng vào cổng | Mọi đường (trừ trang ghép đôi) cần id + bí mật 256-bit của thiết bị; sai nhiều lần thì khóa; so sánh hằng-thời-gian, phản hồi không phân biệt "id lạ/đã thu hồi/sai bí mật" | Chặn được |
| Máy ở mạng con khác (kể cả mạng riêng khác trên cùng máy) | Quét/chạm cổng | Bị cắt ngay sau khi kết nối TCP, **trước** bắt tay TLS, và ghi nhật ký | Chặn được |
| Trang web độc hại (CSRF, DNS rebinding) | Khiến trình duyệt của bạn gọi cổng | Kiểm `Host` (phải đúng IP:cổng đã chọn), kiểm `Origin`, không CORS, JSON-only | Chặn được |
| Điện thoại đã ghép bị **mất, nhiễm mã độc hoặc người khác cầm lúc đang mở khóa** | Duyệt mọi thứ thiết bị đó duyệt được | Thu hồi tức thời trên máy tính; lệnh nguy hiểm mặc định chỉ duyệt được trên máy tính | **KHÔNG được bảo vệ** (chỉ giảm thiệt hại sau khi bạn thu hồi) |
| Máy tính đã bị cài mã độc / kẻ có quyền quản trị | Chạy lệnh trực tiếp, đọc dữ liệu của app | Không có | **KHÔNG được bảo vệ** |
| Kẻ giả mạo Wi-Fi/ARP ngay lúc ghép lần đầu, và bạn bỏ qua bước so dấu vân tay | Đứng giữa, lấy mã và bí mật | Chỉ có bước so dấu vân tay do con người thực hiện (trình duyệt điện thoại không cho "ghim" chứng chỉ tự ký) | **Phụ thuộc vào bạn** |

## 4. TLS tự ký và dấu vân tay ("ghim" bằng mắt người)

- Chứng chỉ ECDSA P-256 tự ký, tạo ngay trên máy bạn, chỉ chứa đúng IP của giao diện đã chọn. Khóa riêng nằm trong thư mục dữ liệu của app (quyền chỉ chủ sở hữu; trên Windows đặt ACL một người dùng, làm hết sức). Đổi IP thì tạo chứng chỉ mới và điện thoại sẽ cảnh báo lại.
- Trình duyệt điện thoại **không** cho ghim chứng chỉ tự ký, nên lần ghép đầu bạn phải mở thông tin chứng chỉ trong trình duyệt và so dấu vân tay SHA-256 với dấu vân tay hiện trên island. Dãy hiện trong trang ghép đôi do chính máy chủ gửi nên chỉ để tham khảo, không thay được bước so đó.
- Nếu bạn bỏ qua bước so và chấp nhận chứng chỉ, kẻ đứng giữa mạng (cần khả năng giả mạo gói tin cùng mạng) có thể lấy mã ghép. Đây là giới hạn của TLS tự ký trên trình duyệt, không phải lỗi có thể vá hết bằng mã.
- Sau khi ghép, mỗi yêu cầu mang bí mật thiết bị trong tiêu đề; một máy chủ giả có chứng chỉ khác sẽ thấy bí mật đó nếu điện thoại bị lừa vào trang giả. Vì vậy hãy chỉ mở đúng địa chỉ đã ghép và chú ý khi trình duyệt cảnh báo chứng chỉ đổi.

## 5. Các lớp kiểm soát (tóm tắt, chi tiết trong `NOTES/sec-pair.md`)

1. **Phạm vi nghe**: một địa chỉ IP của giao diện do người dùng chọn; từ chối `0.0.0.0`, `::`, rỗng, địa chỉ không có trên máy, địa chỉ công cộng. Cảnh báo trên island khi Windows xếp mạng đó là "Công cộng" (nhận diện lại định kỳ).
2. **Chống lạm dụng**: tối đa số kết nối đồng thời (tổng và theo nguồn), hạn mức yêu cầu/phút, hạn mức yêu cầu lỗi/phút, giới hạn kích thước thân, thời gian chờ header/thân (chống kết nối treo), khóa tạm theo nguồn sau nhiều lần sai.
3. **Nhật ký** (`phone-log.ndjson`, giữ 30 ngày mặc định, xóa được): ghi mở ghép/ghép đúng/ghép sai, khóa, kết nối, quyết định (chỉ công cụ và mã yêu cầu, **không** ghi nội dung lệnh), từ chối (nguồn lạ, Host/Origin lạ, TLS hỏng, nonce sai, vượt giới hạn), thu hồi. Không ghi mã ghép, bí mật, nonce hay token; chuỗi trông giống bí mật bị che trước khi ghi. Để khỏi bị làm ngập, các lần lặp lại từ cùng một địa chỉ trong ngắn hạn được gộp thành một dòng (nên nhật ký không phải bộ đếm chính xác từng gói).
4. **Lệnh nguy hiểm**: mặc định điện thoại chỉ được **từ chối**; cho phép phải làm trên máy tính. Nếu bạn bật `allowDanger`, điện thoại vẫn không bao giờ duyệt bằng một chạm: phải GIỮ nút ít nhất 1,5 giây (máy chủ ép bằng đồng hồ của nó, bằng hai nonce nối tiếp). Bước này chặn chạm nhầm và thao tác theo phản xạ; nó **không** chặn người đang cầm điện thoại đã ghép (họ chỉ cần giữ đủ 1,5 giây). Câu hỏi, kế hoạch và lệnh bị cắt luôn phải trả lời trên máy tính.
5. **Thu hồi**: có hiệu lực ngay: băm bí mật bị xóa khỏi bộ nhớ trước, mọi nonce đang cầm bị hủy, mọi kết nối đang mở của thiết bị bị ngắt (kể cả yêu cầu đang gửi dở), thiết bị bị ghi ra đĩa là đã bị xóa. Nếu ghi đĩa thất bại, thiết bị vẫn bị thu hồi trong bộ nhớ nhưng có thể "sống lại" sau khi khởi động lại nếu máy tắt trước khi lưu được; giao diện báo lỗi trong trường hợp đó.
6. **Dữ liệu lưu trên máy**: chỉ băm SHA-256 của bí mật thiết bị (bí mật 256-bit ngẫu nhiên nên một vòng băm là đủ), dấu vân tay, tên, thời điểm. Bí mật gốc chỉ nằm trong phản hồi ghép đôi (một lần) và trong bộ nhớ trình duyệt điện thoại (`localStorage` của trang, theo nguồn gốc `https://IP:cổng`).

Ước lượng cho dòng đầu của bảng ở mục 3: một nguồn thử tối đa 5 lần rồi bị khóa 5 phút; tổng cộng một mã chỉ chịu 10 lần sai trước khi bị hủy; mã sống 2 phút. Vậy kẻ đoán mù có xác suất tối đa khoảng 10 / 1.000.000 = 0,001% cho mỗi phiên ghép bạn mở.

## 6. Giới hạn đã biết (không giấu)

- Chưa được thử với điện thoại và mạng Wi-Fi thật trong đợt rà soát này; các bài thử tấn công dùng máy khách giả (`node:tls`/`node:https`) trên 127.0.0.1. Các bước thử tay nằm trong `NOTES/sec-pair.md`.
- Không có cơ chế chống kẻ đã giả mạo được địa chỉ IP của điện thoại của bạn (cần quyền ghi gói tin cùng mạng): khóa tạm theo IP nguồn có thể bị lợi dụng để khóa điện thoại thật trong vài phút. Tác hại là từ chối dịch vụ ngắn, không phải duyệt trái phép.
- Điện thoại phải ở **cùng mạng con** với giao diện đã chọn. Điện thoại ở VLAN khác, mạng khách, hoặc đi qua VPN sẽ bị chặn (đây là chủ ý).
- Tối đa 8 thiết bị đã ghép.
- Tính năng chỉ giữ yêu cầu duyệt trong bộ nhớ khi chúng còn sống; điện thoại không thấy lịch sử.
- Bảng chia sẻ tệp của Kệ (Shelf) là một máy chủ LAN **khác** với mô hình đe dọa riêng, không thuộc tài liệu này.
- Chưa có nhật ký chống chỉnh sửa (người có quyền ghi vào thư mục dữ liệu của app xóa/sửa được nhật ký và danh sách thiết bị; nhưng khi đó họ đã chạy được mã trên máy bạn).

## 7. Khuyến nghị sử dụng an toàn

1. Chỉ bật khi bạn thật sự dùng; tắt khi không cần (tắt là đóng cổng ngay).
2. Chỉ ghép trên mạng bạn tin (nhà, văn phòng); tránh mạng "Công cộng" (island sẽ cảnh báo).
3. **Luôn so dấu vân tay** SHA-256 trước khi nhập mã.
4. Giữ `allowDanger` ở trạng thái TẮT. Nếu phải bật, chỉ bật khi tin điện thoại và hãy đặt khóa màn hình.
5. Mất điện thoại hoặc nghi ngờ: thu hồi ngay trong Cài đặt › Điện thoại (hoặc "Thu hồi tất cả"), rồi xem nhật ký.
6. Đọc kỹ lệnh trên điện thoại trước khi cho phép: mỗi lần cho phép là cho agent chạy lệnh trên máy tính của bạn.
